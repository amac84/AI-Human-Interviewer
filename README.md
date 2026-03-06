# AI Interviewer V1 (Teams-first, Windows robot user)

This repository contains V1 of a **Teams-first AI Interviewer** that behaves like a **normal Microsoft Teams participant** on a **dedicated Microsoft-hosted Windows desktop**.

## What this V1 is

- A CLI-first Node.js + TypeScript runtime for operating an interviewer identity (for example `interviewer@company.com`) on Teams desktop.
- Built for a dedicated cloud Windows machine:
  - Preferred: **Windows 365 Cloud PC**
  - Acceptable: dedicated/single-user AVD personal desktop or dedicated Azure Windows VM
- Media routing is designed to stay **inside that Windows machine**.
- Uses:
  - **ElevenLabs** for conversation loop (speech-to-text, agent logic, text-to-speech).
  - **HeyGen** for avatar rendering target.
  - **OBS Virtual Camera** + virtual audio cable/mixer for Teams camera/mic path.

## What this V1 is NOT

- Not a native Teams bot.
- Does **not** use Teams bot APIs for this flow.
- Not Zoom support.
- Not Google Meet support.
- No browser-based UI.
- No scoring/rubric engine.
- No ATS integration.
- No multi-tenant orchestration.
- No automated scheduling.

## Core architecture assumptions

1. The interviewer joins Teams as a normal desktop user.
2. The Teams app, HeyGen output, OBS, and audio routing run on the same dedicated Windows machine.
3. Teams speaker output is loopback-captured and sent to ElevenLabs.
4. ElevenLabs agent audio is played to a chosen output path that feeds the Teams mic path (virtual cable/mixer).

---

## Repository structure

- `apps/runner` — CLI command (`ai-interviewer run`)
- `packages/core` — session runtime, events/transcript model, artifact logging
- `packages/providers/elevenlabs` — ElevenLabs conversation provider wrapper
- `packages/providers/heygen` — HeyGen avatar session wrapper
- `packages/adapters/windows-teams-desktop` — Windows WASAPI + ffmpeg audio adapter
- `packages/adapters/local` — local adapter for non-Windows smoke usage
- `scripts/check-devices.ts` — list Windows audio devices
- `scripts/test-audio.ts` — verify capture/playback path
- `plans/sample.json` — minimal interview plan format
- `devices/windows.example.json` — sample audio device config

---

## Prerequisites

On the dedicated Windows machine:

1. **Node.js 20+**
2. **ffmpeg** available in PATH (must include WASAPI support)
3. **Microsoft Teams desktop app**
4. **OBS Studio** with Virtual Camera
5. **Virtual audio cable / mixer** configured for agent mic routing
6. A dedicated interviewer account signed into Teams desktop
7. ElevenLabs + HeyGen credentials

---

## Installation

```bash
npm install
npm run build
```

---

## Environment variables

Copy `.env.example` to `.env` and fill values:

- `ELEVENLABS_API_KEY`
- `ELEVENLABS_AGENT_ID`
- `HEYGEN_API_KEY`
- `HEYGEN_AVATAR_ID`

If your shell does not auto-load `.env`, export variables before running the CLI.

---

## Device configuration

### 1) List devices

```bash
npm run check-devices
```

### 2) Create device config

Copy `devices/windows.example.json` to `devices/windows.json` and set exact device names:

```json
{
  "inputDeviceName": "EXACT_SPEAKER_DEVICE_NAME_TO_LOOPBACK_CAPTURE",
  "outputDeviceName": "EXACT_OUTPUT_DEVICE_NAME_FOR_AGENT_AUDIO",
  "sampleRate": 16000,
  "channels": 1
}
```

### 3) Test audio paths before full session

```bash
npm run test-audio -- --devices ./devices/windows.json --duration 8
```

This verifies:
- loopback capture receives bytes
- playback pipeline can write bytes to your selected output device

---

## Running a session

```bash
npm run cli -- run --plan ./plans/sample.json --voice <ELEVENLABS_VOICE_ID> --avatar <HEYGEN_AVATAR_ID> --devices ./devices/windows.json
```

Equivalent command after package build:

```bash
npx ai-interviewer run --plan ./plans/sample.json --voice <ELEVENLABS_VOICE_ID> --avatar <HEYGEN_AVATAR_ID> --devices ./devices/windows.json
```

---

## Operator checklist (runbook)

The CLI prints this checklist on startup:

1. Sign into the dedicated Windows 365 / Azure Windows machine
2. Open Microsoft Teams desktop app with the interviewer account
3. Open the HeyGen render target/session
4. In OBS, capture the HeyGen window
5. Start OBS Virtual Camera
6. In Teams device settings:
   - Camera = OBS Virtual Camera
   - Microphone = the virtual cable / mic path used by agent audio
   - Speaker = the device being loopback-captured by this app
7. Join the Teams meeting
8. Confirm transcript is being written locally

---

## Session artifacts

Each run writes to:

`./sessions/<sessionId>/`

Files:
- `transcript.jsonl`
- `events.jsonl`
- `summary.json`
- `config.json`

Transcript line shape:

```json
{ "ts": "...", "speaker": "candidate|agent", "text": "...", "isFinal": true, "confidence": 0.92 }
```

Event line shape: structured JSON objects containing `type`, `ts`, `sessionId`, and `payload`.

---

## Plan format (minimal)

`plans/sample.json` structure:

```json
{
  "introScript": "string",
  "mustAsk": ["string", "string"],
  "closingScript": "string"
}
```

The runner converts this into initial instructions for the ElevenLabs conversation session.

---

## Acceptance test (V1)

1. Run `scripts/check-devices.ts` on the Windows machine.
2. Configure `devices/windows.json`.
3. Run `scripts/test-audio.ts` and confirm capture/playback works.
4. Start CLI runner.
5. Start HeyGen and OBS Virtual Camera.
6. Set Teams camera/mic/speaker correctly.
7. Join a test Teams meeting from the interviewer account.
8. Speak from another participant.
9. Confirm:
   - candidate speech appears in `transcript.jsonl`
   - agent replies audibly in the meeting
   - avatar is visible via OBS Virtual Camera
   - session artifacts are written under `./sessions/<sessionId>/`

---

## Known limitations (V1 MVP)

- ElevenLabs and HeyGen event/payload contracts can evolve; wrappers are intentionally thin and practical.
- HeyGen `feedAudio` is intentionally minimal in this V1 and may rely on HeyGen-side session/render behavior.
- Windows audio routing quality depends on correct virtual cable/mixer setup.
- No production hardening beyond a solid MVP flow.

---

## Troubleshooting

### `Input device not found` / `Output device not found`
- Re-run `npm run check-devices`.
- Copy exact device names (including spaces/case).

### ffmpeg errors or no devices listed
- Verify ffmpeg is installed and available in PATH.
- Verify ffmpeg build supports WASAPI.

### No transcript output
- Confirm Teams speaker device matches `inputDeviceName`.
- Confirm participants are audible on that speaker endpoint.
- Check `events.jsonl` for provider/adaptor status errors.

### Agent audio not heard in Teams
- Confirm Teams microphone points to virtual path fed by `outputDeviceName`.
- Confirm OBS/virtual cable routing is active and not muted.

### HeyGen window not visible in Teams
- Confirm HeyGen session/render target is open.
- Confirm OBS is capturing the correct HeyGen window.
- Confirm OBS Virtual Camera is started and selected in Teams camera settings.
