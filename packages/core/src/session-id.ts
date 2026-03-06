import { randomBytes } from "node:crypto";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function createSessionId(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = pad(now.getUTCMonth() + 1);
  const day = pad(now.getUTCDate());
  const hour = pad(now.getUTCHours());
  const minute = pad(now.getUTCMinutes());
  const second = pad(now.getUTCSeconds());
  const suffix = randomBytes(3).toString("hex");
  return `${year}${month}${day}-${hour}${minute}${second}-${suffix}`;
}
