// Dispatch is deliberately short lived. A bridge that reconnects later
// needs a new confirmation, even if it polls before the next status read.
export const CONTROL_CONFIRMATION_MS = 30_000;
interface TrackedUpdate {
  requestedAt?: string;
  action?: string;
  state: string;
  updatedAt: string;
  phase: string;
  reason: string | null;
}

// Update remains bounded by its 50-minute finalizer. The shorter Windows
// lifecycle actions have a separate conservative three-minute receipt window.
// This only marks an unconfirmed receipt; it NEVER stops or repeats an action.
export function expireUnreportedUpdates(operations: TrackedUpdate[], now: number): boolean {
  let expired = false;
  for (const operation of operations) {
    if (operation.state === "queued" && ["update", "start", "restart", "close"].includes(operation.action || "")) {
      const requested = Date.parse(operation.requestedAt || "");
      if (Number.isFinite(requested) && requested <= now && now - requested < CONTROL_CONFIRMATION_MS) continue;
      operation.state = "rejected";
      operation.phase = "Confirmation expired before dispatch";
      operation.reason = "Nothing was sent to the owner PC. Confirm again when the bridge is connected.";
      operation.updatedAt = new Date(now).toISOString();
      expired = true;
      continue;
    }
    if (operation.state !== "running") continue;
    const lastReport = Date.parse(operation.updatedAt);
    const lifecycle = ["start", "restart", "close"].includes(operation.action || "");
    const expiry = lifecycle ? 3 * 60_000 : 55 * 60_000;
    if (!Number.isFinite(lastReport) || now - lastReport < expiry) continue;
    expired = true;
    operation.state = "failed";
    operation.phase = lifecycle ? "Remote action completion not confirmed" : "Update completion not confirmed";
    operation.reason = lifecycle
      ? "The owner-PC bridge did not confirm this action. Inspect the local Control audit before retrying; the command may have run. It was not repeated."
      : "The owner-PC bridge stopped reporting this update. Completion could not be confirmed. Check the owner PC before retrying; this does not stop an updater still running there.";
    operation.updatedAt = new Date(now).toISOString();
  }
  return expired;
}
