import type { JSX } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import borders from "../../../conquest/borders.json";
import type { WarView } from "../../../conquest/war";
import { REGIONS } from "../../../generated/conquest";
import { Emblem, Icon, usePlayerColor } from "../../components";
import { useText } from "../../context";
import { men, useRealms } from "./names";

const [WIDTH, HEIGHT] = borders.size as [number, number];
const SHAPES = REGIONS.map(({ key }) => borders.regions[key]);
const PLACES = SHAPES.map(({ at }) => ({ x: at[0]!, y: at[1]! }));
const LAND = { left: Math.min(...PLACES.map(({ x }) => x)), right: Math.max(...PLACES.map(({ x }) => x)), top: Math.min(...PLACES.map(({ y }) => y)), bottom: Math.max(...PLACES.map(({ y }) => y)) };
/** Pixels around the castles for their shields and names, by text size. */
const MARGIN = { side: 4, above: 2.9, below: 5 };
/** Below this the castles would cover each other, so a small screen shows a part that the player moves. */
const SMALLEST = 0.45;
const ROADS = REGIONS.flatMap(({ key, near }, from) => near.map((to) => REGIONS.findIndex((def) => def.key === to)).filter((to) => to > from).map((to) => ({ id: key + to, from, to })));
const DRAG_PX = 6;

interface WarMapProps { view: WarView | undefined; selected: number | undefined; /** Where an army can go. */ targets: readonly number[]; onPick: (region: number) => void }

/** Arabia with its castles. Geography has no reading direction, so nothing here is mirrored. */
export function WarMap({ view, selected, targets, onPick }: WarMapProps): JSX.Element {
  const text = useText();
  const color = usePlayerColor();
  const { nameOf, personalityOf } = useRealms(view);
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 1, height: 1, text: 16 });
  const [wish, setWish] = useState({ x: (LAND.left + LAND.right) / 2, y: (LAND.top + LAND.bottom) / 2 });
  const drag = useRef<{ id: number; x: number; y: number; from: { x: number; y: number }; moved: boolean } | undefined>(undefined);
  useLayoutEffect(() => {
    const node = host.current!;
    const measure = (): void => setRoom({ width: node.clientWidth, height: node.clientHeight, text: parseFloat(getComputedStyle(node).fontSize) });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);

  const side = MARGIN.side * room.text, above = MARGIN.above * room.text, below = MARGIN.below * room.text;
  const scale = Math.max(SMALLEST, Math.min((room.width - side * 2) / (LAND.right - LAND.left), (room.height - above - below) / (LAND.bottom - LAND.top)));
  /** Keeps the middle of the screen where land is, and in the middle of it all once there is room for everything. */
  const within = (value: number, low: number, high: number, size: number): number => {
    const half = size / scale / 2;
    return high - low <= half * 2 ? (low + high) / 2 : Math.max(low + half, Math.min(high - half, value));
  };
  const keep = (to: { x: number; y: number }): { x: number; y: number } => ({ x: within(to.x, LAND.left - side / scale, LAND.right + side / scale, room.width), y: within(to.y, LAND.top - above / scale, LAND.bottom + below / scale, room.height) });
  const at = keep(wish);
  // What is chosen must be in sight, also when it was chosen from a list.
  useEffect(() => {
    const place = selected === undefined ? undefined : PLACES[selected];
    if (!place) return;
    const off = (distance: number, size: number): boolean => Math.abs(distance) * scale > size / 2 - 60;
    if (off(place.x - at.x, room.width) || off(place.y - at.y, room.height)) setWish(place);
  }, [selected, room.width > 1]);

  const land = useMemo(() => view && (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      {SHAPES.map(({ path }, id) => <path key={id} class={`sod-region${id === selected ? " is-selected" : ""}${targets.includes(id) ? " is-target" : ""}`} d={path} style={{ "--seat": color(view.regions[id]!.owner) }} onClick={() => pick(id)} />)}
      {ROADS.map(({ id, from, to }) => <line key={id} class={`sod-road${(from === selected && targets.includes(to)) || (to === selected && targets.includes(from)) ? " is-target" : ""}`} x1={PLACES[from]!.x} y1={PLACES[from]!.y} x2={PLACES[to]!.x} y2={PLACES[to]!.y} />)}
      {view.march && <line class="sod-road is-march" x1={PLACES[view.march.from]!.x} y1={PLACES[view.march.from]!.y} x2={PLACES[view.march.to]!.x} y2={PLACES[view.march.to]!.y} />}
    </svg>
  ), [view, selected, targets, color]);
  function pick(id: number): void { if (!drag.current?.moved) onPick(id); }

  return (
    <div ref={host} class="sod-war-map" dir="ltr" role="group" aria-label={text.t("conquest.map")}
      onPointerDown={(event) => { drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from: at, moved: false }; }}
      onPointerMove={(event) => {
        const held = drag.current;
        if (!held || held.id !== event.pointerId || event.buttons === 0) return;
        if (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < DRAG_PX) return;
        held.moved = true;
        setWish(keep({ x: held.from.x - (event.clientX - held.x) / scale, y: held.from.y - (event.clientY - held.y) / scale }));
      }}>
      <div class="sod-war-land" style={{ width: `${WIDTH * scale}px`, height: `${HEIGHT * scale}px`, left: `${room.width / 2 - at.x * scale}px`, top: `${room.height / 2 - at.y * scale}px` }}>
        <img src="/conquest/arabia.webp" width={WIDTH} height={HEIGHT} alt="" draggable={false} />
        {land}
        {view?.regions.map((region, id) => {
          const count = men(region.ready) + men(region.tired);
          const { capital } = REGIONS[id]!;
          return (
            <button key={id} type="button" class={`sod-war-place${id === selected ? " is-selected" : ""}${targets.includes(id) ? " is-target" : ""}${view.march?.to === id ? " is-alarm" : ""}`} aria-pressed={id === selected}
              style={{ left: `${PLACES[id]!.x * scale}px`, top: `${PLACES[id]!.y * scale}px`, "--seat": color(region.owner) }} onClick={() => pick(id)} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setWish(PLACES[id]!); }}>
              <span class="sod-war-place-shield"><Emblem seat={region.owner} personality={personalityOf(region.owner)} />{capital && <Icon name="crown" />}</span>
              <span class="sod-war-place-men sod-number" aria-hidden="true">{text.number(count)}</span>
              {region.standing < 100 && <span class="sod-war-place-scar"><i style={{ inlineSize: `${region.standing}%` }} /></span>}
              <span class="sod-war-place-name" dir="auto">{text.region(id)}</span>
              <span class="sod-hidden">{text.t("conquest.region", { owner: nameOf(region.owner), men: count, standing: text.percent(region.standing) })}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
