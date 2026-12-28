import { captureProgression } from "./progression.js";
import { createReadStream, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { lstat, mkdir, open, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { accessGames } from "../../../shared/platform/playerAccess.js";
import { resolve } from "node:path";

import { APP_VERSION } from "../../../shared/version.js";
import { getSessionDataDirectory } from "./dataPaths.js";
import { recordGuildSessionResult } from "./guilds.js";

export type ArchiveGame = "mega-board" | "poker" | "blackjack" | "whot" | "ludo" | "hidden-dictator" | "connect-four" | "word-game" | "password" | "anagrams-race" | "cheat" | "dominoes" | "ayo" | "spar" | "word-board" | "tic-tac-toe";
export type ArchiveStatus = "completed" | "forfeit-completed" | "host-ended" | "incomplete";

const dataRoot = getSessionDataDirectory();
const workingDir = resolve(dataRoot, "working");
const finalDir = resolve(dataRoot, "finalized");
const pendingDir = resolve(dataRoot, "pending-receipts");
const queueDir = resolve(dataRoot, "upload-queue");
const indexPath = resolve(dataRoot, "sessions-index.ndjson");
const driveConfigPath = resolve(dataRoot, "drive-archive-config.json");

const driveConfig = {
  schemaVersion: 1,
  syncMode: "google-oauth-required",
  rootFolderId: "1eDMQAe3pWWhVt4En-YaxmoLp61pV6Kzm",
  indexSpreadsheetId: "1K0r04km_qSMpu0vaV1sAkmBz2kKU6iav_ZdFSKh99uQ",
  folders: {
    "mega-board": "1i2AVGxK0k8LpZ_hq_Qs-dE8EAeRgd-yX",
    poker: "1p-2JxhcviTKCtODJNZ7nZdTBxjPto3jT",
    blackjack: "1xrOJ7h6Mz6FIoPCKIUJlos2aklj0Sjob",
    whot: "1FghodUBTsqnf_lfKxHQPor96Ek5rau6V",
    ludo: "17z-I-yAGVgw0SZPETis4eE3mSdfD_Rts",
    incomplete: "1XubUvcQaCp0qzcf0b4ssxsKPbPS9Cc2a",
  },
};

const pendingWrites = new Map<string, NodeJS.Timeout>();
const latestPayloads = new Map<string, unknown>();
const finalizedKeys = new Set<string>();
const workingWrites = new Map<string, Promise<void>>();

function safePart(value: string): string {
  return value.replace(/[^a-z0-9_-]/gi, "-").slice(0, 80);
}

function matchTime(payload: any, fallback: number): number {
  const state = payload?.gameState ?? payload;
  const started = state?.gameStartedAt ?? state?.startedAt;
  return typeof started === "number" && Number.isFinite(started) && started > 0 ? started : fallback;
}

function archiveKey(game: ArchiveGame, code: string, createdAt: number): string {
  return `${game}-${safePart(code)}-${Math.max(0, Math.floor(createdAt))}`;
}

function sanitise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitise);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (/reconnecttoken|recoverykey|access_token|refresh_token|authorization/i.test(key)) continue;
      output[key] = sanitise(child);
    }
    return output;
  }
  return value;
}

async function ensureArchiveDirs(): Promise<void> {
  await Promise.all([
    mkdir(workingDir, { recursive: true }),
    mkdir(finalDir, { recursive: true }),
    mkdir(pendingDir, { recursive: true }),
    mkdir(queueDir, { recursive: true }),
  ]);
  if (!existsSync(driveConfigPath)) {
    await writeFile(driveConfigPath, JSON.stringify(driveConfig, null, 2), "utf8");
  }
}

function baseRecord(game: ArchiveGame, code: string, createdAt: number, payload: unknown) {
  return {
    schemaVersion: 1,
    sessionId: archiveKey(game, code, matchTime(payload, createdAt)),
    game,
    roomCode: code,
    appVersion: APP_VERSION,
    createdAt,
    updatedAt: Date.now(),
    state: sanitise(payload),
  };
}

async function commitJson(path: string, value: unknown): Promise<void> {
  const temporary = path + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2), "utf8");
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

