import { bracketRecords } from "../../../../shared/platform/fourEntrantBracket";
import type { SoloTournament } from "../../../../shared/platform/soloTournaments";
import type { HgrGuildTournament } from "../../../../shared/platform/guildTournaments";
import "./TournamentStandings.css";

type Props = {
  tournament: SoloTournament | HgrGuildTournament;
  label: (id: string) => string;
};

export function TournamentStandings({ tournament, label }: Props) {
  if (!tournament.matches.length || tournament.status === "cancelled") return null;
  const guild = "entrants" in tournament;
  const champion = guild ? tournament.championGuildId : tournament.championAccountId;
  const limit = tournament.format.endsWith("double-elimination") ? 2 : 1;
  const records = guild
    ? bracketRecords(tournament.entrants, tournament.matches.map(m => ({
        ...m, homeId: m.homeGuildId, awayId: m.awayGuildId, winnerId: m.winnerGuildId,
      })))
    : bracketRecords(tournament.entrantAccountIds, tournament.matches.map(m => ({
        ...m, homeId: m.homeAccountId, awayId: m.awayAccountId, winnerId: m.winnerAccountId,
      })));
  const count = records.reduce((total, row) => total + row.wins, 0);
  return <details className="hgr-standings">
    <summary>Standings · {count} {count === 1 ? "result" : "results"}</summary>
    <p>Seed order · {guild ? "Each settled fixture counts once, including a decider." : "Only confirmed matches count."}</p>
    <ol aria-label={guild ? "Guild standings" : "Solo standings"}>
      {records.map(({ id, wins, losses }) =>
        <li key={id} className={id === champion ? "is-champion" : undefined}>
          <strong>{label(id)}</strong>
          <span>{wins} {wins === 1 ? "win" : "wins"} · {losses} {losses === 1 ? "loss" : "losses"}</span>
          <span>{id === champion ? "Champion" : losses >= limit ? "Eliminated" : "In contention"}</span>
        </li>)}
    </ol>
  </details>;
}
