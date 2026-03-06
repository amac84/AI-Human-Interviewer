import { LocalAudioAdapter } from "@ai-interviewer/adapter-local";
import { WindowsTeamsDesktopAudioAdapter } from "@ai-interviewer/adapter-windows-teams-desktop";
import { SessionRuntime } from "@ai-interviewer/core";
import { ElevenLabsConversationProvider } from "@ai-interviewer/provider-elevenlabs";
import { HeyGenAvatarProvider } from "@ai-interviewer/provider-heygen";
import { loadRunConfig, type RunCommandArgs } from "../config/load-config.js";
import { printStartupChecklist } from "../print-checklist.js";

export async function runCommand(args: RunCommandArgs): Promise<void> {
  printStartupChecklist();
  const loaded = await loadRunConfig(args);
  const promptInstructions = buildPromptFromPlan(loaded.plan);

  const conversationProvider = new ElevenLabsConversationProvider();
  const avatarProvider = loaded.heygen.apiKey ? new HeyGenAvatarProvider({ apiKey: loaded.heygen.apiKey }) : undefined;
  const audioAdapter = loaded.adapter === "windows"
    ? new WindowsTeamsDesktopAudioAdapter(loaded.devicesConfig!)
    : new LocalAudioAdapter({ emitSilence: true });

  const runtime = new SessionRuntime({
    sessionRootDir: "sessions",
    configSnapshot: {
      createdAt: new Date().toISOString(),
      adapter: loaded.adapter,
      planPath: loaded.planPath,
      devicesPath: loaded.devicesPath,
      voiceId: loaded.voiceId ?? null,
      avatarId: loaded.avatarId ?? null,
      elevenlabsAgentId: loaded.elevenLabs.agentId,
      hasHeyGenKey: Boolean(loaded.heygen.apiKey),
    },
    conversationProvider,
    conversationConfig: {
      apiKey: loaded.elevenLabs.apiKey,
      agentId: loaded.elevenLabs.agentId,
      voiceId: loaded.voiceId,
      initialInstructions: promptInstructions,
      metadata: {
        source: "ai-interviewer-cli",
      },
    },
    audioAdapter,
    avatarProvider,
    avatarConfig: loaded.avatarId ? { avatarId: loaded.avatarId } : undefined,
    hooks: {
      onEvent: (event) => {
        if (event.type === "provider.status" || event.type === "adapter.status" || event.type === "error") {
          console.log(`[event] ${event.type}: ${JSON.stringify(event.payload)}`);
        }
      },
      onTranscript: (line) => {
        if (line.isFinal) {
          console.log(`[transcript:${line.speaker}] ${line.text}`);
        }
      },
    },
  });

  const started = await runtime.startSession();
  console.log(`Session started: ${started.sessionId}`);
  console.log(`Session directory: ${started.artifacts.sessionDir}`);
  console.log(`Transcript path: ${started.artifacts.transcriptPath}`);
  console.log(`Events path: ${started.artifacts.eventsPath}`);
  if (started.avatarRenderInstructions && started.avatarRenderInstructions.length > 0) {
    console.log("\nHeyGen render instructions:");
    for (const instruction of started.avatarRenderInstructions) {
      console.log(`- ${instruction}`);
    }
  } else if (!avatarProvider) {
    console.log("HEYGEN_API_KEY not set. Running without HeyGen initialization.");
  }

  await waitForShutdownSignal(runtime);
}

function buildPromptFromPlan(plan: {
  introScript: string;
  mustAsk: string[];
  closingScript: string;
}): string {
  const mustAsk = plan.mustAsk.map((question, index) => `${index + 1}. ${question}`).join("\n");
  return [
    "You are an AI interviewer conducting a Microsoft Teams interview.",
    "Follow this interview plan:",
    "",
    `INTRO SCRIPT:\n${plan.introScript}`,
    "",
    mustAsk.length > 0 ? `MUST ASK QUESTIONS:\n${mustAsk}` : "MUST ASK QUESTIONS: (none provided)",
    "",
    `CLOSING SCRIPT:\n${plan.closingScript}`,
    "",
    "Keep responses concise, professional, and conversational.",
  ].join("\n");
}

async function waitForShutdownSignal(runtime: SessionRuntime): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let stopping = false;

    const shutdown = (signal: string) => {
      if (stopping) {
        return;
      }
      stopping = true;
      console.log(`Received ${signal}. Stopping session gracefully...`);
      void runtime.stopSession(signal)
        .then(() => resolve())
        .catch((error: unknown) => reject(error));
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  });
}
