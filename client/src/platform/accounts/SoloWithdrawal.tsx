import { useState } from "react";
import { accountApi } from "./api";

type Entry = { id: string; name: string };
const path = "/accounts/solo-registrations";

export function SoloWithdrawal({ accountId }: { accountId: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function check(withdraw?: Entry) {
    if (busy) return;
    if (withdraw && !window.confirm("Withdraw from " + withdraw.name + "? You may need permission to rejoin.")) return;
    setBusy(true);
    setMessage("");
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 10000);
    try {
      if (withdraw) {
        const result = await accountApi<{ok: boolean}>(path + "/" + encodeURIComponent(withdraw.id) + "/withdraw", {
          method: "POST", body: JSON.stringify({expectedAccountId: accountId}), signal: abort.signal,
        });
        if (!result?.ok) throw new Error("Check your entries again to confirm the result.");
        setEntries(current => current.filter(entry => entry.id !== withdraw.id));
        setMessage("Withdrawn from " + withdraw.name + ".");
      } else {
        const data = await accountApi<{ registrations: Entry[] }>(path, { cache: "no-store", signal: abort.signal,
          headers: { "X-HGR-Expected-Account": accountId } });
        if (!Array.isArray(data?.registrations)) throw new Error("Solo registration is unavailable.");
        setEntries(data.registrations);
        setMessage(data.registrations.length ? "You can withdraw before the bracket is seeded." : "No open Solo entries to withdraw.");
      }
    } catch (error) {
      setEntries([]);
      setMessage(abort.signal.aborted ? "Check your entries again to confirm the result."
        : error instanceof Error ? error.message : "Could not check your entries.");
    } finally {
      window.clearTimeout(timeout);
      setBusy(false);
    }
  }

  return <div className="hgr-solo-withdrawal" aria-busy={busy}>
    <button type="button" className="button-outline" disabled={busy} onClick={() => void check()}>
      {busy ? "Checking…" : "Check my Solo entries"}
    </button>
    <p role="status">{message}</p>
    {entries.map(entry => <p key={entry.id}>
      <button type="button" className="button-outline" disabled={busy} onClick={() => void check(entry)}>
        Withdraw from {entry.name}
      </button>
    </p>)}
  </div>;
}
