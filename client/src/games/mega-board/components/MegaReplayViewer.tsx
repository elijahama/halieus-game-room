import { useEffect, useMemo, useRef, useState } from "react";
import type { GameActivityEntry } from "../../../../../shared/games/mega-board/game-state";
import type { MegaReplayFrame } from "../../../../../shared/games/mega-board/replay";
import { BOARD_SPACES, getBoardSpace } from "../../../../../shared/games/mega-board/board";
import { buildMegaMoveTranscript, formatMegaMoveRows } from "../utils/moveNotation";

const highlightKinds = new Set(["purchase", "auction", "trade", "debt", "building", "mortgage", "jail", "mega"]);

interface ReplayViewerProps {
  frames: MegaReplayFrame[];
  activity: GameActivityEntry[];
  roomCode: string;
}

export function MegaReplayViewer({ frames, activity, roomCode }: ReplayViewerProps) {
  const [index, setIndex] = useState(() => Math.max(0, frames.length - 1));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [copyStatus, setCopyStatus] = useState("");
  const [showAllMoves, setShowAllMoves] = useState(false);
  const rows = useMemo(() => formatMegaMoveRows(activity, frames.at(-1)?.players ?? []), [activity, frames]);
  const visibleRows = showAllMoves ? rows : rows.slice(-200);
  const frameIndexByActivityId = useMemo(() => {
    const ids = new Map<string, number>();
    for (let position = 0; position < frames.length; position += 1) {
      const activityId = frames[position].lastActivityId;
      if (activityId) ids.set(activityId, position);
    }
    return ids;
  }, [frames]);
  const moveList = useRef<HTMLOListElement>(null);
  const turns = useMemo(() => {
    const first = new Map<number, number>();
    frames.forEach((frame, i) => { if (!first.has(frame.turn)) first.set(frame.turn, i); });
    return first;
  }, [frames]);
  const highlights = useMemo(() => rows.flatMap(row => {
    const target = frameIndexByActivityId.get(row.id);
    if (target === undefined || !highlightKinds.has(row.kind)) return [];
    return [{ id: row.id, target, label: `T${row.turn} · ${row.kind} · ${row.description}` }];
  }), [rows, frameIndexByActivityId]);
  const availableIndex = Math.min(index, Math.max(0, frames.length - 1));
  const frame = frames[availableIndex];

  useEffect(() => {
    if (!playing) return;
    if (availableIndex >= frames.length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setIndex(availableIndex + 1), 1100 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, availableIndex, frames.length, speed]);

  // Scroll only the ledger. Playback must never move the whole page.
  useEffect(() => {
    const list = moveList.current;
    const current = list?.querySelector('[aria-current="step"]');
    if (!list || !current) return;
    const area = list.getBoundingClientRect(), row = current.getBoundingClientRect();
    if (row.top < area.top || row.bottom > area.bottom) {
      list.scrollTop += row.top - area.top - (area.height - row.height) / 2;
    }
  }, [availableIndex, showAllMoves]);

  function seek(target: number) {
    if (!Number.isInteger(target) || !frames[target]) return;
    setPlaying(false);
    setIndex(target);
  }

  // Activity entries and replay frames share a server activity ID. Only offer
  // navigation for an exact retained checkpoint; older actions remain copyable.
  const frameForMove = (entry: GameActivityEntry): number =>
    frameIndexByActivityId.get(entry.id) ?? -1;

  const transcript = () =>
    buildMegaMoveTranscript(roomCode, activity, frames.at(-1)?.players ?? []);

  const copyMoves = async () => {
    try {
      await navigator.clipboard.writeText(transcript());
      setCopyStatus("Move list copied. Paste it into a message or document.");
    } catch {
      setCopyStatus("Clipboard unavailable. Use Download moves to share a text file.");
    }
  };

  const downloadMoves = () => {
    const blob = new Blob(["\uFEFF", transcript()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `mega-board-${roomCode}-moves.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <div className="mega-replay-viewer" aria-label="Read-only Mega Board replay and move notation">
    <div className="mega-replay-heading">
      <strong>Move-by-move record</strong>
      <small>{rows.length} recorded actions · {frames.length} replay checkpoints</small>
    </div>
    <div className="mega-replay-controls">
      <button type="button" disabled={!rows.length} onClick={() => void copyMoves()}>Copy move list</button>
      <button type="button" disabled={!rows.length} onClick={downloadMoves}>Download moves .txt</button>
    </div>
    {copyStatus && <p role="status">{copyStatus}</p>}
    <ol ref={moveList} className="mega-replay-move-list" aria-label="Recorded moves and actions">
      {rows.length === 0 && <li>No actions have been recorded yet.</li>}
      {visibleRows.map(row => {
        const activityEntry = activity[row.number - 1];
        const matchingFrame = activityEntry ? frameForMove(activityEntry) : -1;
        const selected = matchingFrame === availableIndex && matchingFrame >= 0;
        return <li key={row.id}>
          <button type="button" disabled={matchingFrame < 0} aria-current={selected ? "step" : undefined}
            title={matchingFrame < 0 ? "Not available in the retained replay checkpoints" : "Jump to recorded board checkpoint"}
            onClick={() => seek(matchingFrame)}>
            <span className="mega-move-number">{String(row.number).padStart(3, "0")}.</span>
            <span className="mega-move-kind">T{row.turn} · {row.kind.toUpperCase()}</span>
            <span>{row.actor}: {row.description}</span>
          </button>
        </li>;
      })}
    </ol>
    {rows.length > 200 && (
      <button type="button" className="mega-replay-show-all" onClick={() => setShowAllMoves(value => !value)}>
        {showAllMoves ? "Show latest 200 moves" : `Show all ${rows.length} recorded moves`}
      </button>
    )}
    {frame ? <>
      <div className="mega-replay-heading">
        <strong>Turn {frame.turn} · {frame.players.find(player => player.id === frame.activePlayerId)?.name ?? "Match"} · {frame.phase.replaceAll("-", " ")}</strong>
        <small>{new Date(frame.at).toLocaleString("en-GB")}</small>
      </div>
      <div className="mega-replay-controls" role="group" aria-label="Jump to a retained checkpoint">
        <select aria-label="Jump to turn" value="" onChange={event => seek(Number(event.target.value))}>
          <option value="" disabled>Jump to turn</option>
          {Array.from(turns, ([turn, target]) => <option key={turn} value={target}>Turn {turn}</option>)}
        </select>
        {highlights.length > 0 && <select aria-label="Jump to highlight" value="" onChange={event => seek(Number(event.target.value))}>
          <option value="" disabled>Highlights ({highlights.length})</option>
          {highlights.map(item => <option key={item.id} value={item.target}>{item.label}</option>)}
        </select>}
      </div>
      <div className="mega-replay-board" role="region" tabIndex={0} aria-label="Recorded board positions">
        {BOARD_SPACES.map((space, n) => {
          const occupants = frame.players.filter(player => player.position === space.id && !player.bankrupt);
          const owner = frame.players.find(player => player.id === frame.propertyOwners[space.id]);
          const level = frame.developments[space.id];
          const details = [space.name, owner && "Owned by " + owner.name, frame.mortgages[space.id] && "Mortgaged",
            frame.depots?.[space.id] && "Train Depot", level > 0 && (level === 6 ? "Skyscraper" : level === 5 ? "Hotel" : "Houses " + level),
            ...occupants.map(p => p.name + (p.inJail ? " (in jail)" : ""))].filter(Boolean).join(" · ");
          return <div key={space.id} className="mega-replay-space"
            style={{ borderTop: owner ? "3px solid " + owner.colour : undefined }}
            title={details} role="img" aria-label={details}>
            <span>{n + 1}</span>
            <small>{space.name}</small>
            <div className="mega-replay-tokens">
              {occupants.map(player => <b key={player.id} title={player.name} style={{ background: player.colour }} />)}
            </div>
          </div>;
        })}
      </div>
      <div className="mega-replay-player-summary">
        {frame.players.map(player => <span key={player.id}>
          <b style={{ borderInlineStartColor: player.colour }}>{player.name}</b> · {player.inJail ? "In jail" : getBoardSpace(player.position)?.name ?? "Unknown space"} · £{player.cash.toLocaleString("en-GB")} · {player.owned.length} assets{player.bankrupt ? " · Out" : ""}
        </span>)}
      </div>
      <p className="mega-replay-event">{frame.label}</p>
      <small>Checkpoint {availableIndex + 1} of {frames.length} · Turn {frame.turn} · Free Parking £{frame.pot.toLocaleString("en-GB")}</small>
      <div className="mega-replay-controls">
        <button type="button" disabled={availableIndex === 0} onClick={() => seek(0)}>First</button>
        <button type="button" disabled={availableIndex === 0} onClick={() => seek(availableIndex - 1)}>Previous</button>
        <button type="button" disabled={frames.length < 2} onClick={() => { if (availableIndex >= frames.length - 1) setIndex(0); setPlaying(x => !x); }} aria-pressed={playing}>{playing ? "Pause" : "Play"}</button>
        <button type="button" disabled={availableIndex === frames.length - 1} onClick={() => seek(availableIndex + 1)}>Next</button>
        <button type="button" disabled={availableIndex === frames.length - 1} onClick={() => seek(frames.length - 1)}>Last</button>
        <select aria-label="Playback speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
          <option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option>
        </select>
      </div>
      <input type="range" min={0} max={Math.max(0, frames.length - 1)} step={1} value={availableIndex}
        aria-label="Replay checkpoint" aria-valuetext={`Checkpoint ${availableIndex + 1} of ${frames.length}, turn ${frame.turn}`}
        onChange={event => seek(Number(event.target.value))}/>
      <small>{frames[0].sequence > 1 && "Earlier checkpoints are unavailable. "}Playback shows recorded board states and leaves the live match unchanged.</small>
    </> : <p role="status">Replay checkpoints begin with future server-confirmed game actions. Older matches have a move list only.</p>}
  </div>;
}
