import "./ui/style.css";
import { isExpired } from "./core/pairing";
import { payloadFor } from "./core/consent";
import { partnerOf, sharingActive } from "./core/ops";
import { randomId } from "./core/ids";
import { TONES, type Message, type Prefs, type Tone, type UserId } from "./core/types";
import { inferWithFallback, SimulatedEmotionEngine } from "./emotion/engine";
import { LocalDemoTransport } from "./transport/demo";
import { serverAvailable, TestServerTransport } from "./transport/server";
import type { ChatTransport, ViewState } from "./transport/transport";
import { t as tr, TONE_ICON, TONE_NAMES, type StringKey } from "./ui/i18n";

const PREFS_KEY = "typepulse.prefs";
let prefs: Prefs = { lang: "en", reducedMotion: "system" };
try {
  prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
} catch {
  /* defaults */
}
function savePrefs(): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

let transport: ChatTransport;
let demo: LocalDemoTransport | undefined;
let forcedTone: Tone | "auto" = "auto";
let settingsOpen = false;
let pairError = "";
let bgTimer: number | undefined;
let lastBgMessageId: string | undefined;
const engine = new SimulatedEmotionEngine(() => forcedTone);

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const L = (key: StringKey) => tr(prefs.lang, key);

/** Who is acting on this screen. In server mode, A until paired. */
function me(s: ViewState = transport.getState()): UserId {
  return s.me ?? "A";
}

function render(s: ViewState = transport.getState()): void {
  const lang = prefs.lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.documentElement.dataset.motion = prefs.reducedMotion === "system" ? "" : prefs.reducedMotion === "on" ? "reduce" : "full";
  const viewer = me(s);

  $("#header").innerHTML = `
    <div class="title"><strong>${L("appName")}</strong><span class="badge">${L(demo ? "demoBadge" : "serverBadge")}</span></div>
    <div class="controls">
      ${demo ? `<label>${L("viewingAs")}
        <select id="viewer" aria-label="${L("viewingAs")}">
          <option value="A" ${viewer === "A" ? "selected" : ""}>A</option>
          <option value="B" ${viewer === "B" ? "selected" : ""}>B</option>
        </select>
      </label>` : ""}
      <button id="open-settings" type="button" aria-expanded="${settingsOpen}">${L("settings")}</button>
    </div>`;

  const code = document.querySelector<HTMLInputElement>("#code")?.value ?? "";
  const main = $("#main");
  if (settingsOpen) main.innerHTML = settingsView(s);
  else if (!s.pair) main.innerHTML = pairingView(s);
  else main.innerHTML = chatView(s);
  const codeInput = document.querySelector<HTMLInputElement>("#code");
  if (codeInput) codeInput.value = code;

  $("#composer").hidden = !s.pair || settingsOpen;
  $("#sim-tone-label").textContent = L("simTone");
  $<HTMLInputElement>("#draft").placeholder = L("composerPlaceholder");
  $("#send").textContent = L("send");
  $<HTMLSelectElement>("#sim-tone").innerHTML =
    `<option value="auto">${L("auto")}</option>` +
    TONES.map((x) => `<option value="${x}" ${forcedTone === x ? "selected" : ""}>${TONE_NAMES[lang][x]}</option>`).join("");

  if (s.pair && !settingsOpen) {
    const list = $("#messages");
    list.scrollTop = list.scrollHeight;
    if (document.visibilityState === "visible") void transport.markRead(viewer);
  }
  updateBackground(s);
}

function pairingView(s: ViewState): string {
  const now = Date.now();
  const inv = s.invite;
  let mine = "";
  if (inv && inv.createdBy === me(s)) {
    mine = isExpired(inv, now)
      ? `<p class="warn">${L("expired")}</p>`
      : `<p>${L("yourCode")}: <code class="code">${inv.code}</code></p>
         <p class="muted">${L("expiresIn")} ${Math.ceil((inv.expiresAt - now) / 60000)} min</p>`;
  }
  return `
    <section class="card">
      <h1>${L("pairTitle")}</h1>
      <p class="muted">${L(demo ? "pairHelp" : "pairHelpServer")}</p>
      <button id="create-invite" type="button">${L("createInvite")}</button>
      ${mine}
      <form id="accept-form">
        <label for="code">${L("enterCode")}</label>
        <div class="row">
          <input id="code" autocomplete="off" autocapitalize="characters" maxlength="6" dir="ltr" />
          <button type="submit">${L("pairBtn")}</button>
        </div>
        ${pairError ? `<p class="warn" role="alert">${pairError}</p>` : ""}
      </form>
    </section>`;
}

