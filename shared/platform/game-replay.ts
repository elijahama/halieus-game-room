import type { HalieusGameId } from "./game-activity.js";
import { newGame, play, type BoardSize, type Mark } from "../games/tic-tac-toe/rules.js";
import type { MegaReplayFrame } from "../games/mega-board/replay.js";

/**
 * HGR-wide archive contract, independent of tournament mode or account ranking.
 * No game writes raw private state into the archive. Each game's server adapter
 * must explicitly whitelist finished-match activity and public-safe checkpoints.
 */
export const HGR_REPLAY_FORMAT = "hgr-game-replay" as const;
export const HGR_REPLAY_VERSION = 1 as const;

export const REPLAY_GAME_IDS = [
  "mega-board", "poker", "blackjack", "whot", "ludo",
  "hidden-dictator", "connect-four", "word-game", "password",
  "anagrams-race", "cheat", "dominoes", "ayo", "word-board", "tic-tac-toe",
] as const satisfies readonly (HalieusGameId | "tic-tac-toe")[];

export interface HgrGameReplayEvent {
  sequence: number;
  at: number;
  turn: number | null;
  category: string;
  description: string;
  actorId: string | null;
}

export interface HgrReplayPlayer {
  id: string;
  name: string;
  result: string | null;
}

/**
 * Full visual board checkpoints are currently supported for Mega Board only.
 * Other games may use an honest action-by-action timeline during their adapter
 * pilot, then receive their own whitelisted visual checkpoint variant.
 */
export type HgrReplayTrack =
  | { kind: "mega-board-checkpoints"; frames: MegaReplayFrame[]; truncated: boolean }
  | { kind: "event-timeline"; frames: []; truncated: boolean }
  | { kind: "tic-tac-toe-board"; frames: TicTacToeReplayFrame[]; size:BoardSize; starting:Mark; truncated:false };

export type TicTacToeReplayFrame={index:number;mark:Mark;sequence:number;at:number};
/** Validate and reconstruct only from structured, legal server-recorded moves. */
export function reconstructTicTacToeReplay(track:Extract<HgrReplayTrack,{kind:"tic-tac-toe-board"}>){
  if(track.truncated!==false||!Array.isArray(track.frames)||track.frames.length>25)throw Error("Invalid Tic-Tac-Toe replay track");
  let state=newGame(track.size,"casual",track.starting);const states=[state];let seq=-1,at=-1;
  for(const frame of track.frames){
    if(!Number.isSafeInteger(frame.sequence)||frame.sequence<=seq||!Number.isSafeInteger(frame.at)||frame.at<at)throw Error("Invalid replay move order");
    state=play(state,frame.mark,frame.index);states.push(state);seq=frame.sequence;at=frame.at;
  }
  if(state.outcome==="playing")throw Error("Incomplete Tic-Tac-Toe replay");
  return states;
}

export interface HgrGameReplayArchive {
  format: typeof HGR_REPLAY_FORMAT;
  version: typeof HGR_REPLAY_VERSION;
  gameId: typeof REPLAY_GAME_IDS[number];
  matchId: string;
  roomCode: string;
  startedAt: number;
  finishedAt: number;
  players: HgrReplayPlayer[];
  events: HgrGameReplayEvent[];
  track: HgrReplayTrack;
  /** Optional links. Tournaments do not get a separate replay archive format. */
  tournament?: { tournamentId: string; fixtureId: string; boardMatchId: string };
}

