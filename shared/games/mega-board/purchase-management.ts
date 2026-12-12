import { getBoardSpace, isOwnableBoardSpace } from "./board.js";
import type { GameState } from "./game-state.js";

/** Only the connected human with the current landing may act on it.
 * The automatic bonus follows the purchase. A real Speed Die choice blocks it. */
export function canRaisePurchaseFunds(state: GameState, playerId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  const pending = state.pendingPurchase;
  if (!player || !pending || player.id !== playerId || pending.playerId !== playerId) return false;
  const space = getBoardSpace(pending.spaceId);
  const speed = state.pendingSpeedDieAction;
  return state.phase === "playing" && state.turnPhase === "purchase" &&
    player.isConnected && !player.isAi && !player.isBankrupt && !player.autopilotEnabled &&
    isOwnableBoardSpace(space) && player.position === space.position &&
    !state.propertyOwners[space.id] && pending.price === space.price &&
    !state.pauseState && !state.pendingCard && !state.pendingDebt && !state.pendingJailMove &&
    !state.pendingAuction && !state.pendingMegaAction && !state.pendingTrade &&
    (!speed || (speed.type === "mr-monopoly" && speed.playerId === playerId));
}
