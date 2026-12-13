import type { PlayerLimit } from "../../../shared/platform/playerAccess.js";
import { accessGames } from "../../../shared/platform/playerAccess.js";

// Return the requirements for a *new* action. Existing room recovery, leaving,
// safety controls, account settings and removal of contacts remain available.
export function httpRequirements(method: string, path: string, action?: unknown): PlayerLimit[] {
  const url = path.toLowerCase().replace(/\/+$/, "");
  if (/^\/(game-history|ranked\/matches)(\/|$)/.test(url)) return ["history"];
  if (/^\/tournaments(\/|$)/.test(url)) return ["tournaments", "mega-board"];
  if (/^\/guild-(fixtures|tournaments)(\/|$)/.test(url)) return ["guilds", "tournaments", "mega-board"];
  if (/^\/guilds(\/|$)/.test(url)) {
    if (method === "POST" && /^\/guilds\/[^/]+\/messages$/.test(url)) return ["guilds", "guildChat"];
    if (method === "POST" && /^\/guilds\/[^/]+\/rooms$/.test(url)) return ["guilds", "host"];
    return ["guilds"];
  }
  if (method !== "POST") return [];
  if (url === "/feedback") return ["feedback"];
  if (url === "/accounts/friends/requests" ||
      (action !== "decline" && /^\/accounts\/friends\/requests\/[^/]+\/respond$/.test(url))) return ["friends"];
  if (url === "/accounts/game-invites" || url === "/accounts/game-requests") return ["invites"];
  return [];
}

export function roomRequirements(event: string, action?: unknown): PlayerLimit[] {
  if (event === "room-chat:send") return ["roomChat"];
  if (event === "couch:pair") {
    if (action === "create" || action === "approve") return ["couch", "host"];
    if (action === "request") return ["couch", "join"];
  }
  const match = /^([^:]+):(create|join|spectate|watch)$/.exec(event);
  if (!match) return [];
  const game = match[1] === "game" ? "mega-board" : match[1];
  if (!Object.hasOwn(accessGames, game)) return [];
  const feature = match[2] === "create" ? "host" : match[2] === "join" ? "join" : "watch";
  return [feature, game as keyof typeof accessGames];
}
