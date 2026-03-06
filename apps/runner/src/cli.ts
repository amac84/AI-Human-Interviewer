#!/usr/bin/env node

import { runCommand } from "./commands/run.js";
import type { RunCommandArgs } from "./config/load-config.js";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const command = argv[0];

  if (!command || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command !== "run") {
    throw new Error(`Unknown command "${command}". Supported command: run`);
  }

  const options = parseOptions(argv.slice(1));
  const args: RunCommandArgs = {
    planPath: options.plan ?? "./plans/sample.json",
    devicesPath: options.devices ?? "./devices/windows.json",
    voiceId: options.voice,
    avatarId: options.avatar ?? process.env.HEYGEN_AVATAR_ID,
    adapter: options.adapter === "local" ? "local" : "windows",
  };

  await runCommand(args);
}

function parseOptions(argv: string[]): Record<string, string> {
  const options: Record<string, string> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      continue;
    }
    const key = token.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for option --${key}`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

function printHelp(): void {
  const lines = [
    "ai-interviewer CLI",
    "",
    "Usage:",
    "  ai-interviewer run --plan ./plans/sample.json --voice <voiceId> --avatar <avatarId> --devices ./devices/windows.json",
    "",
    "Options:",
    "  --plan <path>      Path to plan JSON (default: ./plans/sample.json)",
    "  --devices <path>   Path to devices JSON (default: ./devices/windows.json)",
    "  --voice <id>       ElevenLabs voice ID override",
    "  --avatar <id>      HeyGen avatar ID override",
    "  --adapter <name>   windows (default) or local",
  ];
  console.log(lines.join("\n"));
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});
