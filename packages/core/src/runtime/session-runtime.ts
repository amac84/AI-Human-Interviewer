import path from "node:path";
import { chunkToFrames } from "../audio/chunking.js";
import { createSessionArtifacts, SessionArtifactsWriter } from "../fs/session-artifacts.js";
import type {
  AdapterStatusUpdate,
  AudioAdapter,
  AvatarProvider,
  AvatarSessionConfig,
  ConversationProvider,
  ConversationSessionConfig,
} from "../providers.js";
import { createSessionId } from "../session-id.js";
import type { SessionEvent } from "../types/events.js";
import type { SessionRuntimeHooks, SessionRuntimeStartResult, SessionSummary } from "../types/session.js";
import type { TranscriptLine } from "../types/transcript.js";

export interface SessionRuntimeConfig {
  sessionId?: string;
  sessionRootDir?: string;
  configSnapshot: unknown;
  conversationProvider: ConversationProvider;
  conversationConfig: ConversationSessionConfig;
  audioAdapter: AudioAdapter;
  avatarProvider?: AvatarProvider;
  avatarConfig?: AvatarSessionConfig;
  frameSizeMs?: number;
  hooks?: SessionRuntimeHooks;
}

interface RuntimeMetrics {
  eventCount: number;
  transcriptLineCount: number;
  transcriptFinalCount: number;
  transcriptPartialCount: number;
  audioInBytes: number;
  audioOutBytes: number;
  audioInFrames: number;
  audioOutFrames: number;
}

export class SessionRuntime {
  private readonly config: SessionRuntimeConfig;

  private startedAt?: Date;
  private stoppedAt?: Date;
  private sessionId?: string;
  private artifacts?: SessionArtifactsWriter;
  private isStopping = false;
  private isStarted = false;
  private frameRemainder: Buffer = Buffer.alloc(0);
  private readonly providerStatuses: Record<string, string> = {};
  private readonly adapterStatuses: Record<string, string> = {};
  private readonly errors: Array<{ ts: string; message: string }> = [];
  private readonly metrics: RuntimeMetrics = {
    eventCount: 0,
    transcriptLineCount: 0,
    transcriptFinalCount: 0,
    transcriptPartialCount: 0,
    audioInBytes: 0,
    audioOutBytes: 0,
    audioInFrames: 0,
    audioOutFrames: 0,
  };
  private readonly unsubscribers: Array<() => void> = [];
  private writeChain: Promise<void> = Promise.resolve();

  public constructor(config: SessionRuntimeConfig) {
    this.config = config;
  }

  public async startSession(): Promise<SessionRuntimeStartResult> {
    if (this.isStarted) {
      throw new Error("SessionRuntime is already started.");
    }

    this.isStarted = true;
    this.startedAt = new Date();
    const sessionRootDir = this.config.sessionRootDir ?? path.resolve(process.cwd(), "sessions");
    this.sessionId = this.config.sessionId ?? createSessionId(this.startedAt);
    this.artifacts = await createSessionArtifacts({
      sessionRootDir,
      sessionId: this.sessionId,
      configSnapshot: this.config.configSnapshot,
    });

    this.registerCallbacks();

    await this.emitEvent("session.start", {
      provider: this.config.conversationProvider.name,
      adapter: this.config.audioAdapter.name,
      avatarProvider: this.config.avatarProvider?.name ?? null,
    });

    let avatarRenderInstructions: string[] | undefined;
    if (this.config.avatarProvider && this.config.avatarConfig) {
      const avatarResult = await this.config.avatarProvider.startAvatarSession(this.config.avatarConfig);
      avatarRenderInstructions = avatarResult.instructions;
      await this.emitProviderStatus(this.config.avatarProvider.name, "ready", "Avatar session initialized.");
    }

    await this.config.conversationProvider.createConversationSession(this.config.conversationConfig);
    await this.config.audioAdapter.start();

    return {
      sessionId: this.sessionId,
      artifacts: this.artifacts.paths,
      avatarRenderInstructions:
        avatarRenderInstructions ?? this.config.avatarProvider?.getRenderInstructions() ?? undefined,
    };
  }

