import { signal } from "@preact/signals";
import { describe, expect, it } from "vitest";
import { BUILDINGS, GOODS, PERSONALITIES, TECHNOLOGIES, UNITS } from "../generated/data";
import { Localization, type Language, type Message } from ".";
import { ar } from "./ar";
import { en } from "./en";
import { names as arNames } from "./names.ar";
import { names as enNames } from "./names.en";

const forms = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const holes = (message: string): string[] => [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();

describe("translations", () => {
  const keys = Object.keys(en) as (keyof typeof en)[];
  it("has every message in Arabic, and nothing extra", () => expect(Object.keys(ar).sort()).toEqual([...keys].sort()));
  it("keeps the same values in both languages", () => {
    const wrong = keys.filter((key) => {
      const wanted = new Set(forms(en[key]).flatMap(holes));
      // Arabic singular and dual name the count with the word itself.
      return forms(ar[key]).some((form) => holes(form).some((hole) => !wanted.has(hole))) || [...wanted].some((hole) => hole !== "count" && forms(ar[key]).some((form) => !holes(form).includes(hole)));
    });
    expect(wrong).toEqual([]);
  });
  it("spells out the Arabic plural forms", () => {
    const wrong = keys.filter((key) => { const message: Message = ar[key]; return typeof message !== "string" && !(message.one && message.two && message.few && message.many); });
    expect(wrong).toEqual([]);
  });
  it("leaves no message empty or in the wrong script", () => {
    expect(keys.filter((key) => forms(en[key]).some((form) => !form.trim() || /[\u0600-\u06ff]/.test(form)))).toEqual([]);
    expect(keys.filter((key) => forms(ar[key]).some((form) => !form.trim()))).toEqual([]);
  });
  it.each([["en", enNames], ["ar", arNames]] as const)("names everything in the balance data (%s)", (_, names) => {
    const check = (defs: readonly { key: string }[], table: object): string[] => defs.map(({ key }) => key).filter((key) => !(key in table));
    expect([...check(BUILDINGS, names.building), ...check(UNITS, names.unit), ...check(GOODS, names.good), ...check(TECHNOLOGIES, names.technology), ...PERSONALITIES.filter((key) => !(key in names.lord))]).toEqual([]);
  });
});

describe("Localization", () => {
  const language = signal<Language>("en");
  const text = new Localization(language);
  it("formats numbers, plurals and direction by language", () => {
    expect(text.number(1310)).toBe("1,310");
    expect(text.direction.value).toBe("ltr");
    const english = [1, 2].map((count) => text.t("seconds", { count }));
    expect(english[0]).not.toBe(english[1]!.replace("2", "1"));
    language.value = "ar";
    expect(text.direction.value).toBe("rtl");
    expect(new Set([1, 2, 3, 11, 100].map((count) => text.t("seconds", { count }).replace(/\d+/, ""))).size).toBeGreaterThanOrEqual(3);
  });
  it("keeps the sign before the digits inside Arabic text", () => expect(text.signed(-4)).toBe("\u2066-4\u2069"));
  it("writes durations", () => expect([75, 3725].map((seconds) => text.duration(seconds).replace(/[\u2066\u2069]/g, ""))).toEqual(["1:15", "1:02:05"]));
});
