import type { JSX } from "preact";
import { PERSONALITIES } from "../../generated/data";
import { Command, Controller, Diplomacy } from "../../generated/interface";
import type { MatchModel, PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import { Button, Panel, Portrait } from "../components";
import { Reserved } from "./Offices";
import { useHud } from "./context";

const isPlea = ({ alive, offer, pleaSeconds }: PlayerInfo): boolean => alive && offer === Diplomacy.begMercy && pleaSeconds > 0;
/** With only two sides left and nothing else to win by, whoever is spared gives up. */
const lastTwo = (model: MatchModel, goals: boolean): boolean => !goals && new Set(model.players().filter(({ alive }) => alive).map(({ team }) => team)).size <= 2;

/** What a plea brings, and the two ways to answer it. */
export function PleaAnswer({ player }: { player: PlayerInfo }): JSX.Element {
  const { model, orders, objectives, localization: text } = useHud();
  const say = (action: Diplomacy) => (): void => void orders.send(commands.diplomacy(player.id, action));
  return (
    <>
      <p>{text.t(lastTwo(model, objectives !== undefined) ? "plea.end" : "plea.terms", { gold: player.ransom })}</p>
      <div class="sod-plea-answers"><Button variant="primary" onClick={say(Diplomacy.accept)}>{text.t("plea.spare")}</Button><Button variant="danger" hint={text.t("plea.refuse.info")} onClick={say(Diplomacy.reject)}>{text.t("plea.refuse")}</Button><small class="sod-number">{text.t("plea.left", { time: text.duration(player.pleaSeconds) })}</small></div>
    </>
  );
}

/** A beaten ruler at the player's feet. One at a time, and first whoever has the least time left. */
export function Plea(): JSX.Element | null {
  const { model, localization: text, nameOf } = useHud();
  void model.frame.value;
  const [player] = model.spectating || model.winner !== undefined ? [] : model.players().filter(isPlea).sort((a, b) => a.pleaSeconds - b.pleaSeconds);
  if (!player) return null;
  const title = text.t("plea.title", { name: nameOf(player) });
  return (
    <Panel class="sod-plea" label={title}>
      <Portrait ruler={player.controller === Controller.computer ? PERSONALITIES[player.personality]! : "player"} />
      <div><strong role="status">{title}</strong><Reserved command={Command.diplomacy}><PleaAnswer player={player} /></Reserved></div>
    </Panel>
  );
}
