import type {
  ConversationProvider,
  ConversationSessionConfig,
  ProviderStatusUpdate,
  TranscriptLine,
} from "@ai-interviewer/core";
import WebSocket, { type RawData } from "ws";
import { mapElevenLabsServerMessage } from "./events-mapper.js";
import type { ElevenLabsProviderOptions } from "./types.js";

export class ElevenLabsConversationProvider implements ConversationProvider {
  public readonly name = "elevenlabs";

  private readonly options: Required<ElevenLabsProviderOptions>;
  private websocket?: WebSocket;
  private sessionConfig?: (ConversationSessionConfig & { apiKey: string });
  private transcriptCallbacks: Array<(line: TranscriptLine) => void> = [];
  private agentAudioCallbacks: Array<(buffer: Buffer) => void> = [];
  private statusCallbacks: Array<(status: ProviderStatusUpdate) => void> = [];
  private outboundAudioQueue: Buffer[] = [];
  private isStopping = false;
  private reconnectAttempt = 0;
  private reconnectTimer?: NodeJS.Timeout;

  public constructor(options: ElevenLabsProviderOptions = {}) {
    this.options = {
      websocketUrl: options.websocketUrl ?? "wss://api.elevenlabs.io/v1/convai/conversation",
      reconnectBaseDelayMs: options.reconnectBaseDelayMs ?? 500,
      reconnectMaxDelayMs: options.reconnectMaxDelayMs ?? 10_000,
      reconnectMaxAttempts: options.reconnectMaxAttempts ?? 8,
    };
  }

  public async createConversationSession(config: ConversationSessionConfig): Promise<void> {
    const apiKey = config.apiKey ?? process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      throw new Error("ELEVENLABS_API_KEY is required for ElevenLabs conversation provider.");
    }

    this.sessionConfig = {
      ...config,
      apiKey,
    };
    this.isStopping = false;
    this.reconnectAttempt = 0;
    this.connect();
  }

  public async sendAudioFrame(buffer: Buffer): Promise<void> {
    if (buffer.length === 0) {
      return;
    }

    if (!this.websocket || this.websocket.readyState !== WebSocket.OPEN) {
      // Keep latest 250 frames max to avoid unbounded memory growth during reconnects.
      this.outboundAudioQueue.push(buffer);
      if (this.outboundAudioQueue.length > 250) {
        this.outboundAudioQueue.shift();
      }
      return;
    }

    this.sendJson({
      type: "user_audio_chunk",
      audio_base64: buffer.toString("base64"),
    });
  }

  public onTranscript(callback: (line: TranscriptLine) => void): () => void {
    this.transcriptCallbacks.push(callback);
    return () => {
      this.transcriptCallbacks = this.transcriptCallbacks.filter((item) => item !== callback);
    };
  }

  public onAgentAudio(callback: (buffer: Buffer) => void): () => void {
    this.agentAudioCallbacks.push(callback);
    return () => {
      this.agentAudioCallbacks = this.agentAudioCallbacks.filter((item) => item !== callback);
    };
  }

  public onStatus(callback: (status: ProviderStatusUpdate) => void): () => void {
    this.statusCallbacks.push(callback);
    return () => {
      this.statusCallbacks = this.statusCallbacks.filter((item) => item !== callback);
    };
  }

  public async stop(): Promise<void> {
    this.isStopping = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    if (this.websocket && this.websocket.readyState === WebSocket.OPEN) {
      this.websocket.close(1000, "Session stopped by client");
    } else {
      this.websocket?.terminate();
    }
    this.websocket = undefined;
    this.emitStatus({ status: "stopped", detail: "ElevenLabs session stopped." });
  }

  private connect(): void {
    if (!this.sessionConfig) {
      throw new Error("createConversationSession must be called before connect.");
    }

    const url = new URL(this.options.websocketUrl);
    url.searchParams.set("agent_id", this.sessionConfig.agentId);

    this.emitStatus({
      status: this.reconnectAttempt > 0 ? "reconnecting" : "connecting",
      detail: this.reconnectAttempt > 0
        ? `Reconnect attempt ${this.reconnectAttempt}/${this.options.reconnectMaxAttempts}`
        : "Connecting to ElevenLabs conversation websocket.",
    });

    const websocket = new WebSocket(url, {
      headers: {
        "xi-api-key": this.sessionConfig.apiKey,
      },
    });
    this.websocket = websocket;

    websocket.on("open", () => {
      this.reconnectAttempt = 0;
      this.emitStatus({ status: "ready", detail: "ElevenLabs websocket connected." });
      this.sendSessionInitialization();
      this.flushAudioQueue();
    });

    websocket.on("message", (message: RawData) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(message.toString("utf8"));
      } catch {
        return;
      }

      const mapped = mapElevenLabsServerMessage(parsed);
      if (mapped.transcript) {
        this.transcriptCallbacks.forEach((callback) => callback(mapped.transcript!));
      }
      if (mapped.agentAudio) {
        this.agentAudioCallbacks.forEach((callback) => callback(mapped.agentAudio!));
      }
      if (mapped.status) {
        this.emitStatus(mapped.status);
      }
    });

    websocket.on("error", (error: Error) => {
      this.emitStatus({ status: "error", detail: `ElevenLabs websocket error: ${error.message}` });
    });

    websocket.on("close", (code: number, reasonBuffer: Buffer) => {
      const reason = reasonBuffer.toString("utf8");
      if (this.isStopping) {
        return;
      }
      this.emitStatus({
        status: "error",
        detail: `ElevenLabs websocket closed (code=${code}, reason=${reason || "none"}).`,
      });
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    if (this.isStopping) {
      return;
    }
    if (this.reconnectAttempt >= this.options.reconnectMaxAttempts) {
      this.emitStatus({
        status: "error",
        detail: "Exceeded maximum ElevenLabs reconnect attempts.",
      });
      return;
    }

    this.reconnectAttempt += 1;
    const delayMs = Math.min(
      this.options.reconnectMaxDelayMs,
      this.options.reconnectBaseDelayMs * 2 ** (this.reconnectAttempt - 1),
    );
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delayMs);
  }

  private sendSessionInitialization(): void {
    if (!this.sessionConfig) {
      return;
    }

    const payload: Record<string, unknown> = {
      type: "conversation_initiation_client_data",
      custom_llm_extra_body: {
        metadata: this.sessionConfig.metadata ?? {},
      },
    };

    if (this.sessionConfig.initialInstructions) {
      payload.custom_llm_extra_body = {
        ...((payload.custom_llm_extra_body as Record<string, unknown>) ?? {}),
        system_prompt: this.sessionConfig.initialInstructions,
      };
    }

    if (this.sessionConfig.voiceId) {
      payload.tts = {
        voice_id: this.sessionConfig.voiceId,
      };
    }

    this.sendJson(payload);
  }

  private flushAudioQueue(): void {
    if (!this.websocket || this.websocket.readyState !== WebSocket.OPEN) {
      return;
    }
    while (this.outboundAudioQueue.length > 0) {
      const frame = this.outboundAudioQueue.shift();
      if (!frame) {
        continue;
      }
      this.sendJson({
        type: "user_audio_chunk",
        audio_base64: frame.toString("base64"),
      });
    }
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (!this.websocket || this.websocket.readyState !== WebSocket.OPEN) {
      return;
    }
    this.websocket.send(JSON.stringify(payload));
  }

  private emitStatus(status: ProviderStatusUpdate): void {
    this.statusCallbacks.forEach((callback) => callback(status));
  }
}
