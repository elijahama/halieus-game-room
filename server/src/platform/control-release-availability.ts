import { APP_VERSION } from "../../../shared/version.js";
import { RELEASE_FINGERPRINT } from "../../../shared/release.js";

const REPO = "elijahama/halieus-game-room";
const RELEASE_URL = "https://raw.githubusercontent.com/" + REPO + "/main/RELEASE.json";
export const RELEASE_AVAILABILITY_TTL_MS = 5 * 60_000;

export type ReleaseAvailabilityStatus = "available" | "current" | "unverified";
export interface ReleaseAvailability {
  status: ReleaseAvailabilityStatus;
  installedVersion: string;
  installedFingerprint: string;
  candidateVersion: string | null;
  candidateFingerprint: string | null;
  checkedAt: string;
  source: "merged-main";
}

function parts(version: string): number[] | null {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)([a-z])?$/.exec(version);
  if (!match) return null;
  const numbers = match.slice(1, 4).map(Number);
  if (!numbers.every(n => Number.isSafeInteger(n) && n <= 99999)) return null;
  // HGR lettered hotfixes follow their numeric base, before the next patch.
  return [...numbers, match[4] ? match[4].charCodeAt(0) - 96 : 0];
}

export function newerRelease(candidate: string, installed: string): boolean {
  const left = parts(candidate);
  const right = parts(installed);
  if (!left || !right) return false;
  for (let i = 0; i < 4; i++) {
    if (left[i] !== right[i]) return left[i] > right[i];
  }
  return false;
}

/** Public GitHub release identity is data, never an update command. */
export function classifyRelease(
  data: unknown,
  installedVersion = APP_VERSION,
  installedFingerprint = RELEASE_FINGERPRINT,
  now = new Date().toISOString(),
): ReleaseAvailability {
  const base: ReleaseAvailability = {
    status: "unverified", installedVersion, installedFingerprint,
    candidateVersion: null, candidateFingerprint: null,
    checkedAt: now, source: "merged-main",
  };
  if (!data || typeof data !== "object" || Array.isArray(data)) return base;
  const value = data as Record<string, unknown>;
  if (value.product !== "Halieus Game Room" ||
      typeof value.version !== "string" || !parts(value.version) ||
      typeof value.fingerprint !== "string" ||
      typeof value.sourceHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.sourceHash) ||
      value.fingerprint !== "hgr-" + value.version + "-" + value.sourceHash.slice(0, 16) ||
      value.algorithm !== "sha256" ||
      !Number.isSafeInteger(value.integrityFileCount) || (value.integrityFileCount as number) < 1) {
    return base;
  }
  base.candidateVersion = value.version;
  base.candidateFingerprint = value.fingerprint;
  if (newerRelease(value.version, installedVersion)) base.status = "available";
  else if (value.version === installedVersion && value.fingerprint === installedFingerprint)
    base.status = "current";
  // A same-version fingerprint mismatch or an older main release is NOT
  // silently promoted to "update available": it requires release audit.
  return base;
}

// A well-formed manifest alone is not a packaging greenlight. Confirm the
// pinned canonical commit and successful release-identity run before notifying.
async function readPinnedRelease(fetcher: typeof fetch, expected?: ReleaseAvailability): Promise<ReleaseAvailability> {
  const unverified: ReleaseAvailability = expected
    ? { ...expected, status: "unverified" } : classifyRelease(null);
  const api = "https://api.github.com/repos/" + REPO;
  async function json(url: string): Promise<any> {
    const response = await fetcher(url, {
      headers: { Accept: "application/json", "User-Agent": "HGR-Control-release-notice", "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(8000), redirect: "error",
    });
    if (!response.ok) throw new Error("Packaging evidence unavailable");
    return response.json();
  }
  try {
    const head = await json(api + "/commits/main");
    const sha = head?.sha;
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) return unverified;
    const pinned = classifyRelease(await json("https://raw.githubusercontent.com/" + REPO + "/" + sha + "/RELEASE.json"),
      expected?.installedVersion, expected?.installedFingerprint);
    if (expected && (pinned.candidateVersion !== expected.candidateVersion ||
        pinned.candidateFingerprint !== expected.candidateFingerprint)) return unverified;
    if (pinned.status !== "available") return pinned;
    // The identity workflow may generate one final commit or leave an already
    // current manifest untouched. Require a successful run for the exact source.
    const parent = head?.parents?.[0]?.sha;
    const source = head?.commit?.message === "chore: refresh HGR release identity" &&
      head?.parents?.length === 1 && typeof parent === "string" && /^[a-f0-9]{40}$/.test(parent) ? parent : sha;
    const runs = await json(api + "/actions/workflows/release-identity.yml/runs?branch=main&head_sha=" + source + "&per_page=10");
    const run = runs?.workflow_runs?.find((item: any) =>
      item?.head_sha === source && item?.head_branch === "main" &&
      item?.path === ".github/workflows/release-identity.yml");
    const packaged = run && run.status === "completed" && run.conclusion === "success" &&
      (run.event === "push" || run.event === "workflow_dispatch") &&
      run.repository?.full_name === REPO && run.head_repository?.full_name === REPO;
    return packaged ? pinned : unverified;
  } catch { return unverified; }
}

export async function verifyPackagedRelease(candidate: ReleaseAvailability, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (candidate.status !== "available" || !candidate.candidateFingerprint) return false;
  return (await readPinnedRelease(fetcher, candidate)).status === "available";
}

async function discoverRelease(fetcher: typeof fetch, fresh: boolean): Promise<ReleaseAvailability> {
  // On a signed completion wake the raw branch alias can still point to the
  // previous release. Resolve main independently and read only the pinned SHA.
  if (fresh) return readPinnedRelease(fetcher);
  // Keep the inexpensive raw manifest probe for routine five-minute polls.
  const response = await fetcher(RELEASE_URL, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Merged GitHub release not available.");
  const data = classifyRelease(await response.json());
  return data.status === "available" ? readPinnedRelease(fetcher, data) : data;
}

let cached: { at: number; data: ReleaseAvailability } | null = null;
let pending: Promise<ReleaseAvailability> | null = null;

export async function currentReleaseAvailability(
  fetcher: typeof fetch = fetch,
  now = Date.now(),
  fresh = false,
): Promise<ReleaseAvailability> {
  // A completion event must not reuse a pre-completion cached or in-flight result.
  if (fresh && pending) { try { await pending; } catch { /* retry with fresh evidence */ } }
  if (!fresh && cached && now - cached.at < RELEASE_AVAILABILITY_TTL_MS) return cached.data;
  if (fresh) cached = null;
  if (!pending) {
    pending = (async () => {
      const data = await discoverRelease(fetcher, fresh);
      if (data.status !== "unverified") cached = { at: Date.now(), data };
      return data;
    })().finally(() => { pending = null; });
  }
  return pending;
}
