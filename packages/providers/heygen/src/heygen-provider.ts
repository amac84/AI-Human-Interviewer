import type { AvatarProvider } from "@ai-interviewer/core";
import type { AvatarSessionConfig, AvatarSessionResult, ProviderStatusUpdate } from "@ai-interviewer/core";
import type { HeyGenProviderOptions, HeyGenProviderState } from "./types.js";

type JsonRecord = Record<string, unknown>;

export class HeyGenAvatarProvider implements AvatarProvider {
  public readonly name = "heygen";
  private readonly apiBaseUrl: string;
  private readonly requestTimeoutMs: number;
  private readonly apiKey: string | undefined;
  private readonly statusCallbacks: Array<(status: ProviderStatusUpdate) => void> = [];

  private state: HeyGenProviderState = {
    instructions: [],
  };

  public constructor(options: HeyGenProviderOptions = {}) {
    this.apiBaseUrl = options.apiBaseUrl ?? "https://api.heygen.com";
    this.requestTimeoutMs = options.requestTimeoutMs ?? 20_000;
    this.apiKey = options.apiKey ?? process.env.HEYGEN_API_KEY;
  }

  public async startAvatarSession(config: AvatarSessionConfig): Promise<AvatarSessionResult> {
    if (!this.apiKey) {
      throw new Error("HEYGEN_API_KEY is required to start HeyGen avatar sessions.");
    }
    this.emitStatus({ status: "connecting", detail: "Initializing HeyGen avatar session." });

    const tokenResponse = await this.requestFallback(
      [
        { method: "POST", path: "/v1/streaming.create_token", body: {} },
        { method: "POST", path: "/v1/streaming/token", body: {} },
      ],
      true,
    );
    const token = extractString(tokenResponse, ["token", "data.token", "access_token"]);

    const createPayload: JsonRecord = {
      avatar_id: config.avatarId,
      quality: "medium",
    };
    if (token) {
      createPayload.token = token;
    }

    const createResponse = await this.requestFallback(
      [
        { method: "POST", path: "/v1/streaming.create", body: createPayload },
        { method: "POST", path: "/v1/streaming.new", body: createPayload },
      ],
      false,
    );
    const sessionId = extractString(createResponse, ["session_id", "data.session_id", "sessionId"]);
    const renderUrl = extractString(createResponse, [
      "url",
      "data.url",
      "webrtc_url",
      "data.webrtc_url",
      "target_url",
      "data.target_url",
    ]);

    if (sessionId) {
      await this.requestFallback(
        [
          {
            method: "POST",
            path: "/v1/streaming.start",
            body: {
              session_id: sessionId,
            },
          },
        ],
        true,
      );
    }

    const instructions = [
      "Open the HeyGen render target/session before joining Teams.",
      renderUrl
        ? `HeyGen render URL: ${renderUrl}`
        : "HeyGen render URL was not returned by API. Open HeyGen dashboard and locate the active streaming session.",
      sessionId ? `HeyGen session ID: ${sessionId}` : "HeyGen session ID not returned by API response.",
      "Capture the HeyGen window in OBS and enable OBS Virtual Camera.",
    ];

    this.state = {
      sessionId,
      renderUrl,
      instructions,
      token,
    };
    this.emitStatus({ status: "ready", detail: "HeyGen avatar session initialized." });

    return {
      sessionId,
      renderUrl,
      instructions,
    };
  }

  public async feedAudio(_agentAudioStream: Buffer): Promise<void> {
    // V1 keeps HeyGen integration intentionally lightweight:
    // avatar rendering target is initialized; audio-driven animation is managed in HeyGen UI/session config.
  }

  public getRenderInstructions(): string[] {
    return this.state.instructions;
  }

  public onStatus(callback: (status: ProviderStatusUpdate) => void): () => void {
    this.statusCallbacks.push(callback);
    return () => {
      const index = this.statusCallbacks.indexOf(callback);
      if (index >= 0) {
        this.statusCallbacks.splice(index, 1);
      }
    };
  }

  public async stop(): Promise<void> {
    if (!this.apiKey) {
      return;
    }
    if (this.state.sessionId) {
      await this.requestFallback(
        [
          {
            method: "POST",
            path: "/v1/streaming.stop",
            body: { session_id: this.state.sessionId },
          },
        ],
        true,
      );
    }
    this.emitStatus({ status: "stopped", detail: "HeyGen avatar session stopped." });
  }

  private emitStatus(status: ProviderStatusUpdate): void {
    this.statusCallbacks.forEach((callback) => callback(status));
  }

  private async requestFallback(
    options: Array<{ method: "POST" | "GET"; path: string; body?: JsonRecord }>,
    allowFailure: boolean,
  ): Promise<JsonRecord> {
    let lastError: Error | undefined;

    for (const option of options) {
      try {
        return await this.request(option.method, option.path, option.body);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }

    if (allowFailure) {
      return {};
    }

    throw lastError ?? new Error("HeyGen request failed.");
  }

  private async request(method: "POST" | "GET", path: string, body?: JsonRecord): Promise<JsonRecord> {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, this.requestTimeoutMs);
    try {
      const response = await fetch(`${this.apiBaseUrl}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Api-Key": this.apiKey ?? "",
        },
        body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`HeyGen ${path} failed with ${response.status}: ${text}`);
      }

      const json = await response.json();
      if (typeof json === "object" && json !== null && !Array.isArray(json)) {
        return json as JsonRecord;
      }
      return {};
    } finally {
      clearTimeout(timeout);
    }
  }
}

function extractString(source: JsonRecord, paths: string[]): string | undefined {
  for (const path of paths) {
    const value = getNestedValue(source, path);
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

function getNestedValue(source: JsonRecord, path: string): unknown {
  const keys = path.split(".");
  let current: unknown = source;
  for (const key of keys) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) {
      return undefined;
    }
    current = (current as JsonRecord)[key];
  }
  return current;
}
