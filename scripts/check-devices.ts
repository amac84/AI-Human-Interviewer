import { listWasapiDevices } from "@ai-interviewer/adapter-windows-teams-desktop";

async function main(): Promise<void> {
  if (process.platform !== "win32") {
    console.warn("check-devices.ts is intended for Windows machines. Current platform:", process.platform);
  }

  const ffmpegPath = getFlagValue("--ffmpeg") ?? "ffmpeg";
  const devices = await listWasapiDevices(ffmpegPath);

  if (devices.length === 0) {
    console.log("No WASAPI devices detected. Ensure ffmpeg is installed and run this script on Windows.");
    return;
  }

  console.log("Detected audio devices:");
  for (const device of devices) {
    console.log(`- ${device.name} (${device.kind})`);
  }

  console.log("");
  console.log("Copy exact names into devices/windows.json:");
  console.log(`{`);
  console.log(`  "inputDeviceName": "${devices[0].name}",`);
  console.log(`  "outputDeviceName": "${devices[0].name}"`);
  console.log(`}`);
}

function getFlagValue(flagName: string): string | undefined {
  const index = process.argv.indexOf(flagName);
  if (index < 0) {
    return undefined;
  }
  return process.argv[index + 1];
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});
