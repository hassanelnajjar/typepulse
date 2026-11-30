import "./ui/style.css";
import { acceptInvite, createInvite, isExpired } from "./core/pairing";
import { isToneSharingActive } from "./core/consent";
import { correctTone, markDelivered, markRead, partnerOf, sendMessage, toggleReaction, unpair } from "./core/chat";
import { TONES, type Message, type Tone, type UserId } from "./core/types";
import { SimulatedEmotionEngine } from "./emotion/engine";
import { LocalDemoTransport } from "./transport/demo";
import type { AppState } from "./transport/transport";
import { t as tr, TONE_ICON, TONE_NAMES, type StringKey } from "./ui/i18n";

const transport = new LocalDemoTransport();
let viewer: UserId = (sessionStorage.getItem("tp.viewer") as UserId) || "A";
let forcedTone: Tone | "auto" = "auto";
let settingsOpen = false;
let pairError = "";
let bgTimer: number | undefined;
let lastBgMessageId: string | undefined;
const engine = new SimulatedEmotionEngine(() => forcedTone);

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function L(key: StringKey): string {
  return tr(transport.getState().settings.lang, key);
}

function render(s: AppState): void {
  const lang = s.settings.lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  const rm = s.settings.reducedMotion;
  document.documentElement.dataset.motion = rm === "system" ? "" : rm === "on" ? "reduce" : "full";

  $("#header").innerHTML = `
    <div class="title"><strong>${L("appName")}</strong><span class="badge">${L("demoBadge")}</span></div>
    <div class="controls">
      <label>${L("viewingAs")}
        <select id="viewer" aria-label="${L("viewingAs")}">
          <option value="A" ${viewer === "A" ? "selected" : ""}>A</option>
          <option value="B" ${viewer === "B" ? "selected" : ""}>B</option>
        </select>
      </label>
      <button id="open-settings" type="button" aria-expanded="${settingsOpen}">${L("settings")}</button>
    </div>`;

  const main = $("#main");
  if (settingsOpen) main.innerHTML = settingsView(s);
  else if (!s.pair) main.innerHTML = pairingView(s);
  else main.innerHTML = chatView(s);

  const composer = $("#composer");
  composer.hidden = !s.pair || settingsOpen;
  $("#sim-tone-label").textContent = L("simTone");
  $<HTMLInputElement>("#draft").placeholder = L("composerPlaceholder");
  $("#send").textContent = L("send");
  const sim = $<HTMLSelectElement>("#sim-tone");
  sim.innerHTML =
    `<option value="auto">${L("auto")}</option>` +
    TONES.map((x) => `<option value="${x}" ${forcedTone === x ? "selected" : ""}>${TONE_NAMES[lang][x]}</option>`).join("");
  sim.value = forcedTone;

  if (s.pair && !settingsOpen) {
    const list = $("#messages");
    list.scrollTop = list.scrollHeight;
    markRead(transport, viewer);
  }
  updateBackground(s);
}

