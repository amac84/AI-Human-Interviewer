export type TranscriptSpeaker = "candidate" | "agent";

export interface TranscriptLine {
  ts: string;
  speaker: TranscriptSpeaker;
  text: string;
  isFinal: boolean;
  confidence?: number;
}
