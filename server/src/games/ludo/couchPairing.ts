import { randomBytes } from "node:crypto";
import { getProgressionSocketIdentity } from "../../platform/progression.js";
import { createLudoCouchEngine } from "./handlers.js";

type Seat = { socketId: string; accountId: string; name: string };
type Invitation = { size: number; expiresAt: number; seats: Seat[] };
type Engine = NonNullable<ReturnType<typeof createLudoCouchEngine>>;
type Policy = {
  // All callbacks are synchronous and server-owned. Include maintenance,
  // account state, other pending invitations and unfinished-game reservations.
  available: (accountId: string) => boolean;
  displayName: (accountId: string) => string | null;
  codeInUse: (code: string) => boolean;
  // Atomically reserve all seats and retain the engine, or reserve none.
  bind: (engine: Engine, accountIds: readonly string[]) => boolean;
  now?: () => number;
};

/**
 * Private pairing boundary for the isolated Ludo pilot. No public registration.
 * Only server socket IDs enter this API. A future transport must apply the
 * shared account/source rate limits and expose only the host response.
 */
export function createLudoCouchPairing(policy: Policy) {
  const now = policy.now ?? Date.now;
  const pending = new Map<string, Invitation>();

  function prune() {
    const time = now();
    for (const [code, invite] of pending) {
      if (invite.expiresAt <= time) pending.delete(code);
    }
  }
  function seat(socketId: string): Seat | null {
    const identity = getProgressionSocketIdentity(socketId);
    if (!identity || identity.beta || !identity.accountId || !policy.available(identity.accountId)) return null;
    const name = policy.displayName(identity.accountId)?.trim();
    return name ? { socketId, accountId: identity.accountId, name } : null;
  }
  function alreadyInvited(id: string) {
    return [...pending.values()].some(invite => invite.seats.some(player => player.accountId === id));
  }
  function create(socketId: string, size: number, mode: string) {
    prune();
    if (mode !== "casual" || ![2,3,4].includes(size) || pending.size >= 256) return null;
    const host = seat(socketId);
    if (!host || alreadyInvited(host.accountId)) return null;
    for (let i = 0; i < 8; i++) {
      const code = randomBytes(5).toString("hex").toUpperCase();
      if (pending.has(code) || policy.codeInUse(code)) continue;
      const expiresAt = now() + 300_000;
      pending.set(code, { size, expiresAt, seats: [host] });
      return { code, size, expiresAt };
    }
    return null;
  }
  function request(socketId: string, code: string, size: number) {
    prune();
    const invite = pending.get(code);
    if (!invite || invite.size !== size) return false;
    const guest = seat(socketId);
    if (!guest || guest.accountId === invite.seats[0].accountId) return false;
    // A network retry must not consume a second seat or transfer consent.
    if (invite.seats.some(p => p.accountId === guest.accountId && p.socketId === socketId)) return true;
    if (invite.seats.length >= invite.size || alreadyInvited(guest.accountId)) return false;
    invite.seats.push(guest);
    return true;
  }
  function owned(socketId: string, code: string) {
    prune();
    const invite = pending.get(code);
    if (!invite || invite.seats[0].socketId !== socketId ||
        invite.seats[0].accountId !== seat(socketId)?.accountId) return null;
    return invite;
  }
  function inspect(socketId: string, code: string) {
    const invite = owned(socketId, code);
    return invite ? {
      size: invite.size, expiresAt: invite.expiresAt,
      guests: invite.seats.slice(1).map(guest => guest.name)
    } : null;
  }
  function cancel(socketId: string, code: string) {
    prune();
    const identity = getProgressionSocketIdentity(socketId);
    if (!identity || identity.beta || !pending.get(code)?.seats.some(p => p.accountId === identity.accountId)) return false;
    // Replacing a withdrawn player would change a roster the host saw.
    return pending.delete(code);
  }
  function approve(socketId: string, code: string) {
    const invite = owned(socketId, code);
    if (!invite || invite.seats.length !== invite.size) return null;
    pending.delete(code);
    // Burn before binding. Reject a signed-out, renamed, Beta or newly busy
    // guest, even if the request was genuine when it arrived.
    for (const requested of invite.seats) {
      const current = seat(requested.socketId);
      if (!current || current.accountId !== requested.accountId || current.name !== requested.name) return null;
    }
    const engine = createLudoCouchEngine(socketId, invite.seats, policy.available);
    const accountIds = Object.freeze(invite.seats.map(p => p.accountId));
    if (!engine || policy.bind(engine, accountIds) !== true) return null;
    return { state: engine.snapshot(), reconnectToken: engine.recoveryToken };
  }
  return { create, request, inspect, approve, cancel };
}
