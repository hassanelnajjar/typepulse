import { describe, expect, it } from "vitest";
import { STRINGS, TONE_ICON, TONE_NAMES } from "../src/ui/i18n";
import { TONES } from "../src/core/types";

describe("i18n", () => {
  it("Arabic and English have the same keys with no empty strings", () => {
    expect(Object.keys(STRINGS.ar).sort()).toEqual(Object.keys(STRINGS.en).sort());
    for (const v of [...Object.values(STRINGS.ar), ...Object.values(STRINGS.en)]) expect(v.trim()).not.toBe("");
  });
  it("every tone has a name in both languages and a non-colour icon", () => {
    for (const tone of TONES) {
      expect(TONE_NAMES.en[tone]).toBeTruthy();
      expect(TONE_NAMES.ar[tone]).toBeTruthy();
      expect(TONE_ICON[tone]).toBeTruthy();
    }
  });
});
