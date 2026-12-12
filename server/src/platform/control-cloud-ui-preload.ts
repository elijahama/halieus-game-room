import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";

import type { Request as ExpressRequest } from "express";
import { getAuthenticatedAccount } from "./accounts.js";
import { getHalieusDataRoot } from "./dataPaths.js";
import { loadLocalDevelopmentTimeline } from "./control-development-timeline.js";
import { validateIsolatedTaskTelemetry } from "../../../shared/platform/control-task-telemetry.js";
import { currentReleaseAvailability } from "./control-release-availability.js";
import { readOwnerRelay } from "./control-development-relay.js";

interface StoredRequest {
  requestId: string;
  action: "update" | "start" | "restart" | "close";
  taskTelemetry?: unknown;
  taskTiming?: {basis: string; remainingMs: number | null};
  state: "queued" | "running" | "succeeded" | "failed" | "rejected";
  requestedAt: string;
  updatedAt: string;
  phase: string;
  progress: number;
  reason: string | null;
  localOperationId?: string | null;
}

interface CloudStore {
  requests?: StoredRequest[];
}

const configuredRoot = getHalieusDataRoot();
const statePath = configuredRoot
  ? resolve(configuredRoot, "control-cloud", "state.json")
  : resolve(process.cwd(), "data", "control-cloud", "state.json");
const controlScriptPath = resolve(process.cwd(), "../client/dist/control/control.js");
const cloudUpdateScriptPath = resolve(process.cwd(), "../client/dist/control/cloud-update.js");

function security(response: ServerResponse): void {
  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  security(response);
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(body));
}

function hasAdmin(request: IncomingMessage): boolean {
  const account = getAuthenticatedAccount(request as unknown as ExpressRequest);
  return Boolean(account && (account.role === "owner" || account.role === "admin"));
}

function publicOperation(entry: StoredRequest | null) {
  if (!entry) return null;
  const action = ["update", "start", "restart", "close"].includes(entry.action) ? entry.action : "unknown";
  const taskTelemetry = action === "update"
    ? validateIsolatedTaskTelemetry(entry.taskTelemetry, entry.localOperationId || null) ?? undefined
    : undefined;
  const timing = entry.taskTiming;
  return {
    id: entry.requestId,
    action,
    title: action === "update" ? "Updating HGR" : action === "unknown" ? "Control action"
      : `${action[0].toUpperCase() + action.slice(1)} HGR`,
    taskTelemetry,
    taskTiming: taskTelemetry && timing?.basis === "historical"
      ? { basis: "historical", remainingMs: Number.isFinite(timing.remainingMs) ? timing.remainingMs : null }
      : undefined,
    phase: entry.phase,
    progress: entry.progress,
    state: entry.state === "queued" ? "running" : entry.state,
    startedAt: entry.requestedAt,
    updatedAt: entry.updatedAt,
    localOperationId: entry.localOperationId || null,
    reason: entry.reason,
  };
}

async function readOperationHistory(): Promise<StoredRequest[]> {
  if (!existsSync(statePath)) return [];
  const store = JSON.parse(await readFile(statePath, "utf8")) as CloudStore;
  return (Array.isArray(store.requests) ? store.requests : [])
    .slice()
    .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt))
    .slice(0, 40);
}

async function serveReleaseAvailability(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!hasAdmin(request)) {
    sendJson(response, 403, { ok: false, reason: "Owner or administrator access is required." });
    return;
  }
  try {
    const release = await currentReleaseAvailability();
    sendJson(response, 200, { ok: true, ...release });
  } catch {
    // Remote discovery must never look like a confirmed available update.
    sendJson(response, 503, { ok: false, reason: "Release availability could not be verified." });
  }
}

async function serveOperationStatus(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!hasAdmin(request)) {
    sendJson(response, 403, { ok: false, reason: "Owner or administrator access is required." });
    return;
  }
  try {
    const history = await readOperationHistory();
    sendJson(response, 200, { ok: true, operation: publicOperation(history[0] ?? null) });
  } catch (error) {
    console.error("HGR Control latest operation could not be read:", error);
    sendJson(response, 500, { ok: false, reason: "Cloud operation status is unavailable." });
  }
}

async function serveOperationHistory(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!hasAdmin(request)) {
    sendJson(response, 403, { ok: false, reason: "Owner or administrator access is required." });
    return;
  }
  try {
    const history = await readOperationHistory();
    sendJson(response, 200, {
      ok: true,
      operations: history.map((entry) => publicOperation(entry)),
    });
  } catch (error) {
    console.error("HGR Control operation history could not be read:", error);
    sendJson(response, 500, { ok: false, reason: "Cloud operation history is unavailable." });
  }
}


