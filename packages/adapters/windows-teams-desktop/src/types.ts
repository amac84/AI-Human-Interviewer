import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";

export interface WindowsAudioDeviceConfig {
  inputDeviceName: string;
  outputDeviceName: string;
  ffmpegPath?: string;
  sampleRate?: number;
  channels?: number;
}

export interface WasapiDeviceInfo {
  name: string;
  kind: "audio-input" | "audio-output" | "audio-unknown";
  rawLine: string;
}

export interface SpawnedCaptureAudioProcess {
  process: ChildProcessByStdio<null, Readable, Readable>;
  args: string[];
}

export interface SpawnedPlaybackAudioProcess {
  process: ChildProcessByStdio<Writable, null, Readable>;
  args: string[];
}