function chatView(s: ViewState): string {
  const msgs = s.messages.filter((m) => m.pairId === s.pair!.id);
  const items = msgs.length ? msgs.map((m) => messageView(m, s)).join("") : `<p class="muted center">${L("empty")}</p>`;
  return `
    <p class="disclaimer">${L("disclaimer")}</p>
    ${!s.online ? `<p class="disclaimer warn" role="status">${L("connecting")}</p>` : ""}
    <ol id="messages" class="messages" aria-live="polite">${items}</ol>`;
}

function messageView(m: Message, s: ViewState): string {
  const lang = prefs.lang;
  const mine = m.senderId === me(s);
  const tone = m.tone;
  let cue = "";
  if (tone) {
    const notes = [L("estimate")];
    if (tone.simulated) notes.push(L("simulated"));
    if (tone.correctedBySender) notes.push(L("corrected"));
    cue = `<span class="cue tone-${tone.label}"><span aria-hidden="true">${TONE_ICON[tone.label]}</span>
      ${TONE_NAMES[lang][tone.label]} <small>(${notes.join(lang === "ar" ? "، " : ", ")})</small></span>`;
  }
  const correct = mine && sharingActive(s) && m.delivery !== "queued"
    ? `<select class="correct" data-id="${m.id}" aria-label="${L("correct")}">
         <option value="">${L("correct")}…</option>
         ${TONES.map((x) => `<option value="${x}">${TONE_NAMES[lang][x]}</option>`).join("")}
         <option value="retract">${L("retract")}</option>
       </select>`
    : "";
  const status = mine ? `<span class="status">${L(`q_${m.delivery}` as StringKey)}</span>` : "";
  const react = !mine
    ? `<button type="button" class="react ${m.reaction ? "on" : ""}" data-id="${m.id}" aria-pressed="${!!m.reaction}" aria-label="${L("react")}">♥</button>`
    : m.reaction ? `<span class="reaction" aria-label="${L("react")}">♥</span>` : "";
  const time = new Date(m.timestamp).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  return `
    <li class="msg ${mine ? "mine" : "theirs"} ${tone ? `tone-${tone.label}` : ""}">
      <div class="bubble" dir="auto">${esc(m.body)}</div>
      <div class="meta">${cue}<span class="time">${time}</span>${status}${react}${correct}</div>
    </li>`;
}

function settingsView(s: ViewState): string {
  const viewer = me(s);
  const partner = partnerOf(viewer);
  return `
    <section class="card">
      <h1>${L("settings")}${demo ? ` (${viewer})` : ""}</h1>
      ${s.pair ? `
        <label class="switch"><input type="checkbox" id="share-tone" ${s.toneSharing[viewer] ? "checked" : ""}/> ${L("shareTone")}</label>
        <p class="muted">${L("shareToneHelp")}</p>
        <p>${L("partnerSharing")}: <strong>${s.toneSharing[partner] ? L("on") : L("off")}</strong></p>` : ""}
      ${demo ? `<label class="switch"><input type="checkbox" id="offline" ${!s.online ? "checked" : ""}/> ${L("offline")}</label>` : ""}
      <label>${L("language")}
        <select id="lang"><option value="en" ${prefs.lang === "en" ? "selected" : ""}>English</option><option value="ar" ${prefs.lang === "ar" ? "selected" : ""}>العربية</option></select>
      </label>
      <label>${L("reducedMotion")}
        <select id="motion">
          <option value="system" ${prefs.reducedMotion === "system" ? "selected" : ""}>${L("rm_system")}</option>
          <option value="on" ${prefs.reducedMotion === "on" ? "selected" : ""}>${L("on")}</option>
          <option value="off" ${prefs.reducedMotion === "off" ? "selected" : ""}>${L("off")}</option>
        </select>
      </label>
      ${s.pair ? `<button type="button" id="unpair" class="danger">${L("unpair")}</button>` : ""}
      ${demo ? `<button type="button" id="reset" class="danger">${L("resetDemo")}</button>` : ""}
      <button type="button" id="close-settings">${L("close")}</button>
    </section>`;
}

