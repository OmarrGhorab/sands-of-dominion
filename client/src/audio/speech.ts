import { signal } from "@preact/signals";
import { PERSONALITIES, UNITS, type PersonalityKey } from "../generated/data";
import { SPEECH, type SpeechId } from "../localization/speech";

/** An order as a soldier hears it. */
export type Manner = "select" | "move" | "attack";
/** Anything with a file in `public/voices`: a line of SPEECH, a hint, or the briefing of a mission. */
export type Spoken = SpeechId | `hint.${string}` | `briefing.${string}`;
/** What may interrupt what: a soldier's answer gives way to a ruler, the news and a story, which wait for each other. */
export type Kind = "answer" | "news" | "story";

type Soldier = "guard" | "recruit" | "archer" | "rider" | "engineer" | "villager" | "shadow" | "captain";
const OWN_VOICE: Partial<Record<string, Soldier>> = {
  militia: "recruit", spearman: "recruit", engineer: "engineer", infiltrator: "shadow", scout: "shadow",
  commander: "captain", mounted_commander: "captain", standard_bearer: "captain", royal_guard: "captain", medic: "villager",
  // The player gives the orders, so it is the escort that answers.
  ruler: "guard",
};
const CLASS_VOICE: Record<(typeof UNITS)[number]["class"], Soldier> = { civilian: "villager", infantry: "guard", ranged: "archer", cavalry: "rider", support: "engineer", siege: "engineer" };
export const voiceOf = (unit: number): Soldier => { const { key, class: group } = UNITS[unit]!; return OWN_VOICE[key] ?? CLASS_VOICE[group]; };

/** Who answers for a group: a captain if there is one, else the most common voice. */
export function spokesman(units: readonly number[]): Soldier | undefined {
  const count = new Map<Soldier, number>();
  for (const unit of units) { const voice = voiceOf(unit); count.set(voice, (count.get(voice) ?? 0) + (voice === "captain" ? units.length : 1)); }
  return [...count].reduce<[Soldier, number] | undefined>((most, one) => (most && most[1] >= one[1] ? most : one), undefined)?.[0];
}
const LINES = Object.keys(SPEECH) as SpeechId[];
/** What a voice can say to an order. Villagers don't fight and go there instead. */
export function answers(voice: string, manner: Manner): readonly SpeechId[] {
  const found = LINES.filter((id) => id.startsWith(`${voice}.${manner}.`));
  return found.length || manner === "select" ? found : answers(voice, "move");
}
/** The ruler whose line this is, if it is one. */
export const rulerOf = (id: Spoken): PersonalityKey | undefined => PERSONALITIES.find((key) => id.startsWith(`${key}.`));

interface Line { id: Spoken; kind: Kind; /** When it was asked for, in milliseconds. */ at: number }
/** Nobody wants to hear old news. */
const STALE_MS = 9000;
/** The same news again is only worth hearing after a while. */
const REPEAT_MS = 40_000;
/** Soldiers don't answer every click of a hurried player. */
const ANSWER_MS = 1400;
/** How long a caption stays when its line can't be heard. */
const readingMs = (id: Spoken): number => 1600 + 330 * (id in SPEECH ? SPEECH[id as SpeechId].en.split(" ").length : 0);

/** How a line is made to sound. `play` returns its length in milliseconds, or undefined when there is no sound. */
export interface Mouth { play: (id: Spoken, kind: Kind) => Promise<number | undefined>; hush: () => void; now: () => number; random: () => number }

/** Decides who speaks. One voice at a time: this is what keeps a battle with ten alarms from becoming a babble. */
export class Speaker {
  /** The line being said now. */
  readonly saying = signal<Spoken | undefined>(undefined);
  #current: Line | undefined;
  #queue: Line[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #heard = new Map<Spoken, number>();
  #answered: { manner: Manner; at: number } | undefined;

  constructor(private readonly mouth: Mouth) {}

  /** A soldier answers an order, unless somebody else is speaking. */
  answer(units: readonly number[], manner: Manner): void {
    const now = this.mouth.now();
    const voice = spokesman(units);
    if (!voice || (this.#current && this.#current.kind !== "answer")) return;
    // An order is answered even if the same soldier has just reported for it, but not every one of many.
    if (this.#answered && now - this.#answered.at < ANSWER_MS && (this.#answered.manner !== "select" || manner === "select")) return;
    const lines = answers(voice, manner);
    const fresh = lines.filter((id) => now - (this.#heard.get(id) ?? -Infinity) > REPEAT_MS / 4);
    const choice = fresh.length ? fresh : lines;
    this.#answered = { manner, at: now };
    this.#say({ id: choice[Math.floor(this.mouth.random() * choice.length)]!, kind: "answer", at: now });
  }
  /** News and rulers wait until the one before has finished. */
  announce(id: SpeechId): void {
    const now = this.mouth.now();
    if (now - (this.#heard.get(id) ?? -Infinity) < REPEAT_MS || this.#queue.some((line) => line.id === id)) return;
    const line: Line = { id, kind: "news", at: now };
    if (this.#current && this.#current.kind !== "answer") this.#queue.push(line);
    else this.#say(line);
  }
  /** Tells a hint or a briefing at once. A new story ends the one before. */
  tell(id: Spoken): void { this.#say({ id, kind: "story", at: this.mouth.now() }); }
  /** Ends the story being told. Everybody else may finish. */
  endStory(): void { if (this.#current?.kind === "story") this.#next(); }
  silence(): void { this.#queue = []; this.#stop(); }

  #say(line: Line): void {
    this.#stop();
    this.#current = line;
    this.#heard.set(line.id, this.mouth.now());
    void this.mouth.play(line.id, line.kind).then((length) => {
      if (this.#current !== line) return;
      this.saying.value = line.id;
      this.#timer = setTimeout(() => this.#next(), length ?? (line.kind === "news" ? readingMs(line.id) : 0));
    });
  }
  #next(): void {
    this.#stop();
    const now = this.mouth.now();
    this.#queue = this.#queue.filter((line) => now - line.at < STALE_MS);
    const line = this.#queue.shift();
    if (line) this.#say(line);
  }
  #stop(): void {
    clearTimeout(this.#timer);
    if (this.#current) this.mouth.hush();
    this.#current = undefined;
    this.saying.value = undefined;
  }
}
