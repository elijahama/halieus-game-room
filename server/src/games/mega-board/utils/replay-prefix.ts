import { deflateSync, inflateSync } from "node:zlib";
import type { GameState } from "../../../../../shared/games/mega-board/game-state.js";
import { copyMegaReplayFrame, type MegaReplayFrame } from "../../../../../shared/games/mega-board/replay.js";
import type { GameRoom } from "../types/game.js";

// Frames evicted from the 240-entry socket window stay private to this game.
// Only server snapshots and personal Game History can read this second window.
// Limits bound work at finish and prevent an endless room growing without limit.
const MAX_EARLIER_FRAMES = 1024;
const MAX_ENCODED_BYTES = 512 * 1024;
const MAX_FRAME_BYTES = 8 * 1024;
type Prefix = { version: 1; code: string; startedAt: number; entries: string[] };
export type SavedRoom = GameRoom & { replayPrefix?: Prefix };
const prefixes = new WeakMap<GameState, { prefix: Prefix; bytes: number }>();

export function keepEarlierFrame(state: GameState, frame: MegaReplayFrame) {
  // Seat order is fixed after the opening roll. Strip transient IDs before
  // compression so reconnects never require rewriting earlier checkpoints.
  const ids = new Map(state.players.map((p, i) => [p.id, String(i)]));
  const seat = (id: string | null) => id === null ? null : ids.get(id) ?? null;
  const text = JSON.stringify(copyMegaReplayFrame(frame, seat, id => id));
  if (Buffer.byteLength(text) > MAX_FRAME_BYTES) {
    prefixes.delete(state); // Only a contiguous suffix may be presented.
    return;
  }
  const entry = deflateSync(text, { level: 1 }).toString("base64");
  let journal = prefixes.get(state);
  if (!journal) {
    journal = { prefix: { version: 1, code: state.roomCode, startedAt: state.gameStartedAt, entries: [] }, bytes: 0 };
    prefixes.set(state, journal);
  }
  const entries = journal.prefix.entries;
  entries.push(entry);
  journal.bytes += entry.length;
  while (entries.length > MAX_EARLIER_FRAMES || journal.bytes > MAX_ENCODED_BYTES) {
    journal.bytes -= entries.shift()!.length;
  }
}

// Bind the prefix to the same atomic snapshot as the game. No sidecar files,
// orphan branches after a slot restore, or additional fields on public state.
export function roomWithReplay(room: GameRoom): SavedRoom {
  const prefix = room.gameState && prefixes.get(room.gameState)?.prefix;
  return prefix ? { ...room, replayPrefix: prefix } : room;
}

export function restoreEarlierFrames(state: GameState, saved: SavedRoom) {
  const prefix = saved.replayPrefix;
  delete saved.replayPrefix;
  if (!prefix || prefix.version !== 1 || prefix.code !== state.roomCode ||
      prefix.startedAt !== state.gameStartedAt || !Array.isArray(prefix.entries) ||
      prefix.entries.length > MAX_EARLIER_FRAMES || !prefix.entries.every(item => typeof item === "string")) return;
  const bytes = prefix.entries.reduce((sum, item) => sum + item.length, 0);
  if (bytes <= MAX_ENCODED_BYTES) prefixes.set(state, { prefix, bytes });
}

export function earlierFrames(state: GameState): MegaReplayFrame[] {
  const entries = prefixes.get(state)?.prefix.entries;
  const first = state.replayFrames?.[0];
  if (!entries?.length || !first) return [];
  const ids = new Map(state.players.map((p, i) => [String(i), p.id]));
  const resolve = (id: string | null) => id === null ? null : ids.get(id) ?? null;
  try {
    return entries.map((entry, i) => {
      const json = inflateSync(Buffer.from(entry, "base64"), { maxOutputLength: MAX_FRAME_BYTES });
      const frame: MegaReplayFrame = JSON.parse(json.toString("utf8"));
      if (frame.sequence !== first.sequence - entries.length + i || frame.sequence < 1 ||
          frame.players.length !== state.players.length || frame.players.some((p, j) =>
            p.id !== String(j) || p.colour !== state.players[j].colour || !Array.isArray(p.owned))) {
        throw Error("Earlier checkpoints no longer match the retained board.");
      }
      return copyMegaReplayFrame(frame, resolve, id => id);
    });
  } catch {
    // Optional playback history must never block authoritative room recovery.
    console.warn("Earlier Mega Board replay checkpoints are unavailable. Retaining the recent window.");
    return [];
  }
}
