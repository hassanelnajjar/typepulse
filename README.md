# TypePulse (working name)

A private two-person chat that shows an **estimated** tone for each message as a gentle visual cue. This repository is **milestone 1**: a mobile web app prototype. It runs in two ways:

- **Demo mode** (no server): both partners on one device, nothing leaves the browser.
- **Test server mode**: two phones chat through a tiny Node server (`server/index.ts`), for trying the idea with a friend.

> **Read this first.** Tone in this build comes from a **simulated** engine. It measures nothing about the sender and exists only so the screens can be tested. There is no trained model and **no encryption**: the test server can read messages. Don't use it for anything private.

## Run it

Requires Node 22 and npm 10.

```bash
npm ci            # install exact pinned versions (see package-lock.json)
npm run dev       # dev server, also reachable from your phone on the same Wi-Fi
npm test          # unit tests (Vitest)
npm run build     # type-check + production build into dist/
npm run preview   # serve the production build in demo mode (enables the offline service worker)
npm start         # after npm run build: run the test server on http://localhost:8787 (PORT to change)
```

The app picks its mode automatically: if the page was served by the test server it uses it, otherwise it runs the demo. Add `?demo` to the URL to force demo mode.

To try it on your phone: run `npm run dev`, then open the `Network:` address it prints (for example `http://192.168.1.20:5173`) in your phone's browser. Use the browser menu's "Add to Home screen" to install it. No `.env` is needed; `.env.example` documents future settings.

Pinned dependency versions: TypeScript 5.9.3, Vite 7.3.8, Vitest 4.1.12, @types/node 22.20.7. The server has no runtime dependencies. The `.npmrc` sets `legacy-peer-deps` to work around an npm 10 peer-resolution crash with Vitest's optional peers.

## Put it online for a two-phone test (Render)

1. Sign in at [render.com](https://render.com) with GitHub and allow it to see this repository.
2. Choose **New > Blueprint**, pick this repository and press **Apply**. Render reads `render.yaml`, builds, and gives you a link like `https://typepulse-test.onrender.com`.
3. Open the link on both phones. One taps **Create invite** and sends the code; the other enters it.

Free-plan caveats: the server sleeps after about 15 minutes without visitors and takes up to a minute to wake. It keeps everything in memory, so a sleep, restart or redeploy wipes pairings and messages and you pair again. Set `DATA_FILE` to a path on a persistent disk (paid plans) to keep data across restarts.

What the test server enforces: random per-device tokens issued at pairing (no accounts), pair membership on every call, sender-only tone edits, recipient-only reactions, tone dropped unless both partners opted in, single-use 10-minute invites, unpair revokes both tokens and deletes the chat, per-IP rate limits, 8 KB request and 2,000-character message limits, and no message content in logs.

## Try the demo

1. As **A**, tap **Create invite**. A 6-character code appears and expires after 10 minutes.
2. Switch **Viewing as** to **B**, enter the code and tap **Pair**.
3. In **Settings**, turn on **Share my message tone** for B, switch to A and turn it on there too. Tone is only attached when both partners opt in.
4. Pick a **Simulated tone** (or Auto) and send messages. Switch between A and B to see each side. The latest received tone tints the background for 20 seconds.
5. Senders can **correct** or **remove** the tone on their own messages. Recipients can react with ♥.
6. Settings also has Arabic/English, reduced motion, simulated offline (messages queue and send on reconnect), unpair (deletes the chat) and reset.

Two tabs in the same browser stay in sync, so you can also put A and B side by side. For two different devices, use the test server above.

## Architecture

```mermaid
flowchart LR
  UI["UI (src/main.ts, src/ui)\nRTL, i18n, reduced motion"] --> Consent["Consent (src/core/consent.ts)\nconfidence gate"]
  UI --> Engine["EmotionEngine interface (src/emotion/engine.ts)\nSimulatedEmotionEngine for now"]
  Engine -. milestone 2 .-> Features["FeatureExtractor (src/emotion/features.ts)\ntyping timing aggregates"]
  UI --> Transport["ChatTransport interface (src/transport)"]
  Transport --> Demo["LocalDemoTransport\none device"]
  Transport --> TS["TestServerTransport\nJSON + server-sent events"]
  TS --> Server["server/index.ts\nNode, in-memory, NOT encrypted"]
  Demo --> Ops["Shared room rules (src/core/ops.ts)"]
  Server --> Ops
  Ops --> Pairing["Pairing (src/core/pairing.ts)\nexpiring invites, exactly two members"]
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

`npm test` runs 15 tests: pairing and invite expiry, mutual opt-in, message validation, delivery states, sender-only correction and recipient-only reactions, unpair deletion, the demo offline queue, engine output shape and fallback, the confidence gate, Arabic/English string parity, and an end-to-end test of the test server (pairing, relay, consent, membership and token revocation).

## Limitations and next steps

- Simulated tone only. No typing features are captured yet (milestone 2 will use `input`, `beforeinput` and composition events, because mobile keyboards often hide individual keys).
- The test server has no accounts, no encryption and no durable storage. It is for short trials only; a production backend with real authentication and vetted end-to-end encryption is milestone 5.
- **Not encrypted.** Do not use for real private conversations.
- No consent/labeling flows, calibration or personalization yet (milestone 3); no training pipeline (milestone 4).
- Not yet measured on low-end devices. The production bundle is about 8 KB gzipped (JS + CSS).
