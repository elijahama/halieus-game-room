import { BOARD_SPACE_COUNT } from "./board.js";
import type { BuildingLevel, DiceRoll, PlayerColour, PlayerId, TurnPhase } from "./game-state.js";

/** Privacy-safe *presentation* frames; never use them to restore gameplay. */
export interface MegaReplayFrame {
  sequence: number;
  at: number;
  turn: number;
  phase: TurnPhase;
  activePlayerId: PlayerId | null;
  label: string;
  lastActivityId: string | null;
  players: Array<{
    id: PlayerId;
    name: string;
    tokenId: string;
    colour: PlayerColour;
    position: number;
    cash: number;
    bankrupt: boolean;
    inJail?: boolean;
    owned: number[];
  }>;
  propertyOwners: Record<number, PlayerId | null>;
  developments: Record<number, BuildingLevel>;
  mortgages: Record<number, boolean>;
  depots?: Record<number, boolean>;
  pot: number;
  dice: DiceRoll | null;
  winnerId: PlayerId | null;
}

// Use the same allowlist for the private checkpoint buffer, history and export.
// A typed Record or DiceRoll can still carry unrelated runtime properties.
export function copyMegaReplayFrame(frame: MegaReplayFrame,
  seat: (id: string | null) => string | null,
  activity: (id: string | null) => string | null): MegaReplayFrame {
  const { dice } = frame;
  const validSpace = (space: number) => Number.isInteger(space) && space >= 0 && space < BOARD_SPACE_COUNT;
  const spaces = <T>(record: Record<number, T>, valid: (value: T) => boolean): Record<number, T> =>
    Object.fromEntries(Object.entries(record).filter(([key, value]) =>
      key === String(Number(key)) && validSpace(Number(key)) && valid(value)));
  return {
    sequence: frame.sequence, at: frame.at, turn: frame.turn, phase: frame.phase,
    activePlayerId: seat(frame.activePlayerId), label: frame.label,
    lastActivityId: activity(frame.lastActivityId),
    players: frame.players.map(p => ({
      id: seat(p.id) ?? "unassigned", name: p.name, tokenId: p.tokenId, colour: p.colour,
      position: p.position, cash: p.cash, bankrupt: p.bankrupt, owned: p.owned.filter(validSpace),
      ...(typeof p.inJail === "boolean" ? { inJail: p.inJail } : {}),
    })),
    propertyOwners: Object.fromEntries(Object.entries(spaces(frame.propertyOwners, () => true))
      .map(([key, owner]) => [key, seat(owner)])),
    developments: spaces(frame.developments, n => Number.isInteger(n) && n >= 0 && n <= 6),
    mortgages: spaces(frame.mortgages, flag => typeof flag === "boolean"),
    ...(frame.depots ? {depots: spaces(frame.depots, flag => typeof flag === "boolean")} : {}),
    pot: frame.pot,
    dice: dice ? {
      white1: dice.white1, white2: dice.white2, speed: dice.speed, movementTotal: dice.movementTotal,
      ...(dice.doublesStage !== undefined ? { doublesStage: dice.doublesStage } : {}),
    } : null,
    winnerId: seat(frame.winnerId),
  };
}
