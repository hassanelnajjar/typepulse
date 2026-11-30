# TypePulse (working name)

A private two-person chat that shows an **estimated** tone for each message as a gentle visual cue. This repository is **milestone 1**: a mobile web app prototype that runs entirely on one device in demo mode.

> **Read this first.** Tone in this build comes from a **simulated** engine. It measures nothing about the sender and exists only so the screens can be tested. There is no trained model, no backend and **no encryption** yet. Demo data is synthetic and stays in your browser.

## Run it

Requires Node 22 and npm 10.

```bash
npm ci            # install exact pinned versions (see package-lock.json)
npm run dev       # dev server, also reachable from your phone on the same Wi-Fi
npm test          # unit tests (Vitest)
npm run build     # type-check + production build into dist/
npm run preview   # serve the production build (enables the offline service worker)
```

To try it on your phone: run `npm run dev`, then open the `Network:` address it prints (for example `http://192.168.1.20:5173`) in your phone's browser. Use the browser menu's "Add to Home screen" to install it. No `.env` is needed; `.env.example` documents future settings.

Pinned dependency versions: TypeScript 5.9.3, Vite 7.3.8, Vitest 4.1.12. The `.npmrc` sets `legacy-peer-deps` to work around an npm 10 peer-resolution crash with Vitest's optional peers.

## Try the demo

1. As **A**, tap **Create invite**. A 6-character code appears and expires after 10 minutes.
2. Switch **Viewing as** to **B**, enter the code and tap **Pair**.
3. In **Settings**, turn on **Share my message tone** for B, switch to A and turn it on there too. Tone is only attached when both partners opt in.
4. Pick a **Simulated tone** (or Auto) and send messages. Switch between A and B to see each side. The latest received tone tints the background for 20 seconds.
5. Senders can **correct** or **remove** the tone on their own messages. Recipients can react with ♥.
6. Settings also has Arabic/English, reduced motion, simulated offline (messages queue and send on reconnect), unpair (deletes the chat) and reset.

Two tabs in the same browser stay in sync, so you can also put A and B side by side. Two *different* devices cannot talk yet; that needs the real backend (milestone 5).

## Architecture

```mermaid
flowchart LR
  UI["UI (src/main.ts, src/ui)\nRTL, i18n, reduced motion"] --> Chat["Chat logic (src/core/chat.ts)\nsend, delivery, corrections, unpair"]
  UI --> Pairing["Pairing (src/core/pairing.ts)\nexpiring invites, exactly two members"]
  Chat --> Consent["Consent (src/core/consent.ts)\nmutual opt-in, confidence gate"]
  Chat --> Engine["EmotionEngine interface (src/emotion/engine.ts)\nSimulatedEmotionEngine for now"]
  Engine -. milestone 2 .-> Features["FeatureExtractor (src/emotion/features.ts)\ntyping timing aggregates"]
  Chat --> Transport["ChatTransport interface (src/transport)\nLocalDemoTransport now, realtime backend later"]
```

Key rules the code enforces:

- **Sending never waits for tone.** The message is stored first. Inference runs once afterwards with a 50 ms budget and falls back to `unknown` on timeout or error.
- **Tone travels only after mutual opt-in**, and low-confidence guesses are shown as "Unclear" rather than as a label.
- **Every cue says "estimate"** (and "simulated" in this build), and uses an icon as well as a colour.
- **Drafts are never stored or shared**; the composer clears when you switch partner.
- Only the sender can correct or retract a tone; only the recipient can react.

## Data schema (milestone 1)

See `src/core/types.ts`. A `Message` has `id`, `pairId`, `senderId`, `timestamp`, `body`, `delivery` (`queued | sent | delivered | read`), optional `reaction` and optional `tone` (`label`, `confidence` band, `modelVersion`, `simulated`, `correctedBySender`). In demo mode `body` is **plaintext**. Milestone 5 replaces it with ciphertext from a vetted end-to-end encryption library, and the tone payload will be encrypted too.

## Tests

`npm test` runs 14 unit tests covering pairing and invite expiry, mutual opt-in, offline queue, delivery states, sender-only correction, unpair deletion, engine output shape and fallback, the confidence gate, and Arabic/English string parity.

## Limitations and next steps

- Simulated tone only. No typing features are captured yet (milestone 2 will use `input`, `beforeinput` and composition events, because mobile keyboards often hide individual keys).
- Single-device demo. No accounts, server, authentication, rate limits or cross-device sync.
- **Not encrypted.** Do not use for real private conversations.
- No consent/labeling flows, calibration or personalization yet (milestone 3); no training pipeline (milestone 4).
- Not yet measured on low-end devices. The production bundle is about 8 KB gzipped (JS + CSS).
