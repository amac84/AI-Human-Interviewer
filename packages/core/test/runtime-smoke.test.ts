import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type {
  AdapterStatusUpdate,
  AudioAdapter,
  AvatarProvider,
  AvatarSessionConfig,
  AvatarSessionResult,
  ConversationProvider,
  ConversationSessionConfig,
  ProviderStatusUpdate,
} from "../src/providers.js";
import { SessionRuntime } from "../src/runtime/session-runtime.js";
import type { TranscriptLine } from "../src/types/transcript.js";

class FakeConversationProvider implements ConversationProvider {
  public readonly name = "fake-conversation";
  private transcriptCallbacks: Array<(line: TranscriptLine) => void> = [];
  private audioCallbacks: Array<(buffer: Buffer) => void> = [];
  private statusCallbacks: Array<(status: ProviderStatusUpdate) => void> = [];

  public async createConversationSession(_config: ConversationSessionConfig): Promise<void> {
    this.statusCallbacks.forEach((callback) => callback({ status: "ready", detail: "fake ready" }));
  }

  public async sendAudioFrame(_buffer: Buffer): Promise<void> {
    this.transcriptCallbacks.forEach((callback) =>
      callback({
        ts: new Date().toISOString(),
        speaker: "candidate",
        text: "candidate line",
        isFinal: true,
      }),
    );
    this.audioCallbacks.forEach((callback) => callback(Buffer.alloc(640, 1)));
  }

  public onTranscript(callback: (line: TranscriptLine) => void): () => void {
    this.transcriptCallbacks.push(callback);
    return () => {
      this.transcriptCallbacks = this.transcriptCallbacks.filter((item) => item !== callback);
    };
  }

  public onAgentAudio(callback: (buffer: Buffer) => void): () => void {
    this.audioCallbacks.push(callback);
    return () => {
      this.audioCallbacks = this.audioCallbacks.filter((item) => item !== callback);
    };
  }

  public onStatus(callback: (status: ProviderStatusUpdate) => void): () => void {
    this.statusCallbacks.push(callback);
    return () => {
      this.statusCallbacks = this.statusCallbacks.filter((item) => item !== callback);
    };
  }

  public async stop(): Promise<void> {
    this.statusCallbacks.forEach((callback) => callback({ status: "stopped", detail: "fake stopped" }));
  }
}

class FakeAudioAdapter implements AudioAdapter {
  public readonly name = "fake-adapter";
  private audioInCallbacks: Array<(buffer: Buffer) => void> = [];
  private statusCallbacks: Array<(status: AdapterStatusUpdate) => void> = [];
  public playedBytes = 0;

  public async start(): Promise<void> {
    this.statusCallbacks.forEach((callback) => callback({ status: "ready" }));
    this.audioInCallbacks.forEach((callback) => callback(Buffer.alloc(640, 2)));
  }

  public onAudioIn(callback: (buffer: Buffer) => void): () => void {
    this.audioInCallbacks.push(callback);
    return () => {
      this.audioInCallbacks = this.audioInCallbacks.filter((item) => item !== callback);
    };
  }

  public onStatus(callback: (status: AdapterStatusUpdate) => void): () => void {
    this.statusCallbacks.push(callback);
    return () => {
      this.statusCallbacks = this.statusCallbacks.filter((item) => item !== callback);
    };
  }

  public async playAudio(buffer: Buffer): Promise<void> {
    this.playedBytes += buffer.length;
  }

  public async stop(): Promise<void> {
    this.statusCallbacks.forEach((callback) => callback({ status: "stopped" }));
  }
}

class FakeAvatarProvider implements AvatarProvider {
  public readonly name = "fake-avatar";
  private statusCallbacks: Array<(status: ProviderStatusUpdate) => void> = [];
  private instructions = ["Open fake avatar"];

  public async startAvatarSession(_config: AvatarSessionConfig): Promise<AvatarSessionResult> {
    this.statusCallbacks.forEach((callback) => callback({ status: "ready" }));
    return {
      sessionId: "fake-avatar-session",
      instructions: this.instructions,
    };
  }

  public async feedAudio(_agentAudioStream: Buffer): Promise<void> {
    // No-op for smoke test.
  }

  public getRenderInstructions(): string[] {
    return this.instructions;
  }

  public async stop(): Promise<void> {
    this.statusCallbacks.forEach((callback) => callback({ status: "stopped" }));
  }

  public onStatus(callback: (status: ProviderStatusUpdate) => void): () => void {
    this.statusCallbacks.push(callback);
    return () => {
      this.statusCallbacks = this.statusCallbacks.filter((item) => item !== callback);
    };
  }
}

describe("SessionRuntime", () => {
  it("writes required session artifacts during start/stop", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ai-interviewer-runtime-"));
    const runtime = new SessionRuntime({
      sessionRootDir: root,
      configSnapshot: { sample: true },
      conversationProvider: new FakeConversationProvider(),
      conversationConfig: {
        agentId: "agent-1",
      },
      audioAdapter: new FakeAudioAdapter(),
      avatarProvider: new FakeAvatarProvider(),
      avatarConfig: {
        avatarId: "avatar-1",
      },
    });

    const started = await runtime.startSession();
    await new Promise((resolve) => setTimeout(resolve, 25));
    await runtime.stopSession("test");

    const transcriptFile = await readFile(started.artifacts.transcriptPath, "utf8");
    const eventsFile = await readFile(started.artifacts.eventsPath, "utf8");
    const summaryFile = await readFile(started.artifacts.summaryPath, "utf8");

    expect(transcriptFile).toContain('"speaker":"candidate"');
    expect(eventsFile).toContain('"type":"session.start"');
    expect(eventsFile).toContain('"type":"session.stop"');
    expect(summaryFile).toContain('"stopReason": "test"');
  });
});
