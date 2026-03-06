import { readFile } from "node:fs/promises";
import path from "node:path";
import { WindowsTeamsDesktopAudioAdapter, type WindowsAudioDeviceConfig } from "@ai-interviewer/adapter-windows-teams-desktop";

async function main(): Promise<void> {
  if (process.platform !== "win32") {
    throw new Error(`test-audio.ts must run on Windows. Current platform: ${process.platform}`);
  }

  const devicesPath = getFlagValue("--devices") ?? "./devices/windows.json";
  const durationSeconds = Number(getFlagValue("--duration") ?? "8");
  if (Number.isNaN(durationSeconds) || durationSeconds <= 0) {
    throw new Error("Invalid --duration value. Example: --duration 8");
  }

  const config = await loadDevicesConfig(devicesPath);
  const adapter = new WindowsTeamsDesktopAudioAdapter(config);

  let capturedBytes = 0;
  let playbackBytes = 0;

  adapter.onStatus((status) => {
    const detail = status.detail ? ` - ${status.detail}` : "";
    console.log(`[adapter.status] ${status.status}${detail}`);
  });

  adapter.onAudioIn((chunk) => {
    capturedBytes += chunk.length;
  });

  await adapter.start();
  console.log(`Audio adapter started. Running test for ${durationSeconds}s...`);

  const toneFrame = buildSineWavePcmFrame(440, 16000, 0.2, 20);
  const endAt = Date.now() + durationSeconds * 1000;
  while (Date.now() < endAt) {
    await adapter.playAudio(toneFrame);
    playbackBytes += toneFrame.length;
    await sleep(20);
  }

  await adapter.stop();

  console.log("Audio test complete.");
  console.log(`Captured bytes from loopback: ${capturedBytes}`);
  console.log(`Playback bytes sent: ${playbackBytes}`);

  if (capturedBytes <= 0) {
    throw new Error(
      [
        "Loopback capture did not receive audio bytes.",
        "Likely causes:",
        "- Teams speaker/output device is not actively producing sound.",
        "- inputDeviceName does not match the speaker endpoint exactly.",
        "- ffmpeg does not have WASAPI support.",
      ].join("\n"),
    );
  }

  if (playbackBytes <= 0) {
    throw new Error("Playback path failed; no bytes were sent to output device.");
  }

  console.log("PASS: loopback capture and playback path both produced signal.");
}

async function loadDevicesConfig(inputPath: string): Promise<WindowsAudioDeviceConfig> {
  const absolutePath = path.resolve(process.cwd(), inputPath);
  const raw = await readFile(absolutePath, "utf8");
  const json = JSON.parse(raw) as Record<string, unknown>;
  if (typeof json.inputDeviceName !== "string" || json.inputDeviceName.trim().length === 0) {
    throw new Error(`Invalid inputDeviceName in ${absolutePath}`);
  }
  if (typeof json.outputDeviceName !== "string" || json.outputDeviceName.trim().length === 0) {
    throw new Error(`Invalid outputDeviceName in ${absolutePath}`);
  }
  return {
    inputDeviceName: json.inputDeviceName,
    outputDeviceName: json.outputDeviceName,
    ffmpegPath: typeof json.ffmpegPath === "string" ? json.ffmpegPath : undefined,
    sampleRate: typeof json.sampleRate === "number" ? json.sampleRate : 16000,
    channels: typeof json.channels === "number" ? json.channels : 1,
  };
}

function buildSineWavePcmFrame(
  frequencyHz: number,
  sampleRate: number,
  amplitude: number,
  frameMs: number,
): Buffer {
  const sampleCount = Math.floor((sampleRate * frameMs) / 1000);
  const buffer = Buffer.alloc(sampleCount * 2); // s16le mono
  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * frequencyHz * t) * amplitude;
    const intSample = Math.max(-1, Math.min(1, sample)) * 32767;
    buffer.writeInt16LE(Math.round(intSample), i * 2);
  }
  return buffer;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFlagValue(flagName: string): string | undefined {
  const index = process.argv.indexOf(flagName);
  if (index < 0) {
    return undefined;
  }
  return process.argv[index + 1];
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});
