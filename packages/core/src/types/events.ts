export type EventType =
  | "session.start"
  | "session.stop"
  | "provider.status"
  | "adapter.status"
  | "audio.in"
  | "audio.out"
  | "transcript.partial"
  | "transcript.final"
  | "error";

export type ProviderState =
  | "idle"
  | "connecting"
  | "ready"
  | "reconnecting"
  | "stopped"
  | "error";

export type AdapterState = "idle" | "starting" | "ready" | "stopped" | "error";

export interface SessionEvent<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  ts: string;
  sessionId: string;
  type: EventType;
  payload: TPayload;
}

export interface ProviderStatusPayload {
  provider: string;
  status: ProviderState;
  detail?: string;
}

export interface AdapterStatusPayload {
  adapter: string;
  status: AdapterState;
  detail?: string;
}
