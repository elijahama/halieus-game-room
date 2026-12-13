import type { HalieusLiveGameId } from "./live-games.js";

// Limits only remove capabilities. They never override an existing eligibility check.
export const featureNames = {
  host: "Create rooms", join: "Join rooms", watch: "Spectate games", couch: "Pair for Couch Co-op",
  roomChat: "Send room chat", guildChat: "Send Guild messages", friends: "Send or accept friend requests",
  invites: "Send game invites and requests", guilds: "Access Guilds", tournaments: "Access tournaments",
  history: "View match history and replays", feedback: "Submit feedback",
} as const;

export const accessGames = {
  "mega-board": "Mega Board", poker: "Poker", blackjack: "Blackjack", whot: "WHOT", ludo: "Ludo",
  "hidden-dictator": "Hidden Dictator", "connect-four": "Connect Four", "word-game": "Word Game",
  password: "Password", "anagrams-race": "Anagrams Race", cheat: "Cheat", dominoes: "Dominoes",
  ayo: "Ayo", spar: "Spar (Cha-Cha)", "word-board": "Word Board", "tic-tac-toe": "Tic-Tac-Toe",
} satisfies Record<HalieusLiveGameId | "tic-tac-toe", string>;

export const accessNames = { ...featureNames, ...accessGames };
export type PlayerLimit = keyof typeof accessNames;
export const accessKeys = Object.keys(accessNames) as PlayerLimit[];
export function parseLimits(input: unknown): PlayerLimit[] | null {
  if (!Array.isArray(input) || input.length > accessKeys.length ||
      input.some(key => typeof key !== "string" || !Object.hasOwn(accessNames, key))) return null;
  return accessKeys.filter(key => input.includes(key));
}
export function accessMessage(limit: PlayerLimit): string {
  return `Your account has limited access. Unavailable feature — ${accessNames[limit]}.`;
}
