import { JAIL_POSITION } from "../../../../shared/games/mega-board/board";
import type { GamePlayer } from "../../../../shared/games/mega-board/game-state";

export type OccupancyZone = "space" | "jail" | "visiting" | "release-pending";
export type OccupancyPlayer = Pick<GamePlayer, "id" | "position" | "inJail" | "jailTurns" | "isBankrupt">;

export function buildBoardOccupancy<T extends OccupancyPlayer>(
  players: readonly T[],
  visualPositions: Readonly<Record<string, number>>,
  travellingId: string | null,
  pendingJailMoveId: string | null,
  boardSize: number,
) {
  const groups = new Map<string, { key: string; position: number; zone: OccupancyZone; players: T[] }>();
  const moving: { player: T; position: number }[] = [];
  for (const player of players) {
    if (player.isBankrupt) continue;
    const position = visualPositions[player.id] ?? player.position;
    // Animation is deliberately separate from stationary occupancy. A player
    // passing Jail must not count as a prisoner or visitor before arrival.
    if (player.id === travellingId || position !== player.position) {
      moving.push({ player, position });
      continue;
    }
    const zone: OccupancyZone = position !== JAIL_POSITION ? "space"
      : player.inJail ? "jail"
      : pendingJailMoveId === player.id ? "release-pending" : "visiting";
    const key = position + ":" + zone;
    let group = groups.get(key);
    if (!group) {
      group = { key, position, zone, players: [] };
      groups.set(key, group);
    }
    group.players.push(player);
  }
  const capacity = boardSize > 0 && boardSize <= 640 ? 1 : 2;
  return {
    moving,
    groups: [...groups.values()].map(group => ({
      ...group,
      collapsed: group.players.length > capacity ||
        (group.zone === "jail" && boardSize > 0 && boardSize <= 640),
    })),
  };
}

export function remainingJailAttempts(player: OccupancyPlayer): number | null {
  return player.inJail ? Math.max(0, Math.min(3, 3 - player.jailTurns)) : null;
}