// Only interrupted or repeated finalisations need a lookup in the existing
// journal. Stream one row at a time so replay size never determines heap use.
async function hasReceipt(key: string): Promise<boolean> {
  if (!existsSync(indexPath)) return false;
  const stream = createReadStream(indexPath, "utf8");
  const rows = createInterface({input: stream, crlfDelay: Infinity});
  try {
    for await (const row of rows) {
      if (!row.includes(key)) continue;
      try { if (JSON.parse(row)?.sessionId === key) return true; }
      catch { /* a partial row is not a receipt */ }
    }
    return false;
  } finally {
    rows.close();
    stream.destroy();
  }
}

async function writeWorking(key: string, game: ArchiveGame, code: string, createdAt: number, payload: unknown): Promise<void> {
  const record = baseRecord(game, code, createdAt, payload);
  if (record.sessionId !== key) return;
  await ensureArchiveDirs();
  if (finalizations.has(key) || finalizedKeys.has(key) || existsSync(resolve(finalDir, key + ".json"))) return;
  await commitJson(resolve(workingDir, key + ".json"), record);
}

export function recordWorkingSession(game: ArchiveGame, code: string, createdAt: number, payload: unknown): void {
  captureProgression(payload);
  const key = archiveKey(game, code, matchTime(payload, createdAt));
  if (finalizedKeys.has(key) || finalizations.has(key)) return;
  latestPayloads.set(key, payload);
  if (pendingWrites.has(key)) return;
  pendingWrites.set(key, setTimeout(() => {
    pendingWrites.delete(key);
    const latest = latestPayloads.get(key);
    latestPayloads.delete(key);
    if (latest !== undefined) {
      const task = (workingWrites.get(key) ?? Promise.resolve())
        .then(() => writeWorking(key, game, code, createdAt, latest))
        .catch(error => console.error("Session archive working write failed:", error))
        .finally(() => { if (workingWrites.get(key) === task) workingWrites.delete(key); });
      workingWrites.set(key, task);
    }
  }, 250));
}

const finalizations = new Map<string, Promise<void>>();
export function finalizeSession(game: ArchiveGame, code: string, createdAt: number, status: ArchiveStatus, payload: unknown, summary: Record<string, unknown> = {}): Promise<void> {
  const key = archiveKey(game, code, matchTime(payload, createdAt));
  const pending = finalizations.get(key); if (pending) return pending;
  captureProgression(payload);
  const snapshot = sanitise(payload);
  const task = writeFinalSession(game, code, createdAt, status, snapshot, summary).finally(() => finalizations.delete(key));
  finalizations.set(key, task); return task;
}

/** Wait for final archive, upload-queue and index writes before disposing a data directory.
 * Callers must first stop accepting new session work. Propagates any pending failure.
 */
export async function flushFinalSessionWrites(): Promise<void> {
  while (finalizations.size > 0) {
    await Promise.all([...finalizations.values()]);
  }
}

async function writeFinalSession(
  game: ArchiveGame,
  code: string,
  createdAt: number,
  status: ArchiveStatus,
  payload: unknown,
  summary: Record<string, unknown> = {},
): Promise<void> {
  captureProgression(payload);
  const key = archiveKey(game, code, matchTime(payload, createdAt));
  if (finalizedKeys.has(key)) return;
  const timer = pendingWrites.get(key);
  if (timer) clearTimeout(timer);
  pendingWrites.delete(key);
  latestPayloads.delete(key);

  await workingWrites.get(key);
  await ensureArchiveDirs();
  const finalPath = resolve(finalDir, key + ".json");
  const recovering = existsSync(finalPath);
  const record = recovering ? JSON.parse(await readFile(finalPath, "utf8")) : {
    ...baseRecord(game, code, createdAt, payload),
    status,
    finalisedAt: Date.now(),
    summary: sanitise(summary),
  };
  if (recovering) {
    if (!validRecord(record, key) || record.game !== game || record.roomCode !== code) {
      throw new Error("Stored session identity could not be verified.");
    }
  } else {
    // Only this tiny marker needs scanning on boot. Never infer a completed
    // game from a working file or repeat the game outcome on a repair.
    const marker = resolve(pendingDir, key + ".pending");
    if (!existsSync(marker)) await writeFile(marker, "", {flag:"wx"});
    await commitJson(finalPath, record);
  }

  // Guilds never own game truth. Once the canonical archive is safely written,
  // project the completed normal HGR room into any matching guild history.
  try {
    if(!recovering && game!=="tic-tac-toe" && (payload as {playStyle?:unknown}|null)?.playStyle!=="couch-coop") await recordGuildSessionResult(game, code, status, payload, summary);
  } catch (error) {
    console.error("Guild session result projection failed:", error);
  }

  await projectReceipt(record, recovering);
}

