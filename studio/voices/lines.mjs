// Prints everything that is spoken in the game as JSON: who says it, how, and the English text.
import { MISSIONS } from "../../client/src/campaign/missions.ts";
import { en } from "../../client/src/localization/en.ts";
import { SPEECH } from "../../client/src/localization/speech.ts";

const lines = Object.entries(SPEECH).map(([id, { en: text }]) => ({ id, who: id.split(".")[0], manner: id.split(".")[1].replace(/^greet.+/, "greet"), text }));
for (const [id, text] of Object.entries(en)) {
  const step = /^hint\.(camera|wood|house|food|granary|water|stone|barracks|recruit|select|wall|ready)$/.test(id);
  if (step) lines.push({ id, who: "narrator", manner: "tell", text });
}
for (const { id, speaker, briefing } of MISSIONS) lines.push({ id: `briefing.${id}`, who: speaker, manner: "tell", text: briefing.en.replaceAll("\n", " ") });
console.log(JSON.stringify(lines, null, 1));
