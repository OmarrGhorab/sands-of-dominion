import type { Room, RoomPlayer, RoomSeat } from "./contract";

/** The people in a castle, the one it belongs to first. */
export const rulersOf = ({ player, shared }: RoomSeat): RoomPlayer[] => [player, shared?.partner].filter((one) => one !== undefined);

/** Why a room can't start yet, or undefined when it can. */
export function waitsFor(room: Pick<Room, "seatList">): "players" | "partner" | "ready" | undefined {
  const taken = room.seatList.filter((seat) => seat.player || seat.computer);
  if (taken.length < 2) return "players";
  if (taken.some(({ shared }) => shared && !shared.partner)) return "partner";
  return taken.flatMap(rulersOf).every(({ ready }) => ready) ? undefined : "ready";
}
