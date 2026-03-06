import { describe, expect, it } from "vitest";
import { chunkToFrames } from "../src/audio/chunking.js";

describe("chunkToFrames", () => {
  it("splits pcm buffer into 20ms frames", () => {
    const bytesPerFrame = 640; // 16kHz * 2 bytes * 20ms
    const input = Buffer.alloc(bytesPerFrame * 3 + 10, 1);
    const result = chunkToFrames(input);

    expect(result.bytesPerFrame).toBe(bytesPerFrame);
    expect(result.frames).toHaveLength(3);
    expect(result.remainder.length).toBe(10);
  });

  it("carries prior remainder into next chunk", () => {
    const bytesPerFrame = 640;
    const first = chunkToFrames(Buffer.alloc(300), { remainder: Buffer.alloc(0) });
    const second = chunkToFrames(Buffer.alloc(500), { remainder: first.remainder });

    expect(first.frames).toHaveLength(0);
    expect(first.remainder.length).toBe(300);
    expect(second.frames).toHaveLength(1);
    expect(second.remainder.length).toBe(160);
    expect(second.frames[0].length).toBe(bytesPerFrame);
  });
});
