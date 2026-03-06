import { readFile } from "node:fs/promises";
import path from "node:path";
import type { WindowsAudioDeviceConfig } from "@ai-interviewer/adapter-windows-teams-desktop";

export interface InterviewPlan {
  introScript: string;
  mustAsk: string[];
  closingScript: string;
}

export interface RunCommandArgs {
  planPath: string;
  devicesPath: string;
  voiceId?: string;
  avatarId?: string;
  adapter: "windows" | "local";
}

export interface LoadedRunConfig {
  plan: InterviewPlan;
  planPath: string;
  devicesPath: string;
  devicesConfig?: WindowsAudioDeviceConfig;
  adapter: "windows" | "local";
  voiceId?: string;
  avatarId?: string;
  elevenLabs: {
    apiKey: string;
    agentId: string;
  };
  heygen: {
    apiKey?: string;
  };
}

export async function loadRunConfig(args: RunCommandArgs): Promise<LoadedRunConfig> {
  const planPath = path.resolve(process.cwd(), args.planPath);
  const plan = parsePlanJson(await readJsonFile(planPath));

  const devicesPath = path.resolve(process.cwd(), args.devicesPath);
  const devicesConfig = args.adapter === "windows"
    ? parseDeviceConfig(await readJsonFile(devicesPath))
    : undefined;

  const elevenLabsApiKey = process.env.ELEVENLABS_API_KEY;
  const elevenLabsAgentId = process.env.ELEVENLABS_AGENT_ID;
  if (!elevenLabsApiKey) {
    throw new Error("ELEVENLABS_API_KEY is required.");
  }
  if (!elevenLabsAgentId) {
    throw new Error("ELEVENLABS_AGENT_ID is required.");
  }

  return {
    plan,
    planPath,
    devicesPath,
    devicesConfig,
    adapter: args.adapter,
    voiceId: args.voiceId,
    avatarId: args.avatarId,
    elevenLabs: {
      apiKey: elevenLabsApiKey,
      agentId: elevenLabsAgentId,
    },
    heygen: {
      apiKey: process.env.HEYGEN_API_KEY,
    },
  };
}

async function readJsonFile(filePath: string): Promise<unknown> {
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw);
}

function parsePlanJson(value: unknown): InterviewPlan {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Plan JSON must be an object with introScript, mustAsk[], and closingScript.");
  }
  const record = value as Record<string, unknown>;
  const introScript = asNonEmptyString(record.introScript, "introScript");
  const closingScript = asNonEmptyString(record.closingScript, "closingScript");
  const mustAsk = Array.isArray(record.mustAsk) ? record.mustAsk : [];
  if (!Array.isArray(mustAsk) || mustAsk.some((item) => typeof item !== "string")) {
    throw new Error("Plan field mustAsk must be an array of strings.");
  }

  return {
    introScript,
    mustAsk: mustAsk as string[],
    closingScript,
  };
}

function parseDeviceConfig(value: unknown): WindowsAudioDeviceConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Device JSON must be an object.");
  }
  const record = value as Record<string, unknown>;
  return {
    inputDeviceName: asNonEmptyString(record.inputDeviceName, "inputDeviceName"),
    outputDeviceName: asNonEmptyString(record.outputDeviceName, "outputDeviceName"),
    ffmpegPath: typeof record.ffmpegPath === "string" ? record.ffmpegPath : undefined,
    sampleRate: typeof record.sampleRate === "number" ? record.sampleRate : undefined,
    channels: typeof record.channels === "number" ? record.channels : undefined,
  };
}

function asNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Field "${fieldName}" must be a non-empty string.`);
  }
  return value.trim();
}