/**
 * Read-only development visibility for authenticated Control users.
 * GitHub is a public evidence source, not a process executor or a substitute
 * for local test receipts. Never send personal tokens or owner-PC credentials.
 */
const DEVELOPMENT_REPO = "elijahama/halieus-game-room";
const DEVELOPMENT_TTL_MS = 5 * 60_000; // Public GitHub unauthenticated API budget.
interface DevelopmentSnapshot {
  fetchedAt: string;
  pullsAvailable: boolean;
  runsAvailable: boolean;
  pulls: Array<{ number: number; title: string; state: string; updatedAt: string; branch: string }>;
  runs: Array<{ id: number; name: string; status: string; conclusion: string | null; branch: string; updatedAt: string }>;
}
let developmentCache: { timestamp: number; snapshot: DevelopmentSnapshot } | null = null;
let developmentRequest: Promise<DevelopmentSnapshot> | null = null;

async function githubPublicJson(path: string): Promise<unknown> {
  const response = await fetch(`https://api.github.com/repos/${DEVELOPMENT_REPO}/${path}`, {
    headers: {
      "Accept": "application/vnd.github+json",
      "User-Agent": "Halieus-Game-Room-Control-ReadOnly",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`GitHub response ${response.status}`);
  return response.json();
}

async function fetchDevelopmentSnapshot(): Promise<DevelopmentSnapshot> {
  const [pullResult, runResult] = await Promise.allSettled([
    githubPublicJson("pulls?state=all&sort=updated&direction=desc&per_page=100"),
    githubPublicJson("actions/runs?per_page=20"),
  ]);
  const rawPulls = pullResult.status === "fulfilled" && Array.isArray(pullResult.value)
    ? pullResult.value : null;
  const runData = runResult.status === "fulfilled" && runResult.value && typeof runResult.value === "object"
    ? runResult.value as { workflow_runs?: unknown } : null;
  const rawRuns = Array.isArray(runData?.workflow_runs) ? runData.workflow_runs : null;
  // Only bounded, known public metadata leaves this endpoint; no arbitrary API
  // URLs, token fields, PR bodies, logs or untrusted HTML are returned.
  const pulls = (rawPulls ?? []).filter((item): item is Record<string, unknown> =>
    Boolean(item && typeof item === "object")).map(item => {
      const number = Number(item.number);
      const state = item.merged_at ? "merged" : item.state === "closed" ? "closed"
        : item.draft === true ? "draft" : "open";
      const head = item.head && typeof item.head === "object"
        ? item.head as { ref?: unknown } : null;
      return {
        number, state, title: String(item.title ?? "").slice(0, 160),
        updatedAt: String(item.updated_at ?? ""), branch: String(head?.ref ?? "").slice(0, 120),
      };
    }).filter(item => Number.isSafeInteger(item.number) && item.number > 0)
      .filter((item, index) => index < 60);
  const runs = (rawRuns ?? []).filter((item): item is Record<string, unknown> =>
    Boolean(item && typeof item === "object")).map(item => ({
      id: Number(item.id), name: String(item.name ?? "Workflow").slice(0, 120),
      status: String(item.status ?? "unknown").slice(0, 40),
      conclusion: item.conclusion == null ? null : String(item.conclusion).slice(0, 40),
      branch: String(item.head_branch ?? "").slice(0, 120),
      updatedAt: String(item.updated_at ?? ""),
    })).filter(item => Number.isSafeInteger(item.id) && item.id > 0).slice(0, 15);
  return {
    fetchedAt: new Date().toISOString(),
    pullsAvailable: rawPulls !== null, runsAvailable: rawRuns !== null,
    pulls, runs,
  };
}

async function serveDevelopmentStatus(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!hasAdmin(request)) {
    sendJson(response, 403, { ok: false, reason: "Owner or administrator access is required." });
    return;
  }
  const now = Date.now();
  if (developmentCache && now - developmentCache.timestamp < DEVELOPMENT_TTL_MS) {
    sendJson(response, 200, { ok: true, stale: false, ...developmentCache.snapshot });
    return;
  }
  if (!developmentRequest) {
    developmentRequest = fetchDevelopmentSnapshot().then(snapshot => {
      // Cache only at least one successful source. Do not confuse unavailable
      // GitHub with an empty queue of completed projects.
      if (snapshot.pullsAvailable || snapshot.runsAvailable)
        developmentCache = { timestamp: Date.now(), snapshot };
      return snapshot;
    }).finally(() => { developmentRequest = null; });
  }
  try {
    const snapshot = await developmentRequest;
    if (!snapshot.pullsAvailable && !snapshot.runsAvailable) {
      if (developmentCache) {
        sendJson(response, 200, { ok: true, stale: true, ...developmentCache.snapshot });
      } else {
        sendJson(response, 503, { ok: false, reason: "GitHub development status is unavailable." });
      }
      return;
    }
    sendJson(response, 200, { ok: true, stale: false, ...snapshot });
  } catch {
    if (developmentCache) sendJson(response, 200, { ok: true, stale: true, ...developmentCache.snapshot });
    else sendJson(response, 503, { ok: false, reason: "GitHub development status is unavailable." });
  }
}

async function serveLocalDevelopmentTimeline(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const account = getAuthenticatedAccount(request as unknown as ExpressRequest);
  // Private prompt and receipt metadata require an owner session, not simply admin access.
  if (!account || account.role !== "owner") {
    sendJson(response, 403, { ok: false, reason: "Owner access is required." });
    return;
  }
  try {
    const local = loadLocalDevelopmentTimeline();
    if (local.source !== "unavailable") {
      sendJson(response, 200, { ...local, transport: "on-machine", stale: false, lastReceivedAt: null });
      return;
    }
    const remote = await readOwnerRelay();
    if (remote.state === "unavailable" || !remote.snapshot) {
      sendJson(response, 200, { ...local, transport: "disconnected", stale: true, lastReceivedAt: null });
      return;
    }
    sendJson(response, 200, {
      ok: true,
      transport: "cloud-relay",
      source: remote.state === "stale" ? "stale" : remote.snapshot.source,
      stale: remote.state === "stale",
      checkedAt: new Date().toISOString(),
      lastReceivedAt: remote.lastReceivedAt,
      latestAt: remote.snapshot.latestAt,
      events: remote.snapshot.events,
      note: remote.state === "stale"
        ? "Last-known owner PC evidence. Sync is stale and must not be treated as live activity."
        : "Recent approved owner-PC snapshot. This is historical metadata, not an agent heartbeat.",
    });
  } catch {
    // No local paths, raw input or stack traces may escape to the client.
    sendJson(response, 503, { ok: false, reason: "Local development history is unavailable." });
  }
}

async function serveCombinedControlScript(response: ServerResponse): Promise<void> {
  try {
    const [base, cloud] = await Promise.all([
      readFile(controlScriptPath, "utf8"),
      readFile(cloudUpdateScriptPath, "utf8"),
    ]);
    security(response);
    response.statusCode = 200;
    response.setHeader("Content-Type", "text/javascript; charset=utf-8");
    response.end(`${base}\n\n/* HGR 4.5.4.9 Control operation diagnostics */\n${cloud}\n`);
  } catch (error) {
    console.error("HGR Control combined script could not be served:", error);
    sendJson(response, 500, { ok: false, reason: "HGR Control client script is unavailable." });
  }
}

function wrapListener(listener: RequestListener): RequestListener {
  return (request, response) => {
    const path = (() => {
      try { return new URL(request.url || "/", "http://hgr-control.invalid").pathname; }
      catch { return ""; }
    })();
    if (request.method === "GET" && path === "/control/development-timeline") {
      void serveLocalDevelopmentTimeline(request, response);
      return;
    }
    if (request.method === "GET" && path === "/control/release-availability") {
      void serveReleaseAvailability(request, response);
      return;
    }
    if (request.method === "GET" && path === "/control/development-status") {
      void serveDevelopmentStatus(request, response);
      return;
    }
    if (request.method === "GET" && path === "/control/operation-status") {
      void serveOperationStatus(request, response);
      return;
    }
    if (request.method === "GET" && path === "/control/operation-history") {
      void serveOperationHistory(request, response);
      return;
    }
    if (request.method === "GET" && path === "/control/control.js") {
      void serveCombinedControlScript(response);
      return;
    }
    listener(request, response);
  };
}

const require = createRequire(import.meta.url);
const httpModule = require("node:http") as typeof import("node:http");
const originalCreateServer = httpModule.createServer.bind(httpModule);
(httpModule as unknown as { createServer: (...args: unknown[]) => unknown }).createServer = (...args: unknown[]) => {
  const listenerIndex = typeof args[0] === "function" ? 0 : typeof args[1] === "function" ? 1 : -1;
  if (listenerIndex >= 0) args[listenerIndex] = wrapListener(args[listenerIndex] as RequestListener);
  return (originalCreateServer as (...values: unknown[]) => unknown)(...args);
};
syncBuiltinESMExports();
