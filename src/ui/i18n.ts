import type { Tone } from "../core/types";

const en = {
  appName: "TypePulse",
  demoBadge: "Demo mode: local only, not encrypted",
  serverBadge: "Test version: not encrypted, don't share private things",
  pairHelpServer: "Create an invite and send the code to your partner. They open this same link and enter it within 10 minutes.",
  connecting: "Offline. Messages will send when you reconnect.",
  you: "You",
  viewingAs: "Viewing as",
  partner: "Partner",
  settings: "Settings",
  close: "Close",
  pairTitle: "Pair with your partner",
  pairHelp: "One partner creates an invite. The other enters the code within 10 minutes. In demo mode, switch \"Viewing as\" to the other partner to enter it.",
  createInvite: "Create invite",
  yourCode: "Your invite code",
  expiresIn: "Expires in",
  expired: "This invite has expired. Create a new one.",
  enterCode: "Enter invite code",
  pairBtn: "Pair",
  err_not_found: "No invite with that code.",
  err_expired: "That invite has expired.",
  err_self: "You can't accept your own invite.",
  err_already_paired: "Already paired.",
  composerPlaceholder: "Message",
  send: "Send",
  simTone: "Simulated tone",
  auto: "Auto",
  estimate: "estimate",
  simulated: "simulated",
  corrected: "corrected by sender",
  correct: "Correct tone",
  retract: "Remove tone",
  q_queued: "Queued",
  q_sent: "Sent",
  q_delivered: "Delivered",
  q_read: "Read",
  offline: "Simulate offline",
  shareTone: "Share my message tone",
  shareToneHelp: "Tone is shown only when both partners turn this on. It is a guess, never proof of feelings.",
  partnerSharing: "Partner sharing",
  on: "On",
  off: "Off",
  language: "Language",
  reducedMotion: "Reduced motion",
  rm_system: "Follow system",
  unpair: "Unpair and delete chat",
  resetDemo: "Reset demo data",
  empty: "No messages yet. Say hello.",
  react: "React",
  disclaimer: "Tone cues are automatic estimates. In this demo they are simulated and do not measure anything.",
};

type Strings = typeof en;

const ar: Strings = {
  appName: "TypePulse",
  demoBadge: "وضع تجريبي: محلي فقط وغير مشفّر",
  serverBadge: "نسخة تجريبية: غير مشفّرة، لا تشارك أمورًا خاصة",
  pairHelpServer: "أنشئ دعوة وأرسل الرمز إلى شريكك. يفتح شريكك الرابط نفسه ويُدخل الرمز خلال 10 دقائق.",
  connecting: "غير متصل. ستُرسل الرسائل عند عودة الاتصال.",
  you: "أنت",
  viewingAs: "العرض بصفة",
  partner: "الشريك",
  settings: "الإعدادات",
  close: "إغلاق",
  pairTitle: "اقترن بشريكك",
  pairHelp: "ينشئ أحد الشريكين دعوة، ويُدخل الآخر الرمز خلال 10 دقائق. في الوضع التجريبي، بدّل \"العرض بصفة\" إلى الشريك الآخر لإدخاله.",
  createInvite: "إنشاء دعوة",
  yourCode: "رمز دعوتك",
  expiresIn: "تنتهي خلال",
  expired: "انتهت صلاحية هذه الدعوة. أنشئ دعوة جديدة.",
  enterCode: "أدخل رمز الدعوة",
  pairBtn: "اقتران",
  err_not_found: "لا توجد دعوة بهذا الرمز.",
  err_expired: "انتهت صلاحية الدعوة.",
  err_self: "لا يمكنك قبول دعوتك.",
  err_already_paired: "تم الاقتران مسبقًا.",
  composerPlaceholder: "رسالة",
  send: "إرسال",
  simTone: "نبرة محاكاة",
  auto: "تلقائي",
  estimate: "تقدير",
  simulated: "محاكاة",
  corrected: "صحّحها المرسل",
  correct: "تصحيح النبرة",
  retract: "إزالة النبرة",
  q_queued: "في الانتظار",
  q_sent: "أُرسلت",
  q_delivered: "وصلت",
  q_read: "قُرئت",
  offline: "محاكاة عدم الاتصال",
  shareTone: "مشاركة نبرة رسائلي",
  shareToneHelp: "تظهر النبرة فقط عندما يفعّلها الشريكان. إنها تخمين وليست دليلًا على المشاعر.",
  partnerSharing: "مشاركة الشريك",
  on: "مفعّل",
  off: "متوقف",
  language: "اللغة",
  reducedMotion: "تقليل الحركة",
  rm_system: "حسب النظام",
  unpair: "إلغاء الاقتران وحذف المحادثة",
  resetDemo: "إعادة ضبط البيانات التجريبية",
  empty: "لا رسائل بعد. قل مرحبًا.",
  react: "تفاعل",
  disclaimer: "إشارات النبرة تقديرات تلقائية. في هذا العرض هي محاكاة ولا تقيس شيئًا.",
};

export const STRINGS = { en, ar };
export type Lang = keyof typeof STRINGS;
export type StringKey = keyof Strings;

export const TONE_NAMES: Record<Lang, Record<Tone, string>> = {
  en: {
    neutral: "Neutral", anger: "Upset", sadness: "Sad", happiness: "Happy",
    affection: "Affectionate", excitement: "Excited", unknown: "Unclear",
  },
  ar: {
    neutral: "محايد", anger: "منزعج", sadness: "حزين", happiness: "سعيد",
    affection: "حنون", excitement: "متحمس", unknown: "غير واضح",
  },
};

/** Icon per tone so colour is never the only signal. */
export const TONE_ICON: Record<Tone, string> = {
  neutral: "○", anger: "▲", sadness: "◆", happiness: "☀", affection: "♥", excitement: "✦", unknown: "?",
};

export function t(lang: Lang, key: StringKey): string {
  return STRINGS[lang][key];
}
