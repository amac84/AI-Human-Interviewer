import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createSessionArtifacts } from "../src/fs/session-artifacts.js";
import type { SessionEvent } from "../src/types/events.js";
import type { TranscriptLine } from "../src/types/transcript.js";

describe("session artifacts", () => {
  it("creates files and writes structured logs", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ai-interviewer-artifacts-"));
    const writer = await createSessionArtifacts({
      sessionRootDir: root,
      sessionId: "20260306-101112-abc123",
      configSnapshot: { test: true },
    });

    const event: SessionEvent = {
      ts: new Date().toISOString(),
      sessionId: "20260306-101112-abc123",
      type: "session.start",
      payload: { ok: true },
    };
    const transcript: TranscriptLine = {
      ts: new Date().toISOString(),
      speaker: "candidate",
      text: "hello",
      isFinal: true,
      confidence: 0.98,
    };

    await writer.writeEvent(event);
    await writer.writeTranscript(transcript);
    await writer.writeSummary({
      sessionId: event.sessionId,
      startedAt: event.ts,
      stoppedAt: event.ts,
      durationMs: 100,
      stopReason: "test",
      providerStatuses: {},
      adapterStatuses: {},
      metrics: {
        eventCount: 1,
        transcriptLineCount: 1,
        transcriptFinalCount: 1,
        transcriptPartialCount: 0,
        audioInBytes: 0,
        audioOutBytes: 0,
        audioInFrames: 0,
        audioOutFrames: 0,
      },
      errors: [],
    });

    const transcriptFile = await readFile(writer.paths.transcriptPath, "utf8");
    const eventsFile = await readFile(writer.paths.eventsPath, "utf8");
    const summaryFile = await readFile(writer.paths.summaryPath, "utf8");
    const configFile = await readFile(writer.paths.configPath, "utf8");

    expect(transcriptFile).toContain('"speaker":"candidate"');
    expect(eventsFile).toContain('"type":"session.start"');
    expect(summaryFile).toContain('"stopReason": "test"');
    expect(configFile).toContain('"test": true');
  });
});
