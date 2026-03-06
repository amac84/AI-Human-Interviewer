import { spawn } from "node:child_process";

export interface ResampleTo16kMonoOptions {
  ffmpegPath?: string;
  inputFormat?: "s16le" | "f32le";
  inputSampleRate?: number;
  inputChannels?: number;
}

export async function resampleTo16kMono(
  input: Buffer,
  options: ResampleTo16kMonoOptions = {},
): Promise<Buffer> {
  if (input.length === 0) {
    return Buffer.alloc(0);
  }

  const ffmpegPath = options.ffmpegPath ?? "ffmpeg";
  const inputFormat = options.inputFormat ?? "s16le";
  const inputSampleRate = options.inputSampleRate ?? 16000;
  const inputChannels = options.inputChannels ?? 1;

  return new Promise<Buffer>((resolve, reject) => {
    const args = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      inputFormat,
      "-ar",
      String(inputSampleRate),
      "-ac",
      String(inputChannels),
      "-i",
      "pipe:0",
      "-f",
      "s16le",
      "-ac",
      "1",
      "-ar",
      "16000",
      "pipe:1",
    ];

    const ffmpeg = spawn(ffmpegPath, args, { stdio: ["pipe", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    const errors: Buffer[] = [];

    ffmpeg.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    ffmpeg.stderr.on("data", (chunk: Buffer) => {
      errors.push(chunk);
    });

    ffmpeg.on("error", (error) => {
      reject(error);
    });

    ffmpeg.on("close", (code) => {
      if (code !== 0) {
        const stderrText = Buffer.concat(errors).toString("utf8");
        reject(new Error(`ffmpeg exited with code ${code}. ${stderrText}`));
        return;
      }
      resolve(Buffer.concat(chunks));
    });

    ffmpeg.stdin.end(input);
  });
}