/** Downloadable JSON is a read-only game record, not an importable save state. */
export function serializeHgrReplay(archive: HgrGameReplayArchive): string {
  if (archive.format !== HGR_REPLAY_FORMAT || archive.version !== HGR_REPLAY_VERSION ||
      !(REPLAY_GAME_IDS as readonly string[]).includes(archive.gameId)) {
    throw new Error("Unsupported HGR game replay archive");
  }
  if (archive.track.kind !== "mega-board-checkpoints" && archive.track.kind !== "event-timeline" && archive.track.kind !== "tic-tac-toe-board") {
    throw new Error("Unknown HGR replay track");
  }
  // Defense in depth: remove stray adapter/private fields, even if accidentally
  // attached to a typed object at runtime. Never serialize a raw game room.
  if(archive.track.kind==="tic-tac-toe-board"){
    if(archive.gameId!=="tic-tac-toe")throw Error("Replay game/track mismatch");
    reconstructTicTacToeReplay(archive.track);
  }
  const track: HgrReplayTrack = archive.track.kind === "mega-board-checkpoints"
    ? {
      kind: "mega-board-checkpoints", truncated: Boolean(archive.track.truncated),
      frames: archive.track.frames.map((f) => ({
        sequence: f.sequence, at: f.at, turn: f.turn, phase: f.phase,
        activePlayerId: f.activePlayerId, label: f.label, lastActivityId: f.lastActivityId,
        players: f.players.map((p) => ({
          id: p.id, name: p.name, tokenId: p.tokenId, colour: p.colour,
          position: p.position, cash: p.cash, bankrupt: p.bankrupt, owned: [...p.owned],
        })),
        propertyOwners: { ...f.propertyOwners },
        developments: { ...f.developments }, mortgages: { ...f.mortgages },
        pot: f.pot, dice: f.dice ? { white1: f.dice.white1, white2: f.dice.white2, speed: f.dice.speed, movementTotal: f.dice.movementTotal, ...(f.dice.doublesStage !== undefined ? { doublesStage: f.dice.doublesStage } : {}) } : null,
        winnerId: f.winnerId,
      })),
    }
    : archive.track.kind === "tic-tac-toe-board" ? {kind:"tic-tac-toe-board",size:archive.track.size,starting:archive.track.starting,truncated:false,frames:archive.track.frames.map(f=>({index:f.index,mark:f.mark,sequence:f.sequence,at:f.at}))}
    : { kind: "event-timeline", truncated: Boolean(archive.track.truncated), frames: [] };
  const safe: HgrGameReplayArchive = {
    format: HGR_REPLAY_FORMAT, version: HGR_REPLAY_VERSION,
    gameId: archive.gameId, matchId: archive.matchId, roomCode: archive.roomCode,
    startedAt: archive.startedAt, finishedAt: archive.finishedAt,
    players: archive.players.map((p) => ({
      id: p.id, name: p.name, result: p.result,
    })),
    events: archive.events.map((e) => ({
      sequence: e.sequence, at: e.at, turn: e.turn,
      category: e.category, description: e.description, actorId: e.actorId,
    })),
    track,
    ...(archive.tournament ? { tournament: {
      tournamentId: archive.tournament.tournamentId,
      fixtureId: archive.tournament.fixtureId,
      boardMatchId: archive.tournament.boardMatchId,
    } } : {}),
  };
  return JSON.stringify(safe, null, 2) + "\n";
}

/** Simple human-readable export for every game, including timeline-only tracks. */
export function replayAsPlainText(archive: HgrGameReplayArchive): string {
  if (archive.format !== HGR_REPLAY_FORMAT || archive.version !== HGR_REPLAY_VERSION ||
      !(REPLAY_GAME_IDS as readonly string[]).includes(archive.gameId)) {
    throw new Error("Unsupported HGR game replay archive");
  }
  const lines = [
    "HGR Game Replay", `Game: ${archive.gameId}`, `Match: ${archive.matchId}`,
    `Room: ${archive.roomCode}`, `Started: ${new Date(archive.startedAt).toISOString()}`,
    `Finished: ${new Date(archive.finishedAt).toISOString()}`,
    `Players: ${archive.players.map(p => p.name).join(", ")}`,
    `Replay: ${archive.track.kind}`,
  ];
  if(archive.track.kind==="tic-tac-toe-board")lines.push(`Board: ${archive.track.size}×${archive.track.size}`,`Opening mark: ${archive.track.starting}`);
  if (archive.tournament) lines.push(`Tournament: ${archive.tournament.tournamentId} / ${archive.tournament.fixtureId}`);
  lines.push(archive.track.truncated ? "Coverage: Partial; earlier checkpoints are not retained." : "Coverage: Retained checkpoints and recorded events only; not a deterministic full-game recording.");
  lines.push("", "Game events:");
  for (const e of archive.events) {
    lines.push(`${String(e.sequence).padStart(4, "0")}. ${e.turn === null ? "" : `Turn ${e.turn}: `}${e.description}`);
  }
  return lines.join("\n") + "\n";
}
