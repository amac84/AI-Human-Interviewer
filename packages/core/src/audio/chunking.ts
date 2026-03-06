export interface ChunkToFramesOptions {
  frameMs?: number;
  sampleRate?: number;
  channels?: number;
  bytesPerSample?: number;
  remainder?: Buffer;
}

export interface ChunkToFramesResult {
  frames: Buffer[];
  remainder: Buffer;
  bytesPerFrame: number;
}

export function chunkToFrames(buffer: Buffer, options: ChunkToFramesOptions = {}): ChunkToFramesResult {
  const frameMs = options.frameMs ?? 20;
  const sampleRate = options.sampleRate ?? 16000;
  const channels = options.channels ?? 1;
  const bytesPerSample = options.bytesPerSample ?? 2;
  const bytesPerFrame = Math.floor((sampleRate * channels * bytesPerSample * frameMs) / 1000);

  const combined = options.remainder && options.remainder.length > 0
    ? Buffer.concat([options.remainder, buffer])
    : buffer;

  const frames: Buffer[] = [];
  let offset = 0;
  while (offset + bytesPerFrame <= combined.length) {
    frames.push(combined.subarray(offset, offset + bytesPerFrame));
    offset += bytesPerFrame;
  }

  const remainder = combined.subarray(offset);

  return {
    frames,
    remainder,
    bytesPerFrame,
  };
}