type FinalRecord = ReturnType<typeof baseRecord> & {
  status: ArchiveStatus; finalisedAt: number; summary: unknown;
};
function validRecord(record: FinalRecord, key: string): boolean {
  return record?.schemaVersion === 1 && record.sessionId === key &&
    Object.hasOwn(accessGames, record.game) && typeof record.roomCode === "string" &&
    Number.isFinite(record.createdAt) && Number.isFinite(record.finalisedAt) &&
    archiveKey(record.game, record.roomCode, matchTime(record.state, record.createdAt)) === key &&
    ["completed", "forfeit-completed", "host-ended", "incomplete"].includes(record.status);
}

async function appendReceipt(row: string): Promise<void> {
  const file = await open(indexPath, "a+");
  try {
    // A crash can leave a partial line, or a complete row without its LF.
    // Preserve all previous bytes and keep the next record independently readable.
    const {size} = await file.stat();
    const tail = Buffer.alloc(1);
    if (size) await file.read(tail, 0, 1, size - 1);
    await file.appendFile((size && tail[0] !== 10 ? "\n" : "") + row + "\n", "utf8");
  } finally { await file.close(); }
}

async function projectReceipt(record: FinalRecord, recovering: boolean): Promise<void> {
  const {sessionId:key, game, roomCode:code} = record;
  const finalPath = resolve(finalDir, key + ".json");
  const workingPath = resolve(workingDir, `${key}.json`);
  if (existsSync(workingPath)) {
    try {
      await rename(workingPath, resolve(workingDir, `${key}.archived.json`));
    } catch {
      // Non-fatal: final file is canonical once written.
    }
  }

  const gameFolderId = (driveConfig.folders as Record<string, string>)[game];
  const folderId = record.status === "incomplete" ? driveConfig.folders.incomplete : (gameFolderId ?? driveConfig.rootFolderId);
  const queueTask = {
    queueVersion: 1,
    sessionId: key,
    queuedAt: Date.now(),
    status: "pending-oauth",
    sourcePath: finalPath,
    driveFolderId: folderId,
    driveIndexSpreadsheetId: driveConfig.indexSpreadsheetId,
    fileName: `${key}.json`,
  };
  const queuePath = resolve(queueDir, key + ".json");
  if (recovering && existsSync(queuePath)) {
    // Never replace a pending or delivered task on retry. A blocked path is
    // still a failure and must stay retryable, even if it exists on disk.
    const existing = JSON.parse(await readFile(queuePath, "utf8"));
    if (existing?.sessionId !== key || existing.queueVersion !== 1) {
      throw new Error("Stored upload task does not match the session.");
    }
  } else {
    await commitJson(queuePath, queueTask);
  }
  if (!recovering || !await hasReceipt(key)) await appendReceipt(JSON.stringify({
    ...sanitise(record.summary) as Record<string, unknown>,
    sessionId: key,
    game,
    roomCode: code,
    version: record.appVersion,
    createdAt: record.createdAt,
    finalisedAt: record.finalisedAt,
    status: record.status,
    localFile: finalPath,
    syncState: "queued",
  }));
  await unlink(resolve(pendingDir, key + ".pending")).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  finalizedKeys.add(key);
}

/** Run before accepting sockets. Only the canonical archive can supply a
 * result. Unreadable entries stay pending without blocking healthy games. */
export async function recoverPendingSessions() {
  const result = { repaired: 0, pending: 0 };
  if (!existsSync(pendingDir)) return result;
  const entries = await readdir(pendingDir, {withFileTypes:true});
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-z0-9_-]{1,128}\.pending$/i.test(entry.name)) continue;
    const key = entry.name.slice(0, -".pending".length);
    try {
      const path = resolve(finalDir, key + ".json");
      if (!(await lstat(path)).isFile()) { result.pending++; continue; }
      const record = JSON.parse(await readFile(path, "utf8"));
      if (!validRecord(record, key)) { result.pending++; continue; }
      await ensureArchiveDirs();
      await projectReceipt(record, true);
      result.repaired++;
    } catch { result.pending++; }
  }
  return result;
}

export async function getSessionArchiveStatus(): Promise<{ configured: boolean; pendingUploads: number }> {
  await ensureArchiveDirs();
  const queueListing = await import("node:fs/promises").then(({ readdir }) => readdir(queueDir));
  return {
    configured: true,
    pendingUploads: queueListing.filter((name) => name.endsWith(".json")).length,
  };
}
