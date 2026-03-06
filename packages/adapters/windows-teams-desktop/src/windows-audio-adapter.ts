import type { AdapterStatusUpdate, AudioAdapter } from "@ai-interviewer/core";
import type { ChildProcess } from "node:child_process";
import { formatDevicesForMessage, hasDeviceName } from "./device-parse.js";
import {
  ensureFfmpegAvailable,
  listWasapiDevices,
  spawnWasapiLoopbackCapture,
  spawnWasapiPlayback,
} from "./ffmpeg.js";
import type { WindowsAudioDeviceConfig } from "./types.js";

export class WindowsTeamsDesktopAudioAdapter implements AudioAdapter {
  public readonly name = "windows-teams-desktop";

  private readonly config: Required<Omit<WindowsAudioDeviceConfig, "inputDeviceName" | "outputDeviceName">> &
    Pick<WindowsAudioDeviceConfig, "inputDeviceName" | "outputDeviceName">;
  private readonly audioInCallbacks: Array<(buffer: Buffer) => void> = [];
  private readonly statusCallbacks: Array<(status: AdapterStatusUpdate) => void> = [];

  private captureProcess?: ReturnType<typeof spawnWasapiLoopbackCapture>["process"];
  private playbackProcess?: ReturnType<typeof spawnWasapiPlayback>["process"];
  private isStarted = false;
  private isStopping = false;

  public constructor(config: WindowsAudioDeviceConfig) {
    this.config = {
      ...config,
      ffmpegPath: config.ffmpegPath ?? "ffmpeg",
      sampleRate: config.sampleRate ?? 16000,
      channels: config.channels ?? 1,
    };
  }

  public async start(): Promise<void> {
    if (this.isStarted) {
      return;
    }
    if (process.platform !== "win32") {
      throw new Error(
        "WindowsTeamsDesktopAudioAdapter only runs on Windows. Use the local adapter for non-Windows environments.",
      );
    }
    this.emitStatus({
      status: "starting",
      detail: "Checking ffmpeg availability and WASAPI devices.",
    });

    await ensureFfmpegAvailable(this.config.ffmpegPath);
    const devices = await listWasapiDevices(this.config.ffmpegPath);

    if (!hasDeviceName(devices, this.config.inputDeviceName)) {
      throw new Error(
        [
          `Input device not found: "${this.config.inputDeviceName}"`,
          "Run scripts/check-devices.ts and copy the exact device name.",
          "Detected devices:",
          formatDevicesForMessage(devices),
        ].join("\n"),
      );
    }

    if (!hasDeviceName(devices, this.config.outputDeviceName)) {
      throw new Error(
        [
          `Output device not found: "${this.config.outputDeviceName}"`,
          "Run scripts/check-devices.ts and copy the exact device name.",
          "Detected devices:",
          formatDevicesForMessage(devices),
        ].join("\n"),
      );
    }

    const capture = spawnWasapiLoopbackCapture({
      ffmpegPath: this.config.ffmpegPath,
      inputDeviceName: this.config.inputDeviceName,
      sampleRate: this.config.sampleRate,
      channels: this.config.channels,
    });
    const playback = spawnWasapiPlayback({
      ffmpegPath: this.config.ffmpegPath,
      outputDeviceName: this.config.outputDeviceName,
      sampleRate: this.config.sampleRate,
      channels: this.config.channels,
    });

    this.captureProcess = capture.process;
    this.playbackProcess = playback.process;

    this.captureProcess.stdout.on("data", (chunk) => {
      this.audioInCallbacks.forEach((callback) => callback(chunk));
    });

    this.captureProcess.stderr.on("data", (chunk) => {
      const detail = chunk.toString("utf8").trim();
      if (detail.length > 0) {
        this.emitStatus({
          status: "error",
          detail: `Capture warning/error: ${detail}. ${inferLikelyCause(detail)}`,
        });
      }
    });

    this.playbackProcess.stderr.on("data", (chunk) => {
      const detail = chunk.toString("utf8").trim();
      if (detail.length > 0) {
        this.emitStatus({
          status: "error",
          detail: `Playback warning/error: ${detail}. ${inferLikelyCause(detail)}`,
        });
      }
    });

    this.captureProcess.on("close", (code) => {
      if (!this.isStopping && code !== 0) {
        this.emitStatus({
          status: "error",
          detail: `Capture process exited unexpectedly with code ${code}.`,
        });
      }
    });

    this.playbackProcess.on("close", (code) => {
      if (!this.isStopping && code !== 0) {
        this.emitStatus({
          status: "error",
          detail: `Playback process exited unexpectedly with code ${code}.`,
        });
      }
    });

    this.isStarted = true;
    this.emitStatus({
      status: "ready",
      detail: "Windows audio capture/playback processes started successfully.",
    });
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
    if (!this.playbackProcess || !this.playbackProcess.stdin.writable) {
      throw new Error("Playback process is not available. Did adapter.start() complete successfully?");
    }
    if (buffer.length === 0) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const canWrite = this.playbackProcess!.stdin.write(buffer, (error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });

      if (!canWrite) {
        this.playbackProcess!.stdin.once("drain", () => resolve());
      }
    });
  }

  public async stop(): Promise<void> {
    if (!this.isStarted || this.isStopping) {
      return;
    }
    this.isStopping = true;

    await Promise.all([
      closeProcess(this.captureProcess),
      closeProcess(this.playbackProcess),
    ]);
    this.captureProcess = undefined;
    this.playbackProcess = undefined;
    this.isStarted = false;
    this.emitStatus({
      status: "stopped",
      detail: "Windows audio adapter stopped.",
    });
  }

  private emitStatus(status: AdapterStatusUpdate): void {
    this.statusCallbacks.forEach((callback) => callback(status));
  }
}

async function closeProcess(processHandle?: ChildProcess): Promise<void> {
  if (!processHandle) {
    return;
  }
  if (processHandle.exitCode !== null) {
    return;
  }

  if (!processHandle.killed) {
    processHandle.kill("SIGTERM");
  }

  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      if (!processHandle.killed) {
        processHandle.kill("SIGKILL");
      }
    }, 1_000);

    processHandle.once("close", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

function inferLikelyCause(stderr: string): string {
  const lower = stderr.toLowerCase();
  if (lower.includes("device not found")) {
    return "Likely cause: device name mismatch. Re-run check-devices and use exact names.";
  }
  if (lower.includes("permission") || lower.includes("access denied")) {
    return "Likely cause: Windows audio privacy/permissions blocked access.";
  }
  if (lower.includes("invalid argument")) {
    return "Likely cause: ffmpeg/wasapi format mismatch. Confirm ffmpeg supports wasapi and devices are active.";
  }
  return "Likely cause: ffmpeg could not open this device. Ensure device is enabled and not exclusively locked.";
}
