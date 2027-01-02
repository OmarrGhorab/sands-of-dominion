import type { ReadonlySignal, Signal } from "@preact/signals";
import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { GameLink, WorldRenderer } from "../../game/contract";
import type { SharedCastle } from "../../game/offices";
import { BUILDINGS, type BuildingDef } from "../../generated/data";
import type { Studio } from "../../highlights/studio";
import type { InputController } from "../../input/controller";
import type { BuildingInfo, MatchModel, PlayerInfo } from "../../input/model";
import type { Orders } from "../../input/orders";
import type { PlacementController } from "../../input/placement";
import type { SaveDetails } from "../../saves/envelope";
import type { SaveStore } from "../../saves/store";
import type { OnlineApi } from "../../network/contract";
import type { Call, Person, Spot } from "../../network/online/messages";
import type { Services } from "../context";
import type { BuildCategory } from "./BuildMenu";
import type { Happenings } from "./happenings";
import type { Notices } from "./notices";

export interface Objective { id: string; text: string; done: boolean; failed?: boolean; /** Optional goals do not decide the match. */ optional?: boolean }

/** Saving and loading, when the host runs the world itself. */
export interface MatchSaves {
  store: SaveStore;
  /** The engine's save bytes for this moment. */
  capture(): Promise<Uint8Array>;
  /** Leaves this match and continues the save. */
  load(id: string): void;
  details: Pick<SaveDetails, "map" | "seed" | "gameVersion" | "mission" | "conquest">;
}
/** Control over time, when the host runs the world itself. */
export interface MatchClock {
  readonly speed: ReadonlySignal<number>; readonly paused: ReadonlySignal<boolean>;
  /** Milliseconds for one tick of the rules, and the memory they hold. */
  readonly load?: ReadonlySignal<{ tickMs: number; bytes: number }>;
  setSpeed(speed: number): void; setPaused(paused: boolean): void;
}
/** A battle of the conquest. */
export interface BattleOptions {
  region: number; attack: boolean;
  /** The map already knows how it ended, so this one changes nothing. */
  past: boolean;
  /** Ends the siege as it stands. Leave out for whoever is besieged. */
  withdraw?: () => void;
}
export const SPEEDS = [1, 2, 4] as const;

export interface HudOptions extends Services {
  link: GameLink;
  renderer: WorldRenderer;
  /** Leave out in multiplayer. */
  saves?: MatchSaves;
  /** Leave out in multiplayer, where the server owns time. */
  clock?: MatchClock;
  /** Mission goals. Without them the goal is to outlast every enemy. */
  objectives?: ReadonlySignal<readonly Objective[]>;
  battle?: BattleOptions;
  /** Walks a new player through the first minutes. */
  tutorial?: boolean;
  /** Human players by seat. */
  humans?: (player: number) => Pick<Person, "name" | "look"> | undefined;
  /** Somebody rules this castle together with the player. */
  castle?: SharedCastle | undefined;
  /** In-match chat and the reconnect banner. */
  online?: OnlineApi;
  /** A recorded match: its length, and the way to any moment of it. */
  replay?: { ticks: number; seek(tick: number): void };
  /** Shows the match that just ended again. */
  onReplay?: () => void;
  onQuit: () => void;
  onRestart?: () => void;
  /** Makes the video of the best moment. Leave out where there is no match to look back on. */
  studio?: Studio;
  /** Leaves and looks for the next match of the same kind. */
  onAgain?: () => void;
}

/** A section of the bag. */
export type PanelName = "build" | "economy" | "people" | "trade" | "military" | "diplomacy" | "spies" | "research" | "objectives";

export interface Hud extends HudOptions {
  model: MatchModel;
  orders: Orders;
  input: InputController;
  placement: PlacementController;
  notices: Notices;
  happenings: Happenings;
  /** The open section of the bag, or undefined while it is closed. */
  panel: Signal<PanelName | undefined>;
  menu: Signal<"closed" | "pause" | "save" | "load" | "settings">;
  showPerformance: Signal<boolean>;
  buildCategory: Signal<BuildCategory>;
  /** The hint of the tutorial that is shown, and where the camera stood at the first. They outlast an open bag. */
  hintStep: Signal<number>;
  home?: { x: number; y: number };
  saveGame(name: string, id?: string): Promise<void>;
  /** Tells the other ruler of a shared castle something. */
  call(call: Call, spot?: Spot): void;
  /** Opens the bag where it was closed last, or closes it. */
  toggleBag(): void;
  nameOf(player: PlayerInfo): string;
  /** What a lord is known for, or the title a player has earned. */
  titleOf(player: PlayerInfo): string | undefined;
}

export const HudContext = createContext<Hud | undefined>(undefined);
export function useHud(): Hud {
  const hud = useContext(HudContext);
  if (!hud) throw new Error("HUD components must render inside createHud()");
  return hud;
}
/** Re-renders the component five times a second with the current player. */
export function useMe(): PlayerInfo | undefined {
  const { model } = useHud();
  void model.frame.value;
  return model.me();
}
export const definitionOf = (building: BuildingInfo): BuildingDef => BUILDINGS[building.kind]!;
export const FOODS = ["bread", "meat", "fruit", "fish", "cheese"] as const;
