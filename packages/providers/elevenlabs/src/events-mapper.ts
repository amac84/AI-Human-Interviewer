import type { TranscriptLine } from "@ai-interviewer/core";
import type { MappedElevenLabsEvent } from "./types.js";

function getStringValue(object: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = object[key];
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

function getNestedRecord(object: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = object[key];
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function toTranscript(raw: Record<string, unknown>, speaker: TranscriptLine["speaker"], isFinal: boolean): TranscriptLine | undefined {
  const nestedTranscript = getNestedRecord(raw, "transcript");
  const nestedUserTranscript = getNestedRecord(raw, "user_transcript");
  const nestedAgentResponse = getNestedRecord(raw, "agent_response");

  const text = getStringValue(raw, ["text", "message", "transcript"]) ??
    (nestedTranscript ? getStringValue(nestedTranscript, ["text", "message"]) : undefined) ??
    (nestedUserTranscript ? getStringValue(nestedUserTranscript, ["text", "message"]) : undefined) ??
    (nestedAgentResponse ? getStringValue(nestedAgentResponse, ["text", "message"]) : undefined);

  if (!text) {
    return undefined;
  }

  const confidenceRaw = raw.confidence ??
    nestedTranscript?.confidence ??
    nestedUserTranscript?.confidence ??
    nestedAgentResponse?.confidence;

  const confidence = typeof confidenceRaw === "number" ? confidenceRaw : undefined;

  return {
    ts: new Date().toISOString(),
    speaker,
    text,
    isFinal,
    confidence,
  };
}

function toAgentAudio(raw: Record<string, unknown>): Buffer | undefined {
  const nestedAudio = getNestedRecord(raw, "audio_event");
  const base64 = getStringValue(raw, ["audio_base64", "audio", "chunk"]) ??
    (nestedAudio ? getStringValue(nestedAudio, ["audio_base64", "audio"]) : undefined);

  if (!base64) {
    return undefined;
  }

  try {
    return Buffer.from(base64, "base64");
  } catch {
    return undefined;
  }
}

export function mapElevenLabsServerMessage(data: unknown): MappedElevenLabsEvent {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return {};
  }

  const raw = data as Record<string, unknown>;
  const eventType = getStringValue(raw, ["type", "event_type", "event"]);

  if (eventType === "user_transcript" || eventType === "transcript.partial") {
    return {
      transcript: toTranscript(raw, "candidate", eventType !== "transcript.partial"),
    };
  }

  if (eventType === "agent_response" || eventType === "transcript.final") {
    return {
      transcript: toTranscript(raw, "agent", true),
    };
  }

  if (eventType === "transcript") {
    const source = getStringValue(raw, ["speaker", "source"]);
    const speaker = source === "agent" ? "agent" : "candidate";
    const isFinal = raw.is_final === true || raw.final === true || raw.isFinal === true;
    return {
      transcript: toTranscript(raw, speaker, isFinal),
    };
  }

  if (eventType === "audio" || eventType === "agent_audio" || eventType === "audio_output") {
    return {
      agentAudio: toAgentAudio(raw),
    };
  }

  // Attempt best-effort extraction for unknown event shapes.
  const inferredAudio = toAgentAudio(raw);
  if (inferredAudio) {
    return { agentAudio: inferredAudio };
  }

  return {};
}
