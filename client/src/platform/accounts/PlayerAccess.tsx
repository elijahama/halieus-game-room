import { useState } from "react";
import { accessKeys, accessNames, featureNames, type PlayerLimit } from "../../../../shared/platform/playerAccess";
import type { HalieusAccountSummary } from "../../../../shared/platform/accounts";
import { accountApi } from "./api";

const groups: [string, PlayerLimit[]][] = [
  ["Room actions", ["host", "join", "watch", "couch"]],
  ["Communication", ["roomChat", "guildChat", "friends", "invites", "feedback"]],
  ["Competition and records", ["guilds", "tournaments", "history"]],
  ["Games", accessKeys.filter(key => !(key in featureNames))],
];
const basic: PlayerLimit[] = ["host", "join", "watch"];

interface Options {
  disabled: PlayerLimit[];
  onChange: (limits: PlayerLimit[]) => void;
  busy?: boolean;
}

export function AccessOptions({ disabled, onChange, busy }: Options) {
  function preset(allowed: PlayerLimit[]) {
    onChange(accessKeys.filter(key => key in featureNames && !allowed.includes(key)));
  }
  return <div className="hgr-access-options">
    <p>Turn on what this player can use. Changes apply to new actions. Players can still finish or recover a match.</p>
    <div className="hgr-access-presets">
      <button type="button" disabled={busy} onClick={() => onChange([])}>Full access</button>
      <button type="button" disabled={busy} onClick={() => preset(basic)}>Play only</button>
      <button type="button" disabled={busy} onClick={() => preset(["watch"])}>Watch only</button>
    </div>
    {groups.map(([title, keys]) => <fieldset disabled={busy} key={title}>
      <legend>{title}</legend>
      <div>{keys.map(key => {
        const allowed = !disabled.includes(key);
        return <button key={key} type="button" role="switch" aria-checked={allowed}
          onClick={() => onChange(allowed ? [...disabled, key] : disabled.filter(value => value !== key))}>
          {accessNames[key]}<span aria-hidden="true">{allowed ? "On" : "Off"}</span>
        </button>;
      })}</div>
    </fieldset>)}
    <small>Game switches cover new rooms, joining and watching. Guild tournaments also need Guilds and Mega Board. Existing game eligibility still applies.</small>
  </div>;
}

export function PlayerAccess({ player, refresh }: { player: HalieusAccountSummary; refresh: () => Promise<void> }) {
  const [original, setOriginal] = useState(player.disabledFeatures ?? []);
  const [draft, setDraft] = useState(original);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const dirty = accessKeys.some(key => draft.includes(key) !== original.includes(key));
  async function save() {
    if (!dirty || busy) return;
    setBusy(true);
    try {
      const result = await accountApi<{disabledFeatures:PlayerLimit[]}>(`/admin/accounts/${player.id}/access`, {
        method:"POST", body:JSON.stringify({disabledFeatures:draft, expected:original}),
      });
      setOriginal(result.disabledFeatures);
      setDraft(result.disabledFeatures);
      setStatus("Access saved.");
      await refresh();
    } catch (error) { setStatus(error instanceof Error ? error.message : "Could not save player access."); }
    finally { setBusy(false); }
  }
  return <details className="hgr-player-access">
    <summary>Player access · {original.length ? `${original.length} off` : "Full"}</summary>
    <AccessOptions disabled={draft} busy={busy} onChange={next=>{setDraft(next);setStatus("");}} />
    <div className="hgr-access-presets">
      <button className="button-primary" type="button" disabled={!dirty || busy} onClick={()=>void save()}>
        {busy ? "Saving…" : "Save access"}
      </button>
      <button type="button" disabled={!dirty || busy} onClick={()=>{setDraft(original);setStatus("");}}>Discard changes</button>
    </div>
    <p role="status">{status}</p>
  </details>;
}
