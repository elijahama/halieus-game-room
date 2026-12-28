import { readFinalisedSessionSummaries } from "./finalisedSessionSummaries.js";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getAccountDataDirectory, getSessionDataDirectory } from "./dataPaths.js";
import { perAccountSingleFlight } from "./perAccountSingleFlight.js";
import { ACHIEVEMENT_CATALOG, MAX_GAMER_SCORE, achievementDefinition, type AchievementDefinition, type PlayerProgression } from "../../../shared/platform/progression.js";
type Identity = { accountId: string; beta: boolean };
const identities = new Map<string, () => Identity | null>();
export function registerProgressionIdentity(socketId: string, identity: () => Identity | null): () => void { identities.set(socketId, identity); return () => { identities.delete(socketId); }; }
/** Server-internal authenticated socket identity, never derived from player-entered display names. */
export function getProgressionSocketIdentity(socketId: string): Identity | null { return identities.get(socketId)?.() ?? null; }

/** Reconnect tokens for guest seats remain portable. A signed-in seat also
 * requires the original account, including when a family shares one device. */
export function canRecoverPlayerSeat(player: { id: string; progressionIdentity?: Identity }, socketId: string): boolean {
  const owner = player.progressionIdentity ?? getProgressionSocketIdentity(player.id);
  return !owner || getProgressionSocketIdentity(socketId)?.accountId === owner.accountId;
}

/** Enforce one seat per socket and verified account before replacing AI,
 * removing a spectator or changing any turn, hand or score references. */
type ReservedSeat = Parameters<typeof roomHasReservedAccount>[0][number] & { progressionIdentity?: Identity };
export function seatAccessError(players: readonly ReservedSeat[], socketId: string, recovering?: ReservedSeat): string | null {
  if (recovering && !canRecoverPlayerSeat(recovering, socketId)) {
    return "Sign in with the original account to recover this seat.";
  }
  const others = recovering ? players.filter(player => player !== recovering) : players;
  const identity = getProgressionSocketIdentity(socketId);
  if (others.some(player => player.id === socketId) || (identity && roomHasReservedAccount(others, identity.accountId))) {
    return "You already have a seat in this room. Recover that seat to continue.";
  }
  return null;
}

/** For internal live-room social presence only: no name-matching, no AI, no guests.
 * Consumers MUST strip the resulting account IDs from general room listings.
 */
export function verifiedRoomAccountIds(
  players: ReadonlyArray<{ id: string; isAi?: boolean; isConnected?: boolean; hasLeft?: boolean }>,
): string[] {
  const accountIds = new Set<string>();
  for (const player of players) {
    if (player.isAi || player.isConnected === false || player.hasLeft) continue;
    const identity = getProgressionSocketIdentity(player.id);
    if (identity && !identity.beta) accountIds.add(identity.accountId);
  }
  return [...accountIds];
}
/** Internal reservation check includes disconnected recoverable seats. Never expose IDs publicly. */
export function roomHasReservedAccount(players: ReadonlyArray<{ id: string; isAi?: boolean; hasLeft?: boolean }>, accountId: string): boolean {
  return players.some(player => {
    if (player.isAi || player.hasLeft) return false;
    const stored = (player as typeof player & { progressionIdentity?: Identity; replayAccountId?: string }).progressionIdentity;
    const live = getProgressionSocketIdentity(player.id);
    return stored?.accountId === accountId || live?.accountId === accountId ||
      (player as typeof player & { replayAccountId?: string }).replayAccountId === accountId;
  });
}
/** Mutate server-owned players only, before persistence/archiving. Never infer identity from a name. */
export function captureProgression(payload: any): void {
  const state = payload?.gameState ?? payload;
  const players = state?.players;
  if (!Array.isArray(players)) return;
  for (const player of players) {
    if (player.isAi) continue;
    const identity = identities.get(player.id)?.();
    if (!player.progressionIdentity && identity) player.progressionIdentity = { ...identity, activePlayMs: 0, lastActionAt: null, lastActionKey: null };
    const meta = player.progressionIdentity;
    if (!meta) continue;
    if (identity?.beta || /^\[BETA\]/i.test(String(player.name))) meta.beta = true;
    // A recovery key cannot transfer an account's progression to another account.
    if (identity && identity.accountId !== meta.accountId) meta.beta = true;
    const matchStart = state.startedAt ?? state.gameStartedAt;
    if (matchStart && meta.matchStart !== matchStart) { meta.matchStart = matchStart; meta.activePlayMs = 0; meta.lastActionAt = null; meta.lastActionKey = null; }
    const entries = state.actionLog ?? state.activityLog ?? [];
    const action = [...entries].reverse().find((entry: any) => entry.playerId === player.id && !/chat|connect|join|leave|timer/i.test(entry.action ?? entry.kind ?? ""));
    if (!action || !identity || player.isConnected === false || player.autopilotEnabled || !(state.startedAt || state.gameStartedAt || state.started)) continue;
    const key = action.id ?? action.sequence;
    const at = Number(action.at ?? action.timestamp);
    if (key == null || !Number.isFinite(at) || meta.lastActionKey === key) continue;
    // Count intervals between real actions, capped at 60s; idle/AFK time is never filled in.
    if (meta.lastActionAt != null) meta.activePlayMs += Math.min(60000, Math.max(0, at - meta.lastActionAt));
    meta.lastActionAt = at; meta.lastActionKey = key;
  }
}
// Independent accounts no longer block one another; same-account reads
// coalesce until a durable snapshot is written (or a failure is settled).
export const readPlayerProgression: (accountId: string) => Promise<PlayerProgression> =
  perAccountSingleFlight(rebuild);
