import type { Localization } from "../localization";
import { SPOKEN, type SpeechId } from "../localization/speech";
import type { Moment } from "./moments";
import type { Words } from "./titles";

/** What a clip says about a moment. `foe` is the name of whoever stood on the other side. */
export function wordsFor(moment: Moment, foe: string | undefined, text: Localization): Words {
  const { kind, day, kills, losses, mine, theirs } = moment;
  const killed = { value: kills, label: text.t("clip.kills", { count: kills }) };
  const days = { value: day, label: text.t("clip.days", { count: day }) };
  return {
    over: foe ? text.t("clip.over.foe", { day, foe }) : text.t("clip.over", { day }),
    headline: text.t(`clip.${kind}`),
    numbers: kind === "odds" ? [{ value: mine, label: text.t("clip.mine") }, { value: theirs, label: text.t("clip.theirs") }]
      : kind === "town" || (kind === "fall" && !kills) ? [days]
        : kind === "fall" ? [days, killed]
          : kills ? [killed, { value: losses, label: text.t("clip.losses", { count: losses }) }] : [],
    game: text.t("title"), call: text.t("main.tagline"), rtl: text.direction.value === "rtl", number: text.number,
  };
}

/** What the narrator says at the end, where there is a recording in the language of the game. `won` is whether the match was. */
export function lineFor({ kind }: Moment, won: boolean, text: Localization): string | undefined {
  const id: SpeechId | undefined = kind === "fall" ? "narrator.defeat" : kind === "conquest" && won ? "narrator.victory" : undefined;
  return id && text.language.value === SPOKEN ? `/voices/${id}.mp3` : undefined;
}
