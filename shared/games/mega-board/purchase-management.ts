import type { GameState } from "./game-state.js";

/** Narrow exception: only the active buyer may raise funds while a purchase is pending.
 * Never turn a purchase into optional-actions or bypass another mandatory decision. */
export function canRaisePurchaseFunds(state: GameState, playerId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  return Boolean(
    state.phase === "playing" && state.turnPhase === "purchase" &&
    state.pendingPurchase?.playerId === playerId &&
    player?.id === playerId && !player.isBankrupt && !player.autopilotEnabled &&
    !state.pauseState && !state.pendingCard && !state.pendingDebt &&
    !state.pendingAuction && !state.pendingMegaAction && !state.pendingSpeedDieAction &&
    !state.pendingTrade
  );
}