async function rebuild(accountId: string): Promise<PlayerProgression> {
  try {
    return await rebuildFromArchive(accountId);
  } catch (error) {
    // Only this account's last successful server-written snapshot is eligible.
    // A partial/unreadable archive must never revoke verified lifetime awards.
    try {
      const path = resolve(getAccountDataDirectory(), "progression",
        Buffer.from(accountId).toString("hex") + ".json");
      const saved: PlayerProgression = JSON.parse(await readFile(path, "utf8"));
      if (!Number.isFinite(saved.gamerScore) || saved.gamerScore < 0 ||
          !Number.isFinite(saved.played) || !Number.isFinite(saved.wins) ||
          !Number.isFinite(saved.activePlayMs) || !Array.isArray(saved.awards) ||
          !Array.isArray(saved.achievements) || !saved.byGame ||
          saved.awards.some(a => !achievementDefinition(a.id) ||
            a.points !== achievementDefinition(a.id)!.points) ||
          new Set(saved.awards.map(a => a.id)).size !== saved.awards.length ||
          saved.gamerScore !== saved.awards.reduce((sum, a) => sum + a.points, 0)) {
        throw new Error("Invalid verified progression snapshot.");
      }
      return saved;
    } catch { throw error; }
  }
}
async function rebuildFromArchive(accountId: string): Promise<PlayerProgression> {
  const result: PlayerProgression = {
    gamerScore: 0,
    maxGamerScore: MAX_GAMER_SCORE,
    activePlayMs: 0,
    played: 0,
    wins: 0,
    awards: [],
    achievements: [],
    byGame: {},
  };
  const directory = resolve(getSessionDataDirectory(), "finalized");
  const records = await readFinalisedSessionSummaries([directory], { strict: true });
  records.sort((a,b) => a.finalisedAt - b.finalisedAt || String(a.sessionId).localeCompare(String(b.sessionId)));

  const sessions = new Set<string>();
  const awarded = new Set<string>();
  const countedDailyWordPuzzles = new Set<string>();
  const specialEarned = new Set<string>();
  let kassTotal = 0;
  let completedTrades = 0;
  let rankedMegaPodiums = 0;
  const recentRankedMegaPodiums: boolean[] = [];
  // The first season boundary is written once by the Ranked ledger.
  // A missing boundary is not evidence that a historical match is pre-season.
  let seasonStartedAt: number | null = null;
  try {
    const { getMegaBoardDataDirectory } = await import("./dataPaths.js");
    const ledger = JSON.parse(await readFile(resolve(getMegaBoardDataDirectory(), "rankings.json"), "utf8"));
    if (Number.isFinite(ledger.seasonStartedAt) && ledger.seasonStartedAt > 0) {
      seasonStartedAt = ledger.seasonStartedAt;
    }
  } catch (error: any) { if (error.code !== "ENOENT") throw error; }


  const award = (id: string, record: any) => {
    if (awarded.has(id)) return;
    const definition = achievementDefinition(id);
    if (!definition) return;
    awarded.add(id);
    result.awards.push({
      id,
      title: definition.title,
      points: definition.points,
      earnedAt: record.finalisedAt,
      sessionId: record.sessionId,
    });
  };

  const currentValue = (achievement: AchievementDefinition): number => {
    switch (achievement.counter) {
      case "played": return result.played;
      case "wins": return result.wins;
      case "distinct-games": return Object.values(result.byGame).filter((line) => line.played > 0).length;
      case "active-minutes": return Math.floor(result.activePlayMs / 60000);
      case "game-played": return achievement.game ? (result.byGame[achievement.game]?.played ?? 0) : 0;
      case "game-wins": return achievement.game ? (result.byGame[achievement.game]?.wins ?? 0) : 0;
      case "kass-maneuvers": return kassTotal;
      case "completed-trades": return completedTrades;
      case "special": return specialEarned.has(achievement.id) ? 1 : 0;
      default: return 0;
    }
  };

  const awardReachedCounters = (record: any) => {
    for (const achievement of ACHIEVEMENT_CATALOG) {
      if (achievement.counter === "special") continue;
      if (currentValue(achievement) >= achievement.target) award(achievement.id, record);
    }
  };

  for (const record of records) {
    if (!record.sessionId || sessions.has(record.sessionId) || !["completed", "forfeit-completed"].includes(record.status)) continue;
    if (record.state?.room?.betaTournamentTest === true) continue;
    sessions.add(record.sessionId);

    const state = record.state?.gameState ?? record.state;
    // Shared-screen outcomes are recorded, but competitive and lifetime awards
    // remain excluded until an explicit Couch Co-op rewards policy is approved.
    if (state?.playStyle === "couch-coop") continue;
    const players = state?.players ?? [];
    if (!Array.isArray(players) || players.some((p: any) => p.progressionIdentity?.beta || /^\[BETA\]/i.test(String(p.name))) || state.outcome?.countsAsCompletedPlay === false) continue;

    const player = players.find((p: any) => !p.isAi && p.progressionIdentity?.accountId === accountId);
    if (!player || !(state.startedAt || state.gameStartedAt || state.started || record.state?.room?.started)) continue;

    const game = String(record.game);
    if (game === "word-game") {
      // Practice is for learning, not lifetime Gamer Score, win totals or
      // achievement farming. Only the earliest COMPLETED daily attempt/day
      // is eligible, including when rebuilding older historical archives.
      if (state.wordGameMode === "practice") continue;
      if (state.wordGameMode === "daily") {
        const day = String(state.wordPuzzleKey ?? "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        // New daily records require a real, server-assigned account identity
        // and a successful durable one-attempt claim. Guest/Beta rooms do not
        // earn progression, even if the display name matches a real account.
        if ("wordDailyAccountId" in state && (
          state.wordDailyAccountId !== accountId || state.wordDailyClaimed !== true
        )) continue;
        if (countedDailyWordPuzzles.has(day)) continue;
        countedDailyWordPuzzles.add(day);
      }
    }
    const line = result.byGame[game] ??= { played: 0, wins: 0 };
    const winnerId =
      state.winnerPlayerId ??
      state.outcome?.winnerPlayerId ??
      (game === "mega-board"
        ? players.filter((p: any) => !p.isBankrupt).length === 1
          ? players.find((p: any) => !p.isBankrupt)?.id
          : null
        : ((game === "poker" && state.hand?.phase === "finished") || (game === "blackjack" && state.phase === "finished"))
          ? [...players].sort((a: any,b: any) => b.chips-a.chips)[0]?.id
          : null);
    const won = winnerId === player.id || ["Winner", "Winning team"].includes(player.result);

    result.played++;
    line.played++;
    if (won) {
      result.wins++;
      line.wins++;
    }
    result.activePlayMs += Math.max(0, Number(player.progressionIdentity.activePlayMs) || 0);

    if (game === "mega-board") {
      kassTotal += Number(state.playerStats?.[player.id]?.kassManeuvers) || 0;
      completedTrades += Number(state.playerStats?.[player.id]?.completedTrades) || 0;
      if ((state.playerStats?.[player.id]?.initiatedThreeWayDeals ?? 0) > 0) specialEarned.add("mega:three-way");
      const stats = state.playerStats?.[player.id];
      const wonMega = won && !player.isBankrupt;
      const podiumFinish = wonMega ? 1 : Number(stats?.finishPosition);
      const verifiedPodium = Number.isInteger(podiumFinish) && podiumFinish >= 1 && podiumFinish <= 3;
      if (Number(stats?.peakProperties) >= 12) specialEarned.add("mega:property-empire");
      if (Number(stats?.rentPaid) >= 1000 && verifiedPodium) specialEarned.add("mega:rent-survivor");
      if (wonMega && Array.isArray(stats?.history) && stats.history.some((point: any) =>
        Number.isFinite(point?.cash) && point.cash >= 0 && point.cash <= 150 &&
        Number.isFinite(point?.turnNumber) && point.turnNumber > 0
      )) specialEarned.add("mega:comeback-victory");
      if (state.ranked === true && verifiedPodium) {
        rankedMegaPodiums++;
        if (rankedMegaPodiums >= 3) specialEarned.add("mega:rising-contender");
        if (seasonStartedAt !== null && Number(record.finalisedAt) < seasonStartedAt) {
          specialEarned.add("mega:preseason-podium");
        }
      }
      if (state.ranked === true) {
        recentRankedMegaPodiums.push(verifiedPodium);
        if (recentRankedMegaPodiums.length > 5) recentRankedMegaPodiums.shift();
        if (recentRankedMegaPodiums.length === 5 &&
            recentRankedMegaPodiums.filter(Boolean).length >= 3) specialEarned.add("mega:consistency");
        const ratings = Array.isArray(state.rankedResults) ? state.rankedResults : [];
        const ownResult = ratings.find((r: any) => r.playerId === player.id);
        if (wonMega && ownResult && Number.isFinite(ownResult.ratingBefore) &&
            ratings.some((r: any) => r.playerId !== player.id &&
              Number.isFinite(r.ratingBefore) && r.ratingBefore > ownResult.ratingBefore)) {
          specialEarned.add("mega:underdog");
        }
      }

    }
    if (
      game === "connect-four" &&
      won &&
      state.bestOf > 1 &&
      players.filter((p: any) => p.id !== player.id).every((p: any) => p.seriesWins === 0)
    ) specialEarned.add("connect-four:clean-sweep");
    if (
      game === "ludo" &&
      won &&
      Array.isArray(player.pieces) &&
      player.pieces.filter((piece: any) => piece.steps === 57).length === 4
    ) specialEarned.add("ludo:home-four");
    if (game === "poker" && player.progressionFeats?.straightFlush) specialEarned.add("poker:straight-flush");
    if (game === "poker" && player.progressionFeats?.royalFlush) specialEarned.add("poker:royal-flush");

    awardReachedCounters(record);
    for (const achievement of ACHIEVEMENT_CATALOG) {
      if (achievement.counter === "special" && specialEarned.has(achievement.id)) award(achievement.id, record);
    }
  }

  const awardsById = new Map(result.awards.map((award) => [award.id, award]));
  result.achievements = ACHIEVEMENT_CATALOG.map((achievement) => {
    const earnedAward = awardsById.get(achievement.id);
    const current = Math.max(0, Math.min(currentValue(achievement), achievement.target));
    return {
      id: achievement.id,
      title: achievement.title,
      description: achievement.description,
      requirement: achievement.requirement,
      points: achievement.points,
      tier: achievement.tier,
      category: achievement.category,
      game: achievement.game,
      current,
      target: achievement.target,
      earned: Boolean(earnedAward),
      earnedAt: earnedAward?.earnedAt ?? null,
    };
  });

  // Founding podium awards come from the frozen one-time old-ranked snapshot.
  // Name is used only during unique account binding at server startup.
  // Subsequent unlock checks use the immutable account ID.
  try {
    const { getMegaBoardDataDirectory } = await import("./dataPaths.js");
    const oldRankings = JSON.parse(await readFile(resolve(getMegaBoardDataDirectory(), "rankings.json"), "utf8"));
    if (Number.isFinite(oldRankings.seasonStartedAt) && oldRankings.seasonStartedAt > 0 &&
        Array.isArray(oldRankings.preseasonStandings)) {
      const rank = oldRankings.preseasonStandings.findIndex((entry: any) => entry.accountId === accountId);
      const identifiers = ["mega:founding-first", "mega:founding-second", "mega:founding-third"];
      if (rank >= 0 && rank < identifiers.length) {
        award(identifiers[rank], {
          finalisedAt: oldRankings.seasonStartedAt,
          sessionId: "historical-ranked-podium:" + String(oldRankings.seasonStartedAt),
        });
      }
    }
  } catch (error: any) { if (error.code !== "ENOENT") throw error; }

  result.gamerScore = result.awards.reduce((sum, award) => sum + award.points, 0);

  // The archive is the durable outbox. Rebuilding makes crash/retry/restart idempotent.
  const target = resolve(getAccountDataDirectory(), "progression");
  await mkdir(target, { recursive: true });
  const path = resolve(target, `${Buffer.from(accountId).toString("hex")}.json`);
  await writeFile(`${path}.tmp`, JSON.stringify(result, null, 2), "utf8");
  await rename(`${path}.tmp`, path);
  return result;
}

/** Private attribution is persisted in archives, never sent to another player or spectator. */
export function publicProgressionPlayer<T extends object>(player: T): T {
  const { progressionIdentity: _identity, progressionFeats: _feats, ...publicPlayer } = player as T & { progressionIdentity?: unknown; progressionFeats?: unknown };
  return publicPlayer as T;
}
export function publicProgressionState<T extends { players: object[] }>(state: T): T;
export function publicProgressionState<T extends { players: object[] }>(state: T | null): T | null;
export function publicProgressionState<T extends { players: object[] }>(state: T | null): T | null {
  return state ? { ...state, players: state.players.map(publicProgressionPlayer) } : null;
}
