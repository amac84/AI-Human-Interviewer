import type { SessionEvent } from "./events.js";
import type { TranscriptLine } from "./transcript.js";

export interface SessionSummary {
  sessionId: string;
  startedAt: string;
  stoppedAt: string;
  durationMs: number;
  stopReason: string;
  providerStatuses: Record<string, string>;
  adapterStatuses: Record<string, string>;
  metrics: {
    eventCount: number;
    transcriptLineCount: number;
    transcriptFinalCount: number;
    transcriptPartialCount: number;
    audioInBytes: number;
    audioOutBytes: number;
    audioInFrames: number;
    audioOutFrames: number;
  };
  errors: Array<{
    ts: string;
    message: string;
  }>;
}

export interface SessionArtifactsPaths {
  sessionDir: string;
  transcriptPath: string;
  eventsPath: string;
  summaryPath: string;
  configPath: string;
}

export interface SessionRuntimeStartResult {
  sessionId: string;
  artifacts: SessionArtifactsPaths;
  avatarRenderInstructions?: string[];
}

export interface SessionRuntimeHooks {
  onEvent?: (event: SessionEvent) => void;
  onTranscript?: (line: TranscriptLine) => void;
}
