import { describe, expect, it } from "vitest";
import { createSessionId } from "../src/session-id.js";

describe("createSessionId", () => {
  it("creates timestamp plus random suffix format", () => {
    const date = new Date("2026-03-06T10:11:12.000Z");
    const sessionId = createSessionId(date);
    expect(sessionId).toMatch(/^20260306-101112-[a-f0-9]{6}$/);
  });
});
