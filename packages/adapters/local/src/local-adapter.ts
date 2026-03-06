import type { AdapterStatusUpdate, AudioAdapter } from "@ai-interviewer/core";

export interface LocalAudioAdapterOptions {
  emitSilence?: boolean;
  silenceFrameBytes?: number;
  silenceIntervalMs?: number;
}

export class LocalAudioAdapter implements AudioAdapter {
  public readonly name = "local";
  private readonly options: Required<LocalAudioAdapterOptions>;
  private readonly audioInCallbacks: Array<(buffer: Buffer) => void> = [];
  private readonly statusCallbacks: Array<(status: AdapterStatusUpdate) => void> = [];
  private timer?: NodeJS.Timeout;
  private started = false;
  private stopped = false;
  public playedAudioBytes = 0;

  public constructor(options: LocalAudioAdapterOptions = {}) {
    this.options = {
      emitSilence: options.emitSilence ?? false,
      silenceFrameBytes: options.silenceFrameBytes ?? 640,
      silenceIntervalMs: options.silenceIntervalMs ?? 20,
    };
  }

  public async start(): Promise<void> {
    this.started = true;
    this.stopped = false;
    this.emitStatus({ status: "ready", detail: "Local adapter ready." });

    if (this.options.emitSilence) {
      this.timer = setInterval(() => {
        const frame = Buffer.alloc(this.options.silenceFrameBytes, 0);
        this.audioInCallbacks.forEach((callback) => callback(frame));
      }, this.options.silenceIntervalMs);
    }
  }

  public onAudioIn(callback: (buffer: Buffer) => void): () => void {
    this.audioInCallbacks.push(callback);
    return () => {
      const index = this.audioInCallbacks.indexOf(callback);
      if (index >= 0) {
        this.audioInCallbacks.splice(index, 1);
      }
    };
  }

  public onStatus(callback: (status: AdapterStatusUpdate) => void): () => void {
    this.statusCallbacks.push(callback);
    return () => {
      const index = this.statusCallbacks.indexOf(callback);
      if (index >= 0) {
        this.statusCallbacks.splice(index, 1);
      }
    };
  }

  public async playAudio(buffer: Buffer): Promise<void> {
    this.playedAudioBytes += buffer.length;
  }

  public async stop(): Promise<void> {
    if (!this.started || this.stopped) {
      return;
    }
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.emitStatus({ status: "stopped", detail: "Local adapter stopped." });
  }

  public injectAudioForTesting(buffer: Buffer): void {
    this.audioInCallbacks.forEach((callback) => callback(buffer));
  }

  private emitStatus(status: AdapterStatusUpdate): void {
    this.statusCallbacks.forEach((callback) => callback(status));
  }
}
