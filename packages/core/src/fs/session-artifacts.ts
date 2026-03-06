import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SessionEvent } from "../types/events.js";
import type { SessionArtifactsPaths, SessionSummary } from "../types/session.js";
import type { TranscriptLine } from "../types/transcript.js";

export interface CreateSessionArtifactsInput {
  sessionRootDir: string;
  sessionId: string;
  configSnapshot: unknown;
}

export class SessionArtifactsWriter {
  public readonly paths: SessionArtifactsPaths;

  private writeChain: Promise<void> = Promise.resolve();

  public constructor(paths: SessionArtifactsPaths) {
    this.paths = paths;
  }

  public async writeEvent(event: SessionEvent): Promise<void> {
    await this.enqueueWrite(async () => {
      await appendFile(this.paths.eventsPath, `${JSON.stringify(event)}\n`, "utf8");
    });
  }

  public async writeTranscript(line: TranscriptLine): Promise<void> {
    await this.enqueueWrite(async () => {
      await appendFile(this.paths.transcriptPath, `${JSON.stringify(line)}\n`, "utf8");
    });
  }

  public async writeSummary(summary: SessionSummary): Promise<void> {
    await this.enqueueWrite(async () => {
      await writeFile(this.paths.summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    });
  }

  public async flush(): Promise<void> {
    await this.writeChain;
  }

  private async enqueueWrite(work: () => Promise<void>): Promise<void> {
    this.writeChain = this.writeChain.then(work, work);
    await this.writeChain;
  }
}

export async function createSessionArtifacts(
  input: CreateSessionArtifactsInput,
): Promise<SessionArtifactsWriter> {
  const sessionDir = path.resolve(input.sessionRootDir, input.sessionId);
  await mkdir(sessionDir, { recursive: true });

  const transcriptPath = path.join(sessionDir, "transcript.jsonl");
  const eventsPath = path.join(sessionDir, "events.jsonl");
  const summaryPath = path.join(sessionDir, "summary.json");
  const configPath = path.join(sessionDir, "config.json");

  await writeFile(configPath, `${JSON.stringify(input.configSnapshot, null, 2)}\n`, "utf8");
  await writeFile(transcriptPath, "", "utf8");
  await writeFile(eventsPath, "", "utf8");

  return new SessionArtifactsWriter({
    sessionDir,
    transcriptPath,
    eventsPath,
    summaryPath,
    configPath,
  });
}
