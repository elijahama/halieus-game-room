import { ModalPortal } from "../../platform/components/ModalPortal";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AyoAiDifficulty, AyoPlayer, AyoPublicState } from "../../../../shared/games/ayo/types";
import { legalAyoPits, sowAyo, type AyoFrame } from "../../../../shared/games/ayo/rules";
import "./AyoScreen.css";
import { GameChrome } from "../../platform/components/GameChrome";
import { GameBrandIcon } from "../../platform/components/GameBrandIcon";
import { DisplaySettingsPanel } from "../../platform/components/DisplaySettingsPanel";
import { InviteLobbyPanel } from "../../platform/components/InviteLobbyPanel";
import { ConfirmDialog } from "../../platform/components/ConfirmDialog";
import { GameResultsScreen } from "../../platform/components/GameResultsScreen";

const ACCENT = "#b87938";
interface ThemeLike { pageBackground:string; cardBackground:string; secondaryBackground:string; inputBackground:string; text:string; mutedText:string; border:string; }
interface Props { state:AyoPublicState; connectionStatus:string; message:string; darkMode:boolean; theme:ThemeLike; soundEnabled:boolean; onToggleFullscreen:()=>void; onToggleDarkMode:()=>void; onToggleSound:()=>void; onStart:()=>void; onAddAi:(d:AyoAiDifficulty)=>void; onRemoveAi:(id:string)=>void; onSow:(pit:number)=>void; onEndGame:()=>void; onForfeit:()=>void; onLeave:()=>void; roomActivity?:ReactNode; }

// Only replay one confirmed move. A snapshot after recovery, a rematch or a missed
// event jumps straight to the authoritative board, without guessing the path.
function buildSowFrames(previous:AyoPublicState, current:AyoPublicState): AyoFrame[] {
  if (previous.phase !== "playing" || current.phase !== "playing" ||
      previous.code !== current.code || previous.startedAt !== current.startedAt ||
      previous.viewerPlayerId !== current.viewerPlayerId) return [];
  const sequence = previous.actionLog.at(-1)?.sequence;
  if (!sequence) return [];
  const entries = current.actionLog.filter(entry => entry.sequence > sequence);
  const move = entries[0];
  if (!move || move.sequence !== sequence + 1 || move.action !== "sow" ||
      move.playerId !== previous.currentPlayerId || move.pit === null ||
      (entries.length !== 1 && !(entries.length === 2 && entries[1].action === "capture"))) return [];
  const player = previous.players.find(p => p.id === move.playerId);
  if (!player) return [];
  const frames:AyoFrame[] = [];
  const result = sowAyo(previous.pits, player.seat, move.pit, frames);
  if (!result || result.pits.some((count,i) => count !== current.pits[i])) return [];
  return frames;
}

function PlayerMarker({ player, current, viewer }: { player:AyoPlayer | undefined; current:boolean; viewer:boolean }) {
  if (!player) return <div className="ayo-player-marker is-empty" aria-hidden="true" />;
  return <article className={`ayo-player-marker ${current ? "is-turn" : ""} ${viewer ? "is-viewer" : ""}`}>
    <span className="ayo-player-avatar">{player.name.slice(0, 1).toUpperCase()}</span>
    <div className="ayo-player-copy">
      <div className="ayo-player-name-line"><strong>{player.name}</strong>{viewer && <em>YOU</em>}{current && <b>TURN</b>}</div>
      <small>Seat {player.seat + 1}{!player.isConnected ? " · Offline" : ""}{player.isHost ? " · Host" : ""}{player.isAi ? ` · ${player.aiDifficulty ?? "normal"} AI` : ""}</small>
    </div>
    <div className="ayo-capture-score"><strong>{player.captured}</strong><span>captured</span></div>
  </article>;
}