function pairingView(s: AppState): string {
  const now = Date.now();
  const inv = s.invite;
  let mine = "";
  if (inv && inv.createdBy === viewer) {
    mine = isExpired(inv, now)
      ? `<p class="warn">${L("expired")}</p>`
      : `<p>${L("yourCode")}: <code class="code">${inv.code}</code></p>
         <p class="muted">${L("expiresIn")} ${Math.ceil((inv.expiresAt - now) / 60000)} min</p>`;
  }
  return `
    <section class="card">
      <h1>${L("pairTitle")}</h1>
      <p class="muted">${L("pairHelp")}</p>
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

function chatView(s: AppState): string {
  const msgs = s.messages.filter((m) => m.pairId === s.pair!.id);
  const items = msgs.length ? msgs.map((m) => messageView(m, s)).join("") : `<p class="muted center">${L("empty")}</p>`;
  return `
    <p class="disclaimer">${L("disclaimer")}</p>
    <ol id="messages" class="messages" aria-live="polite">${items}</ol>`;
}

function messageView(m: Message, s: AppState): string {
  const lang = s.settings.lang;
  const mine = m.senderId === viewer;
  const tone = m.tone;
  let cue = "";
  if (tone) {
    const notes = [L("estimate")];
    if (tone.simulated) notes.push(L("simulated"));
    if (tone.correctedBySender) notes.push(L("corrected"));
    cue = `<span class="cue tone-${tone.label}"><span aria-hidden="true">${TONE_ICON[tone.label]}</span>
      ${TONE_NAMES[lang][tone.label]} <small>(${notes.join(lang === "ar" ? "، " : ", ")})</small></span>`;
  }
  const correct = mine && isToneSharingActive(s.settings)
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

function settingsView(s: AppState): string {
  const st = s.settings;
  const partner = partnerOf(viewer);
  return `
    <section class="card">
      <h1>${L("settings")} (${viewer})</h1>
      <label class="switch"><input type="checkbox" id="share-tone" ${st.toneSharing[viewer] ? "checked" : ""}/> ${L("shareTone")}</label>
      <p class="muted">${L("shareToneHelp")}</p>
      <p>${L("partnerSharing")}: <strong>${st.toneSharing[partner] ? L("on") : L("off")}</strong></p>
      <label class="switch"><input type="checkbox" id="offline" ${!transport.isOnline(viewer) ? "checked" : ""}/> ${L("offline")}</label>
      <label>${L("language")}
        <select id="lang"><option value="en" ${st.lang === "en" ? "selected" : ""}>English</option><option value="ar" ${st.lang === "ar" ? "selected" : ""}>العربية</option></select>
      </label>
      <label>${L("reducedMotion")}
        <select id="motion">
          <option value="system" ${st.reducedMotion === "system" ? "selected" : ""}>${L("rm_system")}</option>
          <option value="on" ${st.reducedMotion === "on" ? "selected" : ""}>${L("on")}</option>
          <option value="off" ${st.reducedMotion === "off" ? "selected" : ""}>${L("off")}</option>
        </select>
      </label>
      ${s.pair ? `<button type="button" id="unpair" class="danger">${L("unpair")}</button>` : ""}
      <button type="button" id="reset" class="danger">${L("resetDemo")}</button>
      <button type="button" id="close-settings">${L("close")}</button>
    </section>`;
}

/** Temporary background from the latest received message's tone. Fades after 20 s. */
function updateBackground(s: AppState): void {
  const latest = [...s.messages].reverse().find((m) => m.senderId !== viewer);
  if (!latest || latest.id === lastBgMessageId) {
    if (!latest) document.body.dataset.bg = "";
    return;
  }
  lastBgMessageId = latest.id;
  document.body.dataset.bg = latest.tone && latest.tone.label !== "unknown" ? latest.tone.label : "";
  clearTimeout(bgTimer);
  bgTimer = window.setTimeout(() => (document.body.dataset.bg = ""), 20000);
}

// ---- events (delegated, so re-rendering keeps them working) ----
document.addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement & HTMLSelectElement;
  if (el.id === "viewer") {
    viewer = el.value as UserId;
    sessionStorage.setItem("tp.viewer", viewer);
    pairError = "";
    lastBgMessageId = undefined;
    // Drafts belong to one person and are never shown to the partner.
    $<HTMLInputElement>("#draft").value = "";
    render(transport.getState());
  } else if (el.id === "sim-tone") forcedTone = el.value as Tone | "auto";
  else if (el.id === "share-tone") transport.update((s) => (s.settings.toneSharing[viewer] = el.checked));
  else if (el.id === "offline") transport.setOnline(viewer, !el.checked);
  else if (el.id === "lang") transport.update((s) => (s.settings.lang = el.value as "en" | "ar"));
  else if (el.id === "motion") transport.update((s) => (s.settings.reducedMotion = el.value as "system" | "on" | "off"));
  else if (el.classList.contains("correct") && el.value) correctTone(transport, viewer, el.dataset.id!, el.value as Tone | "retract");
});

document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest("button");
  if (!el) return;
  if (el.id === "open-settings") settingsOpen = !settingsOpen;
  else if (el.id === "close-settings") settingsOpen = false;
  else if (el.id === "create-invite") {
    pairError = "";
    transport.update((s) => (s.invite = createInvite(viewer, Date.now())));
    return;
  } else if (el.id === "unpair") {
    unpair(transport);
    settingsOpen = false;
  } else if (el.id === "reset") {
    transport.reset();
    settingsOpen = false;
  } else if (el.classList.contains("react")) {
    toggleReaction(transport, viewer, el.dataset.id!, "♥");
    return;
  } else return;
  render(transport.getState());
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  if (form.id === "accept-form") {
    const code = $<HTMLInputElement>("#code").value;
    const s = transport.getState();
    const r = acceptInvite(s.invite, code, viewer, s.pair, Date.now());
    if (r.ok) {
      pairError = "";
      transport.update((st) => {
        st.pair = r.pair;
        st.invite = undefined;
      });
    } else {
      pairError = L(`err_${r.reason}` as StringKey);
      render(s);
    }
  } else if (form.id === "composer") {
    const draft = $<HTMLInputElement>("#draft");
    const text = draft.value;
    draft.value = "";
    draft.focus();
    void sendMessage(transport, engine, viewer, text).then(() =>
      window.setTimeout(() => markDelivered(transport), 400),
    );
  }
});

window.addEventListener("online", () => transport.setOnline(viewer, true));
window.addEventListener("offline", () => transport.setOnline(viewer, false));
transport.subscribe(render);
render(transport.getState());
// Keep the invite countdown fresh while on the pairing screen.
setInterval(() => !transport.getState().pair && !settingsOpen && render(transport.getState()), 30000);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
