export function printStartupChecklist(): void {
  const lines = [
    "Operator checklist:",
    "1. Sign into the dedicated Windows 365 / Azure Windows machine",
    "2. Open Microsoft Teams desktop app with the interviewer account",
    "3. Open the HeyGen render target/session",
    "4. In OBS, capture the HeyGen window",
    "5. Start OBS Virtual Camera",
    "6. In Teams device settings:",
    "   - Camera = OBS Virtual Camera",
    "   - Microphone = the virtual cable / mic path used by agent audio",
    "   - Speaker = the device being loopback-captured by this app",
    "7. Join the Teams meeting",
    "8. Confirm transcript is being written locally",
  ];

  console.log(lines.join("\n"));
}
