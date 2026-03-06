import type { AdapterState, ProviderState } from "./types/events.js";
import type { TranscriptLine } from "./types/transcript.js";

export interface ConversationSessionConfig {
  agentId: string;
  apiKey?: string;
  voiceId?: string;
  initialInstructions?: string;
  metadata?: Record<string, unknown>;
}

export interface ProviderStatusUpdate {
  status: ProviderState;
  detail?: string;
}

export interface AdapterStatusUpdate {
  status: AdapterState;
  detail?: string;
}

export interface AvatarSessionConfig {
  avatarId: string;
}

export interface AvatarSessionResult {
  sessionId?: string;
  renderUrl?: string;
  instructions: string[];
}

export interface ConversationProvider {
  readonly name: string;
  createConversationSession(config: ConversationSessionConfig): Promise<void>;
  sendAudioFrame(buffer: Buffer): Promise<void>;
  onTranscript(callback: (line: TranscriptLine) => void): () => void;
  onAgentAudio(callback: (buffer: Buffer) => void): () => void;
  onStatus(callback: (status: ProviderStatusUpdate) => void): () => void;
  stop(): Promise<void>;
}

export interface AvatarProvider {
  readonly name: string;
  startAvatarSession(config: AvatarSessionConfig): Promise<AvatarSessionResult>;
  feedAudio(agentAudioStream: Buffer): Promise<void>;
  getRenderInstructions(): string[];
  stop(): Promise<void>;
  onStatus?(callback: (status: ProviderStatusUpdate) => void): () => void;
}

export interface AudioAdapter {
  readonly name: string;
  start(): Promise<void>;
  onAudioIn(callback: (buffer: Buffer) => void): () => void;
  onStatus(callback: (status: AdapterStatusUpdate) => void): () => void;
  playAudio(buffer: Buffer): Promise<void>;
  stop(): Promise<void>;
}
