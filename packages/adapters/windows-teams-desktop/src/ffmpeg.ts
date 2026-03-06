import { spawn } from "node:child_process";
import { parseWasapiDevices } from "./device-parse.js";
import type { SpawnedCaptureAudioProcess, SpawnedPlaybackAudioProcess, WasapiDeviceInfo } from "./types.js";

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export async function ensureFfmpegAvailable(ffmpegPath = "ffmpeg"): Promise<void> {
  const result = await runCommand(ffmpegPath, ["-version"], 10_000);
  if (result.code !== 0) {
    throw new Error(
      `ffmpeg is not available (exit code ${result.code}). stderr: ${result.stderr || "none"}`,
    );
  }
}

export async function listWasapiDevices(ffmpegPath = "ffmpeg"): Promise<WasapiDeviceInfo[]> {
  const result = await runCommand(
    ffmpegPath,
    ["-hide_banner", "-loglevel", "info", "-f", "wasapi", "-list_devices", "true", "-i", "dummy"],
    15_000,
  );

  // ffmpeg typically writes device list to stderr and may return non-zero because "dummy" isn't a real source.
  const combinedOutput = `${result.stdout}\n${result.stderr}`;
  return parseWasapiDevices(combinedOutput);
}

export function spawnWasapiLoopbackCapture(options: {
  ffmpegPath?: string;
  inputDeviceName: string;
  sampleRate?: number;
  channels?: number;
}): SpawnedCaptureAudioProcess {
  const sampleRate = options.sampleRate ?? 16000;
  const channels = options.channels ?? 1;
  const ffmpegPath = options.ffmpegPath ?? "ffmpeg";
  const args = [
    "-hide_banner",
    "-loglevel",
    "warning",
    "-thread_queue_size",
    "4096",
    "-f",
    "wasapi",
    "-i",
    `audio=${options.inputDeviceName}`,
    "-ac",
    String(channels),
    "-ar",
    String(sampleRate),
    "-f",
    "s16le",
    "pipe:1",
  ];

  const process = spawn(ffmpegPath, args, {
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { process, args };
}

export function spawnWasapiPlayback(options: {
  ffmpegPath?: string;
  outputDeviceName: string;
  sampleRate?: number;
  channels?: number;
}): SpawnedPlaybackAudioProcess {
  const sampleRate = options.sampleRate ?? 16000;
  const channels = options.channels ?? 1;
  const ffmpegPath = options.ffmpegPath ?? "ffmpeg";
  const args = [
    "-hide_banner",
    "-loglevel",
    "warning",
    "-f",
    "s16le",
    "-ar",
    String(sampleRate),
    "-ac",
    String(channels),
    "-i",
    "pipe:0",
    "-f",
    "wasapi",
    `audio=${options.outputDeviceName}`,
  ];

  const process = spawn(ffmpegPath, args, {
    stdio: ["pipe", "ignore", "pipe"],
  });
  return { process, args };
}

function runCommand(command: string, args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const process = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const timeout = setTimeout(() => {
      process.kill();
      reject(new Error(`Command timed out: ${command} ${args.join(" ")}`));
    }, timeoutMs);

    process.stdout.on("data", (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });

    process.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });

    process.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });

    process.on("close", (code) => {
      clearTimeout(timeout);
      resolve({
        code: code ?? -1,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
  });
}
