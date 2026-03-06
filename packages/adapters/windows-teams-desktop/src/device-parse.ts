import type { WasapiDeviceInfo } from "./types.js";

export function parseWasapiDevices(ffmpegOutput: string): WasapiDeviceInfo[] {
  const devices: WasapiDeviceInfo[] = [];
  const lines = ffmpegOutput.split(/\r?\n/);

  for (const line of lines) {
    const match = line.match(/"([^"]+)"/);
    if (!match) {
      continue;
    }

    const lower = line.toLowerCase();
    let kind: WasapiDeviceInfo["kind"] = "audio-unknown";
    if (lower.includes("(input)") || lower.includes("capture")) {
      kind = "audio-input";
    } else if (lower.includes("(output)") || lower.includes("render")) {
      kind = "audio-output";
    }

    devices.push({
      name: match[1],
      kind,
      rawLine: line.trim(),
    });
  }

  return uniqueDevices(devices);
}

function uniqueDevices(devices: WasapiDeviceInfo[]): WasapiDeviceInfo[] {
  const seen = new Set<string>();
  const result: WasapiDeviceInfo[] = [];
  for (const device of devices) {
    const key = `${device.kind}:${device.name.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(device);
    }
  }
  return result;
}

export function formatDevicesForMessage(devices: WasapiDeviceInfo[]): string {
  if (devices.length === 0) {
    return "No audio devices detected.";
  }
  return devices
    .map((device) => `- ${device.name} (${device.kind})`)
    .join("\n");
}

export function hasDeviceName(devices: WasapiDeviceInfo[], targetName: string): boolean {
  const normalizedTarget = targetName.trim().toLowerCase();
  return devices.some((device) => device.name.trim().toLowerCase() === normalizedTarget);
}
