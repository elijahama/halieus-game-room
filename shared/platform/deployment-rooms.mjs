// The installer reads this before installing dependencies. Keep it runnable by Node.
const labels = Object.freeze({
  activeRooms: "Mega Board",
  activePokerRooms: "Poker",
  activeBlackjackRooms: "Blackjack",
  activeWhotRooms: "WHOT",
  activeClassicRooms: "Cheat / Dominoes",
  activeLudoRooms: "Ludo",
  activeConnectFourRooms: "Connect Four",
  activeHiddenDictatorRooms: "Hidden Dictator",
  activeWordArenaRooms: "Word Arena",
  activeAyoRooms: "Ayo",
  activeSparRooms: "Spar",
  activeWordBoardRooms: "Word Board",
  activeTicTacToeCouchRooms: "Tic-Tac-Toe Couch",
});

export const unverifiedRooms = "Live room occupancy cannot be verified. Check server health before updating.";

/** @param {Record<string, unknown>} health */
export function deploymentBlocker(health) {
  if (health.status !== "online" || !Object.hasOwn(health, "activeRooms")) return unverifiedRooms;
  // Older installations have no schema. Still inspect every counter they report.
  if (Object.hasOwn(health, "roomCountSchema") && (health.roomCountSchema !== 1 ||
      Object.keys(labels).some(key => !Object.hasOwn(health, key)))) return unverifiedRooms;

  const occupied = [];
  for (const [key, count] of Object.entries(health)) {
    if (!/^active.*Rooms$/.test(key)) continue;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return unverifiedRooms;
    // Never reflect arbitrary response keys, room codes or player details into operation logs.
    if (count) occupied.push(`${labels[key] ?? "Other game"} (${count})`);
  }
  return occupied.length ? `Registered rooms include ${occupied.join(", ")}.` : null;
}
