import type { ConversationSessionConfig, ProviderStatusUpdate } from "@ai-interviewer/core";
import type { TranscriptLine } from "@ai-interviewer/core";

export interface ElevenLabsProviderOptions {
  websocketUrl?: string;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  reconnectMaxAttempts?: number;
}

export interface ElevenLabsSessionConfig extends ConversationSessionConfig {
  apiKey: string;
}

export interface MappedElevenLabsEvent {
  transcript?: TranscriptLine;
  agentAudio?: Buffer;
  status?: ProviderStatusUpdate;
}