  public async stopSession(reason = "manual"): Promise<void> {
    if (!this.isStarted || this.isStopping) {
      return;
    }

    this.isStopping = true;
    this.stoppedAt = new Date();

    const stopErrors: string[] = [];

    for (const unsubscribe of this.unsubscribers.splice(0, this.unsubscribers.length)) {
      try {
        unsubscribe();
      } catch {
        // Ignore callback unsubscribe errors.
      }
    }

    try {
      await this.config.audioAdapter.stop();
      await this.emitAdapterStatus(this.config.audioAdapter.name, "stopped", "Audio adapter stopped.");
    } catch (error) {
      const message = `Failed to stop audio adapter: ${toErrorMessage(error)}`;
      stopErrors.push(message);
      await this.emitError(message);
    }

    try {
      await this.config.conversationProvider.stop();
      await this.emitProviderStatus(this.config.conversationProvider.name, "stopped", "Conversation provider stopped.");
    } catch (error) {
      const message = `Failed to stop conversation provider: ${toErrorMessage(error)}`;
      stopErrors.push(message);
      await this.emitError(message);
    }

    if (this.config.avatarProvider) {
      try {
        await this.config.avatarProvider.stop();
        await this.emitProviderStatus(this.config.avatarProvider.name, "stopped", "Avatar provider stopped.");
      } catch (error) {
        const message = `Failed to stop avatar provider: ${toErrorMessage(error)}`;
        stopErrors.push(message);
        await this.emitError(message);
      }
    }

    await this.emitEvent("session.stop", {
      reason,
      stopErrors,
    });

    const summary = this.buildSummary(reason);
    await this.artifacts?.writeSummary(summary);

    await this.flushWrites();
  }

  private registerCallbacks(): void {
    this.unsubscribers.push(
      this.config.conversationProvider.onStatus((status) => {
        void this.emitProviderStatus(this.config.conversationProvider.name, status.status, status.detail);
      }),
    );

    this.unsubscribers.push(
      this.config.conversationProvider.onTranscript((line) => {
        void this.handleTranscript(line);
      }),
    );

    this.unsubscribers.push(
      this.config.conversationProvider.onAgentAudio((audioChunk) => {
        void this.handleAgentAudio(audioChunk);
      }),
    );

    this.unsubscribers.push(
      this.config.audioAdapter.onStatus((status) => {
        void this.handleAdapterStatus(status);
      }),
    );

    this.unsubscribers.push(
      this.config.audioAdapter.onAudioIn((audioChunk) => {
        void this.handleAudioIn(audioChunk);
      }),
    );

    if (this.config.avatarProvider?.onStatus) {
      this.unsubscribers.push(
        this.config.avatarProvider.onStatus((status) => {
          void this.emitProviderStatus(this.config.avatarProvider!.name, status.status, status.detail);
        }),
      );
    }
  }

  private async handleAudioIn(audioChunk: Buffer): Promise<void> {
    if (audioChunk.length === 0 || this.isStopping) {
      return;
    }

    const chunked = chunkToFrames(audioChunk, {
      frameMs: this.config.frameSizeMs ?? 20,
      remainder: this.frameRemainder,
    });
    this.frameRemainder = chunked.remainder;

    this.metrics.audioInBytes += audioChunk.length;
    this.metrics.audioInFrames += chunked.frames.length;
    await this.emitEvent("audio.in", {
      bytes: audioChunk.length,
      frameCount: chunked.frames.length,
    });

    for (const frame of chunked.frames) {
      try {
        await this.config.conversationProvider.sendAudioFrame(frame);
      } catch (error) {
        await this.emitError(`sendAudioFrame failed: ${toErrorMessage(error)}`);
      }
    }
  }