/** Temporary background from the latest received message's tone. Fades after 20 s. */
function updateBackground(s: ViewState): void {
  const latest = [...s.messages].reverse().find((m) => m.senderId !== me(s));
  const key = latest ? `${latest.id}:${latest.tone?.label ?? ""}` : undefined;
  if (!latest) document.body.dataset.bg = "";
  if (!latest || key === lastBgMessageId) return;
  lastBgMessageId = key;
  document.body.dataset.bg = latest.tone && latest.tone.label !== "unknown" ? latest.tone.label : "";
  clearTimeout(bgTimer);
  bgTimer = window.setTimeout(() => (document.body.dataset.bg = ""), 20000);
}

/** Sends at once; the tone estimate runs afterwards and never blocks sending. */
async function sendNow(text: string): Promise<void> {
  const body = text.trim();
  const s = transport.getState();
  if (!body || !s.pair) return;
  const sender = me(s);
  const id = randomId();
  await transport.send(sender, { id, body, timestamp: Date.now() });
  const estimate = await inferWithFallback(engine, { messageId: id, text: body });
  const tone = payloadFor(estimate, sharingActive(transport.getState()));
  await transport.attachTone(sender, id, tone);
}

// ---- events (delegated, so re-rendering keeps them working) ----
function wireEvents(): void {
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement & HTMLSelectElement;
    const viewer = me();
    if (el.id === "viewer" && demo) {
      pairError = "";
      lastBgMessageId = undefined;
      // Drafts belong to one person and are never shown to the partner.
      $<HTMLInputElement>("#draft").value = "";
      demo.setViewer(el.value as UserId);
    } else if (el.id === "sim-tone") forcedTone = el.value as Tone | "auto";
    else if (el.id === "share-tone") void transport.setSharing(viewer, el.checked);
    else if (el.id === "offline" && demo) demo.setOffline(viewer, el.checked);
    else if (el.id === "lang") {
      prefs.lang = el.value as Prefs["lang"];
      savePrefs();
      render();
    } else if (el.id === "motion") {
      prefs.reducedMotion = el.value as Prefs["reducedMotion"];
      savePrefs();
      render();
    } else if (el.classList.contains("correct") && el.value)
      void transport.correctTone(viewer, el.dataset.id!, el.value as Tone | "retract");
  });

  document.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest("button");
    if (!el) return;
    const viewer = me();
    if (el.id === "open-settings") settingsOpen = !settingsOpen;
    else if (el.id === "close-settings") settingsOpen = false;
    else if (el.id === "create-invite") {
      pairError = "";
      void transport.createInvite(viewer);
      return;
    } else if (el.id === "unpair") {
      settingsOpen = false;
      void transport.unpair(viewer);
    } else if (el.id === "reset" && demo) {
      settingsOpen = false;
      demo.reset();
    } else if (el.classList.contains("react")) {
      void transport.react(viewer, el.dataset.id!, "♥");
      return;
    } else return;
    render();
  });

  document.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    if (form.id === "accept-form") {
      const code = $<HTMLInputElement>("#code").value;
      const r = await transport.acceptInvite(me(), code);
      pairError = r.ok ? "" : L(`err_${r.reason}` as StringKey);
      const input = document.querySelector<HTMLInputElement>("#code");
      if (r.ok && input) input.value = "";
      render();
    } else if (form.id === "composer") {
      const draft = $<HTMLInputElement>("#draft");
      const text = draft.value;
      draft.value = "";
      draft.focus();
      void sendNow(text);
    }
  });

  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && render());
  // Keep the invite countdown fresh while on the pairing screen.
  setInterval(() => !transport.getState().pair && !settingsOpen && render(), 30000);
}

async function start(): Promise<void> {
  if (await serverAvailable()) transport = new TestServerTransport();
  else {
    demo = new LocalDemoTransport();
    const saved = sessionStorage.getItem("tp.viewer");
    if (saved === "A" || saved === "B") demo.viewer = saved;
    demo.subscribe((s) => s.me && sessionStorage.setItem("tp.viewer", s.me));
    transport = demo;
  }
  transport.subscribe((s) => render(s));
  wireEvents();
  render();
  if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => {});
}

void start();
