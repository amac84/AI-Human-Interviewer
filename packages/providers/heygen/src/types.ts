import type { AvatarSessionConfig, AvatarSessionResult, ProviderStatusUpdate } from "@ai-interviewer/core";

export interface HeyGenProviderOptions {
  apiBaseUrl?: string;
  apiKey?: string;
  requestTimeoutMs?: number;
}

export interface HeyGenStartSessionConfig extends AvatarSessionConfig {
  quality?: "low" | "medium" | "high";
}

export interface HeyGenProviderState {
  sessionId?: string;
  renderUrl?: string;
  instructions: string[];
  token?: string;
}

export type HeyGenStatusCallback = (status: ProviderStatusUpdate) => void;
export type HeyGenSessionResult = AvatarSessionResult;