  private async handleAgentAudio(audioChunk: Buffer): Promise<void> {
    if (audioChunk.length === 0 || this.isStopping) {
      return;
    }

    const chunked = chunkToFrames(audioChunk, {
      frameMs: this.config.frameSizeMs ?? 20,
    });

    this.metrics.audioOutBytes += audioChunk.length;
    this.metrics.audioOutFrames += chunked.frames.length;
    await this.emitEvent("audio.out", {
      bytes: audioChunk.length,
      frameCount: chunked.frames.length,
    });

    try {
      await this.config.audioAdapter.playAudio(audioChunk);
    } catch (error) {
      await this.emitError(`audioAdapter.playAudio failed: ${toErrorMessage(error)}`);
    }

    if (this.config.avatarProvider) {
      try {
        await this.config.avatarProvider.feedAudio(audioChunk);
      } catch (error) {
        await this.emitError(`avatarProvider.feedAudio failed: ${toErrorMessage(error)}`);
      }
    }
  }

  private async handleTranscript(line: TranscriptLine): Promise<void> {
    this.metrics.transcriptLineCount += 1;
    if (line.isFinal) {
      this.metrics.transcriptFinalCount += 1;
    } else {
      this.metrics.transcriptPartialCount += 1;
    }

    await this.enqueueWrite(async () => {
      await this.artifacts?.writeTranscript(line);
    });

    await this.emitEvent(line.isFinal ? "transcript.final" : "transcript.partial", {
      speaker: line.speaker,
      text: line.text,
      isFinal: line.isFinal,
      confidence: line.confidence ?? null,
    });

    this.config.hooks?.onTranscript?.(line);
  }

  private async handleAdapterStatus(status: AdapterStatusUpdate): Promise<void> {
    await this.emitAdapterStatus(this.config.audioAdapter.name, status.status, status.detail);
  }

  private async emitProviderStatus(provider: string, status: string, detail?: string): Promise<void> {
    this.providerStatuses[provider] = status;
    await this.emitEvent("provider.status", {
      provider,
      status,
      detail: detail ?? null,
    });
  }

  private async emitAdapterStatus(adapter: string, status: string, detail?: string): Promise<void> {
    this.adapterStatuses[adapter] = status;
    await this.emitEvent("adapter.status", {
      adapter,
      status,
      detail: detail ?? null,
    });
  }

  private async emitError(message: string): Promise<void> {
    const errorItem = { ts: new Date().toISOString(), message };
    this.errors.push(errorItem);
    await this.emitEvent("error", { message });
  }

  private async emitEvent(type: SessionEvent["type"], payload: Record<string, unknown>): Promise<void> {
    if (!this.sessionId) {
      return;
    }

    this.metrics.eventCount += 1;
    const event: SessionEvent = {
      ts: new Date().toISOString(),
      sessionId: this.sessionId,
      type,
      payload,
    };

    await this.enqueueWrite(async () => {
      await this.artifacts?.writeEvent(event);
    });

    this.config.hooks?.onEvent?.(event);
  }

  private async enqueueWrite(work: () => Promise<void>): Promise<void> {
    this.writeChain = this.writeChain.then(work, work);
    await this.writeChain;
  }

  private async flushWrites(): Promise<void> {
    await this.writeChain;
    await this.artifacts?.flush();
  }

  private buildSummary(stopReason: string): SessionSummary {
    const startedAt = this.startedAt ?? new Date();
    const stoppedAt = this.stoppedAt ?? new Date();
    return {
      sessionId: this.sessionId ?? "unknown-session",
      startedAt: startedAt.toISOString(),
      stoppedAt: stoppedAt.toISOString(),
      durationMs: stoppedAt.getTime() - startedAt.getTime(),
      stopReason,
      providerStatuses: { ...this.providerStatuses },
      adapterStatuses: { ...this.adapterStatuses },
      metrics: { ...this.metrics },
      errors: [...this.errors],
    };
  }
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
