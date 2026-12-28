import type { GameRoom } from "../types/game.js";
import { gameHistory } from "../../../platform/game-history.js";
import { createMegaBoardGameReplayArchive } from "./mega-game-replay.js";

import { getCompletedGuildReplay, getGuildFixtureBoundRoom } from "../../../platform/guildFixtures.js";
import { getCompletedSoloReplay, getSoloTournamentBoundRoom } from "../../../platform/soloTournamentRegistration.js";
import { getGuildTournamentForFixture } from "../../../platform/guildTournaments.js";

// Freeze a finish once per live state, including its timestamp. Failures remain
// retryable; durable identity in Game History prevents duplicates after restart.
const pending = new WeakMap<object, Promise<string>>();
export function archiveCompletedMegaGame(room: GameRoom, history = gameHistory, settlement?: Promise<unknown>): Promise<string> {
  const state = room.gameState;
  if (room.betaTournamentTest || !state || state.phase !== "finished" || !state.winnerId) {
    return Promise.reject(new Error("Only a server-confirmed finished match can be archived"));
  }
  const prior = pending.get(state);
  if (prior) return settlement ? settlement.then(() => prior) : prior;
  const archive = createMegaBoardGameReplayArchive(state);
  const accountIds = room.players.filter(player => !player.isAi &&
    state.players.some(seat => seat.id === player.id))
    .flatMap(player => player.replayAccountId ? [player.replayAccountId] : []);
  const operation = (async () => {
    if (settlement) await settlement;
    if (getSoloTournamentBoundRoom(room.code)?.match.roomCreatedAt === room.createdAt ||
        getGuildFixtureBoundRoom(room.code)?.link.roomCreatedAt === room.createdAt) {
      throw Error("A tournament result must be committed before its replay.");
    }
    const solo = getCompletedSoloReplay(room, state);
    const guild = getCompletedGuildReplay(room, state);
    const tournamentId = guild && getGuildTournamentForFixture(guild.fixtureId);
    if (solo) archive.tournament = solo;
    else if (guild && tournamentId) archive.tournament = { tournamentId, ...guild };
    const proof = guild && !archive.tournament ? { ...guild, roomCreatedAt: room.createdAt } : undefined;
    return history.record(archive, accountIds, proof);
  })();
  pending.set(state, operation);
  void operation.catch(() => pending.delete(state));
  return operation;
}