export function AyoScreen({ state, connectionStatus, message, darkMode, theme, soundEnabled, onToggleFullscreen, onToggleDarkMode, onToggleSound, onStart, onAddAi, onRemoveAi, onSow, onEndGame, onForfeit, onLeave, roomActivity }:Props) {
  const [menuOpen,setMenuOpen] = useState(false);
  const [inviteOpen,setInviteOpen] = useState(false);
  const [aiDifficulty,setAiDifficulty] = useState<AyoAiDifficulty>("normal");
  const [confirm,setConfirm] = useState<"forfeit"|"end"|null>(null);
  const [frame,setFrame] = useState<AyoFrame|null>(null);
  const previousBoard = useRef(state);
  const visualPits = frame?.pits ?? state.pits;
  const viewer = state.players.find(p=>p.id===state.viewerPlayerId);
  const connected = connectionStatus === "Connected";
  const isHost = Boolean(viewer?.isHost && !state.isSpectator);
  const ready = connected && state.players.length === 2 && state.players.every(p => p.isConnected);
  const canAct = Boolean(connected && viewer?.isConnected && !state.isSpectator && state.phase === "playing" &&
    state.currentPlayerId === viewer.id && !frame);
  const legal = useMemo(() => canAct && viewer ? legalAyoPits(state.pits,viewer.seat) : [], [canAct,viewer,state.pits]);
  const seatTop = state.players.find(p=>p.seat===1);
  const seatBottom = state.players.find(p=>p.seat===0);
  const noWinner = !state.winnerPlayerId ? (state.players[0]?.result === "Draw" ? "Draw" : "Ended") : undefined;
  const rows = state.players.map(p => ({
    id:p.id, rank:state.winnerPlayerId && p.id!==state.winnerPlayerId ? 2 : 1,
    name:p.name, detail:`${p.captured} captured`, winner:p.id===state.winnerPlayerId, status:p.result??"Player",
    actions:state.actionLog.filter(e => e.playerId===p.id).map(e=>({at:e.at,label:e.action,detail:e.detail}))
  })).sort((a,b)=>a.rank-b.rank);

  useLayoutEffect(()=>{
    const previous = previousBoard.current;
    previousBoard.current = state;
    setFrame(null);
    if (!connected || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frames = buildSowFrames(previous,state);
    if (!frames.length) return;
    // Preserve long relay order without scheduling a burst of simultaneous callbacks.
    const duration = Math.min(760,frames.length*80);
    const start = performance.now();
    let id:number;
    function paint() {
      const index = Math.floor((performance.now()-start)*frames.length/duration);
      setFrame(frames[index] ?? null);
      if (index < frames.length) id = window.requestAnimationFrame(paint);
    }
    paint();
    return ()=>window.cancelAnimationFrame(id);
  },[state,connectionStatus]);

  function house(pit:number) {
    const count = visualPits[pit];
    const active = frame?.activePit === pit;
    return <button type="button" key={pit} className={active ? `is-active is-${frame.kind}` : ""}
      disabled={!legal.includes(pit)} onClick={()=>onSow(pit)}
      aria-label={`Seat ${pit<6?1:2}, house ${pit%6+1}, ${count} ${count===1?"seed":"seeds"}`}>
      <span aria-hidden="true">{Array.from({length:Math.min(count,16)},(_,i)=><i key={i} style={{animationDelay:`${Math.min(i*14,120)}ms`}}/>)}</span>
      <b>{count}</b>
    </button>;
  }

  const style = {
    background:theme.pageBackground,
    color:theme.text,
    ["--game-accent" as string]:ACCENT,
    ["--game-card" as string]:theme.cardBackground,
    ["--game-surface" as string]:theme.secondaryBackground,
    ["--game-input" as string]:theme.inputBackground,
    ["--game-text" as string]:theme.text,
    ["--game-muted" as string]:theme.mutedText,
    ["--game-border" as string]:theme.border,
  };

  return <main className="ayo-page page-enter" style={style}>
    <GameChrome accent={ACCENT} onBackToGameRoom={onLeave} onOpenMenu={()=>setMenuOpen(true)}/>
    <header className="card-game-header card-game-header-polished">
      <div className="card-game-brand-lockup"><GameBrandIcon game="ayo"/><div><p>YORUBA TABLE</p><h1>Ayo</h1></div></div>
      <div className="card-game-meta"><span>Room {state.code}</span><span>{state.isSpectator?"Spectating":state.matchMode==="ranked"?"Ranked duel":"Casual"}</span><span className={connectionStatus==="Connected"?"is-online":""}>{connectionStatus}</span></div>
    </header>

    {state.phase === "lobby" ? <section className="card-game-lobby ayo-lobby">
      <article className="card-game-lobby-card"><p className="modal-eyebrow">TRADITIONAL YORUBA AYO</p><h2>Sow the board. Read the rhythm.</h2><p className="card-game-intro-copy">Two players, twelve houses and forty-eight seeds. Relay sowing and captures are resolved by the server so every player sees the same board.</p>{isHost&&<div className="card-game-host-actions">{state.matchMode!=="ranked"&&<><label className="card-game-ai-control">AI player<select value={aiDifficulty} onChange={e=>setAiDifficulty(e.target.value as AyoAiDifficulty)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></label><button type="button" className="button-outline" disabled={!connected||state.players.length>=2} onClick={()=>onAddAi(aiDifficulty)}>Add AI</button></>}<button type="button" className="button-primary" disabled={!ready} onClick={onStart}>Start Ayo</button></div>}<button type="button" className="button-muted" onClick={()=>setInviteOpen(true)}>Invite player</button></article>
      <section className="card-game-roster"><header><div><p className="modal-eyebrow">SEATS</p><h2>Players</h2></div><span>{state.players.length}/2</span></header>{state.players.map(p=><article key={p.id} className="card-game-player-row"><span className="ayo-avatar">{p.name.slice(0,1)}</span><div><strong>{p.name}</strong><small>{p.isHost?"Host":p.isAi?`${p.aiDifficulty} AI`:"Player"}</small></div>{isHost&&p.isAi&&<button type="button" onClick={()=>onRemoveAi(p.id)}>×</button>}</article>)}</section>
    </section>
    : state.phase === "finished" ? <GameResultsScreen accent={ACCENT} gameTitle="Ayo" unplacedLabel={noWinner} roomCode={state.code} headline={state.winnerPlayerId?`${state.players.find(p=>p.id===state.winnerPlayerId)?.name??"Winner"} wins Ayo`:"Ayo finished"} subtitle={state.status} rows={rows} stats={[{label:"Seeds",value:"48"},{label:"Houses",value:"12"},{label:"Mode",value:state.matchMode}]} onDownloadReport={()=>{const text=[`HALIEUS AYO · ${state.code}`,state.status,...rows.map(row=>`${noWinner??row.rank}. ${row.name} · ${row.detail}`)].join("\n");const url=URL.createObjectURL(new Blob([text],{type:"text/plain"}));const a=document.createElement("a");a.href=url;a.download=`ayo-${state.code}-report.txt`;a.click();URL.revokeObjectURL(url);}} onBackToGameRoom={onLeave} onPlayAgain={isHost&&ready?onStart:undefined}/>
    : <section className="ayo-live-shell">
      <div className="ayo-stage">
        <div className="ayo-table-panel">
          <PlayerMarker player={seatTop} current={state.currentPlayerId===seatTop?.id} viewer={viewer?.id===seatTop?.id}/>
          <div className="ayo-turn-banner" aria-live="polite"><span className="ayo-turn-dot"/><strong>{frame?"Sowing…":state.status}</strong></div>
          <div className="ayo-board-wrap">
            <div className="ayo-board" role="group" aria-label="Traditional Ayo board">
              <div className="ayo-row ayo-row-top">{[11,10,9,8,7,6].map(house)}</div>
              <div className="ayo-board-ridge"><span>AYO</span><i aria-hidden="true"/></div>
              <div className="ayo-row ayo-row-bottom">{[0,1,2,3,4,5].map(house)}</div>
            </div>
          </div>
          <PlayerMarker player={seatBottom} current={state.currentPlayerId===seatBottom?.id} viewer={viewer?.id===seatBottom?.id}/>
          <div className="ayo-legend">{!state.isSpectator&&<span><i className="ayo-legend-seed"/> Tap one of your houses to sow</span>}<span>Relay sowing continues automatically</span><span>Capture count is shown beside each player</span></div>
          {message&&<p className="status-toast">{message}</p>}
        </div>
      </div>
      {roomActivity&&<aside className="ayo-room-stack">{roomActivity}</aside>}
    </section>}

    {inviteOpen&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setInviteOpen(false)}><section className="card-game-invite-modal"><button type="button" className="icon-button invite-modal-close" onClick={()=>setInviteOpen(false)}>×</button><InviteLobbyPanel roomCode={state.code} darkMode={darkMode} gameTitle="Ayo" invitePathPrefix="/ayo" accent={ACCENT} theme={theme}/></section></div>}
    {menuOpen&&<ModalPortal onClose={() => setMenuOpen(false)}><div className="modal-backdrop game-menu-top-layer" onMouseDown={e=>e.target===e.currentTarget&&setMenuOpen(false)}><section className="game-menu-modal card-game-menu-modal"><header className="modal-heading-row"><div><p className="modal-eyebrow">Ayo · Room {state.code}</p><h2>Game menu</h2></div><button className="icon-button" onClick={()=>setMenuOpen(false)}>×</button></header><DisplaySettingsPanel darkMode={darkMode} soundEnabled={soundEnabled} onToggleDarkMode={onToggleDarkMode} onToggleSound={onToggleSound} onToggleFullscreen={onToggleFullscreen}/><button className="menu-action" onClick={onLeave}>← Back to Game Room</button>{viewer&&!state.isSpectator&&state.phase==="playing"&&<button className="menu-action menu-action-danger" onClick={()=>{setMenuOpen(false);setConfirm("forfeit")}}>⚑ Forfeit</button>}{isHost&&state.phase!=="finished"&&<button className="menu-action menu-action-danger" onClick={()=>{setMenuOpen(false);setConfirm("end")}}>■ End game</button>}</section></div></ModalPortal>}
    <ConfirmDialog open={confirm!==null} title={confirm==="end"?"End Ayo?":"Forfeit Ayo?"} message={confirm==="end"?"This ends and archives the Ayo room for everyone.":"Your opponent will win this game."} confirmLabel={confirm==="end"?"End game":"Forfeit"} destructive onCancel={()=>setConfirm(null)} onConfirm={()=>{const a=confirm;setConfirm(null);a==="end"?onEndGame():onForfeit();}}/>
  </main>;
}
