import { useEffect, useRef, useState } from "react";
import type { HalieusAccountSummary } from "../../../../shared/platform/accounts";
import type { HalieusGuildDetail, HalieusGuildSummary } from "../../../../shared/platform/guilds";
import type { HalieusLiveRoomSummary } from "../../../../shared/platform/live-games";
import { accountApi } from "../accounts/api";
import { GuildFixturesPanel } from "./GuildFixturesPanel";
import { SoloTournamentPanel } from "./SoloTournamentPanel";
import "./TournamentHub.css";

type TournamentFormat = "solo" | "guild";

interface TournamentHubProps {
  account: HalieusAccountSummary;
  soloAvailable: boolean;
  liveRooms: HalieusLiveRoomSummary[];
  onCreateRoom: () => void;
  onOpenLiveRoom: (room: HalieusLiveRoomSummary, intent: "join" | "watch") => void;
  onOpenGuilds: () => void;
}

/** Tournament Mode is a first-class platform destination, independent from
 * Guild management. Backend-authorised Solo and Guild workflows retain their
 * existing server-owned eligibility, room binding and verified result rules. */
export function TournamentHub({
  account, soloAvailable, liveRooms, onCreateRoom,
  onOpenLiveRoom, onOpenGuilds,
}: TournamentHubProps) {
  const [choice, setFormat] = useState<TournamentFormat>("solo");
  const guildOff = !!account.disabledFeatures?.includes("guilds");
  const format = guildOff ? "solo" : choice;
  useEffect(() => {
    if (guildOff && choice === "guild") {
      setFormat("solo");
      soloButton.current?.focus();
    }
  }, [guildOff, choice]);
  const soloButton = useRef<HTMLButtonElement>(null);
  const guildButton = useRef<HTMLButtonElement>(null);
  const [guilds, setGuilds] = useState<HalieusGuildSummary[] | null>(null);
  const [selectedGuildId, setSelectedGuildId] = useState("");
  const [selectedGuild, setSelectedGuild] = useState<HalieusGuildDetail | null>(null);
  const loadingGuilds = guilds === null;
  const hasMembership = guilds?.some(guild => guild.id === selectedGuildId);
  const [guildError, setGuildError] = useState("");
  const [revision, setRevision] = useState(0);

  const loadingDetail = hasMembership && !guildError && selectedGuild?.id !== selectedGuildId;

  // Load Guild data only when that format is opened. A Solo entrant does not
  // require Guild membership and must not be blocked by its API.
  useEffect(() => {
    if (format !== "guild") {
      setGuilds(null);
      setSelectedGuildId("");
      setGuildError("");
      return;
    }
    const controller = new AbortController();
    setGuildError("");
    void accountApi<{ ok: true; guilds: HalieusGuildSummary[] }>("/guilds", {
      cache: "no-store", signal: controller.signal,
    }).then((data) => {
      if (controller.signal.aborted) return;
      setGuilds(data.guilds);
      setSelectedGuildId((old) =>
        data.guilds.some((guild) => guild.id === old)
          ? old : data.guilds[0]?.id ?? "");
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setGuilds([]);
        setSelectedGuild(null);
        setSelectedGuildId("");
        setGuildError(error instanceof Error ? error.message : "Could not load Guilds.");
      }
    });
    return () => controller.abort();
  }, [account.id, format, revision]);

  useEffect(() => {
    if (format !== "guild" || !hasMembership) {
      setSelectedGuild(null);
      return;
    }
    const controller = new AbortController();
    setSelectedGuild(null);
    setGuildError("");
    void accountApi<{ ok: true; guild: HalieusGuildDetail }>(
      `/guilds/${encodeURIComponent(selectedGuildId)}`,
      {cache: "no-store", signal: controller.signal},
    ).then((data) => {
      if (!controller.signal.aborted) {
        if (data.guild?.id !== selectedGuildId) throw new Error("Guild details changed. Refresh your Guilds.");
        setSelectedGuild(data.guild);
        setGuildError("");
      }
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setSelectedGuild(null);
        setGuildError(error instanceof Error ? error.message : "Could not load Guild details.");
      }
    });
    return () => controller.abort();
  }, [account.id, format, selectedGuildId, hasMembership]);

  return (
    <section className="hgr-tournament-hub" aria-label="Tournament Mode">
      <header className="hgr-tournament-heading">
        <div>
          <p>MEGA BOARD · COMPETITIVE</p>
          <h1>Tournament Mode</h1>
          <span>Play for yourself or represent your Guild. Tournament results stay separate from Ranked play.</span>
        </div>
      </header>

      <div className="hgr-tournament-format-tabs" role="group" aria-label="Tournament format"
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const solo = event.key === "Home" || (event.key !== "End" && event.target === guildButton.current);
            const next = (solo ? soloButton : guildButton).current;
            next?.focus();
            next?.click();
          }
        }}>
        <button ref={soloButton} type="button" aria-pressed={format === "solo"}
          className={format === "solo" ? "is-active" : ""}
          onClick={() => setFormat("solo")}>
          <strong>Solo</strong>
          <small>Four players</small>
        </button>
        <button ref={guildButton} disabled={guildOff} type="button" aria-pressed={format === "guild"}
          className={format === "guild" ? "is-active" : ""}
          onClick={() => setFormat("guild")}>
          <strong>Guild</strong>
          <small>{guildOff ? "Guild access is off" : "Two boards per fixture"}</small>
        </button>
      </div>

      <div className="hgr-tournament-format-panel" aria-label={format === "solo" ? "Solo tournament format" : "Guild tournament format"}>
        {format === "solo" && (soloAvailable
          ? <SoloTournamentPanel account={account} onCreateRoom={onCreateRoom}
              liveRooms={liveRooms} onOpenRoom={onOpenLiveRoom} onOpenGuilds={() => { setFormat("guild"); guildButton.current?.focus(); }} />
          : <section className="hgr-tournament-unavailable">
              <h2>Solo tournaments</h2>
              <p>Solo tournament registration is not enabled on this server yet. This is a separate format; you don't need to join a Guild to compete when it opens.</p>
              {!guildOff && <p>Guild fixtures remain available through the Guild format above.</p>}
            </section>)}

        {format === "guild" && (
          <section className="hgr-tournament-guild" aria-label="Guild tournament fixtures">
            <header>
              <div>
                <h2>Guild tournaments</h2>
                <p>Choose a Guild you belong to, then manage its verified Mega Board fixtures here.</p>
              </div>
              <button type="button" className="button-outline"
                onClick={() => { setGuilds(null); setGuildError(""); setRevision(value => value + 1); }}
                disabled={loadingGuilds || loadingDetail}>Refresh Guilds</button>
            </header>
            {guildError && <p role="alert" className="hgr-tournament-error">{guildError}</p>}
            {loadingGuilds && <p role="status">Loading your Guilds…</p>}
            {guilds?.length === 0 && !guildError && (
              <div className="hgr-tournament-unavailable">
                <h3>No Guild membership yet</h3>
                <p>You can access Tournament Mode without a Guild. To enter a Guild fixture, first join or create one.</p>
                <button type="button" className="button-outline" onClick={onOpenGuilds}>Open Guilds</button>
              </div>
            )}
            {guilds && guilds.length > 0 && (
              <label className="hgr-tournament-guild-select">
                <span>Your Guild</span>
                <select value={selectedGuildId} onChange={(event) => setSelectedGuildId(event.target.value)}>
                  {guilds.map((guild) =>
                    <option key={guild.id} value={guild.id}>{guild.name}</option>)}
                </select>
              </label>
            )}
            {loadingDetail && <p role="status">Loading this Guild's fixtures…</p>}
            {hasMembership && selectedGuild && !loadingDetail && selectedGuild.id === selectedGuildId && (
              <GuildFixturesPanel key={selectedGuild.id} account={account}
                guild={selectedGuild} liveRooms={liveRooms} onOpenLiveRoom={onOpenLiveRoom} />
            )}
          </section>
        )}
      </div>
    </section>
  );
}
