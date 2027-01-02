import { computed, type ReadonlySignal } from "@preact/signals";
import { REGIONS } from "../generated/conquest";
import { BUILDINGS, GOODS, PERSONALITIES, TECHNOLOGIES, UNITS } from "../generated/data";
import { ar } from "./ar";
import { en } from "./en";
import { names as arNames } from "./names.ar";
import { names as enNames } from "./names.en";

export type Language = "en" | "ar";
export type PluralMessage = { readonly other: string } & { readonly [rule in Intl.LDMLPluralRule]?: string };
export type Message = string | PluralMessage;
export type MessageKey = keyof typeof en;
export type Params = Readonly<Record<string, string | number>>;

const MESSAGES: Record<Language, Record<MessageKey, Message>> = { en, ar };
const NAMES = { en: enNames, ar: arNames };
// Latin digits in both languages, as in the approved Arabic design and most Arabic games.
const LOCALE: Record<Language, string> = { en: "en-US", ar: "ar-u-nu-latn" };

/** Text, numbers and direction for the current language. Reading it inside a component re-renders on a language change. */
export class Localization {
  readonly direction: ReadonlySignal<"ltr" | "rtl">;
  readonly #formats: ReadonlySignal<{ number: Intl.NumberFormat; signed: Intl.NumberFormat; plural: Intl.PluralRules; date: Intl.DateTimeFormat; day: Intl.DateTimeFormat }>;

  constructor(readonly language: ReadonlySignal<Language>) {
    this.direction = computed(() => (language.value === "ar" ? "rtl" : "ltr"));
    this.#formats = computed(() => {
      const locale = LOCALE[language.value];
      return {
        number: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
        signed: new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: 1 }),
        plural: new Intl.PluralRules(locale),
        date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }),
        day: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }),
      };
    });
  }

  /** `{name}` is replaced from `params`; numbers are formatted. A plural message is chosen by `params.count`. */
  t = (key: MessageKey, params?: Params): string => {
    const message = MESSAGES[this.language.value][key];
    const text = typeof message === "string" ? message : message[this.#formats.value.plural.select(Number(params?.count ?? 0))] ?? message.other;
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = params[name];
      return typeof value === "number" ? this.number(value) : value ?? `{${name}}`;
    });
  };

  number = (value: number): string => this.#formats.value.number.format(value);
  /** With an explicit sign. Isolated, so the sign stays in front of the digits inside Arabic text. */
  signed = (value: number): string => `\u2066${this.#formats.value.signed.format(value).replace(/[\u200e\u200f\u061c]/g, "")}\u2069`;
  percent = (value: number): string => `\u2066${this.number(value)}%\u2069`;
  date = (time: number): string => this.#formats.value.date.format(time);
  day = (time: number): string => this.#formats.value.day.format(time);
  /** Minutes and seconds, or hours when long. */
  duration = (seconds: number): string => {
    const two = (value: number): string => String(Math.floor(value)).padStart(2, "0");
    return `\u2066${seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${two((seconds / 60) % 60)}` : Math.floor(seconds / 60)}:${two(seconds % 60)}\u2069`;
  };

  building = (kind: number): string => NAMES[this.language.value].building[BUILDINGS[kind]!.key][0];
  buildingInfo = (kind: number): string => NAMES[this.language.value].building[BUILDINGS[kind]!.key][1];
  unit = (kind: number): string => NAMES[this.language.value].unit[UNITS[kind]!.key][0];
  unitInfo = (kind: number): string => NAMES[this.language.value].unit[UNITS[kind]!.key][1];
  good = (good: number): string => NAMES[this.language.value].good[GOODS[good]!.key];
  technology = (id: number): string => NAMES[this.language.value].technology[TECHNOLOGIES[id]!.key][0];
  technologyInfo = (id: number): string => NAMES[this.language.value].technology[TECHNOLOGIES[id]!.key][1];
  region = (id: number): string => NAMES[this.language.value].region[REGIONS[id]!.key];
  lord = (personality: number): string => NAMES[this.language.value].lord[PERSONALITIES[personality]!][0];
  lordTitle = (personality: number): string => NAMES[this.language.value].lord[PERSONALITIES[personality]!][1];
  lordInfo = (personality: number): string => NAMES[this.language.value].lord[PERSONALITIES[personality]!][2];
}
