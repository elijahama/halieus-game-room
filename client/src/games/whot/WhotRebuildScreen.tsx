import { ModalPortal } from "../../platform/components/ModalPortal";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { WhotAiDifficulty, WhotCard, WhotPublicState, WhotShape } from "../../../../shared/games/whot/types";
import { GameChrome } from "../../platform/components/GameChrome";
import { GameBrandIcon } from "../../platform/components/GameBrandIcon";
import { DisplaySettingsPanel } from "../../platform/components/DisplaySettingsPanel";
import { InviteLobbyBar } from "../../platform/components/InviteLobbyBar";
import { InviteLobbyPanel } from "../../platform/components/InviteLobbyPanel";
import { RecoveryKeyPanel } from "../../platform/components/RecoveryKeyPanel";
import { ConfirmDialog } from "../../platform/components/ConfirmDialog";
import { AutopilotControl } from "../../platform/components/AutopilotControl";
import { GameResultsScreen } from "../../platform/components/GameResultsScreen";
import { downloadWhotGameReport } from "./utils/gameReport";
import { GAME_BY_ID } from "../../platform/games/catalog";

interface ThemeLike { pageBackground: string; cardBackground: string; secondaryBackground: string; inputBackground: string; text: string; mutedText: string; border: string; }
interface Props { state: WhotPublicState; connectionStatus: string; message: string; darkMode: boolean; theme: ThemeLike; playerName: string; soundEnabled: boolean; recoveryKey: string | null; onToggleFullscreen: () => void; onToggleDarkMode: () => void; onToggleSound: () => void; onStart: () => void; onAddAi: (difficulty: WhotAiDifficulty) => void; onRemoveAi: (playerId: string) => void; onPlay: (cardId: string, requestedShape?: WhotShape) => void; onDraw: () => void; onAutopilotChange: (enabled: boolean) => void; onEndGame: () => void; onForfeit: () => void; onLeave: () => void; roomActivity?: ReactNode; }
const ACCENT=GAME_BY_ID.whot.accent; const SHAPES: WhotShape[]=["circle","triangle","cross","square","star"]; const GLYPH: Record<string,string>={circle:"●",triangle:"▲",cross:"✚",square:"■",star:"★",whot:"W"};
function Card({ card, playable=false, onClick }: {card:WhotCard; playable?:boolean; onClick?:()=>void}) { return <button type="button" className={`rebuild-whot-card shape-${card.shape} ${playable?"is-playable":""}`} onClick={onClick} disabled={!onClick}><span>{GLYPH[card.shape]}</span><b>{card.number}</b><small>{card.shape === "whot" ? "WHOT" : card.shape}</small></button>; }
function WhotResults({ state, onLeave, onStart }: Pick<Props, "state" | "onLeave" | "onStart">) {
  const winner = state.players.find(player => player.id === state.winnerPlayerId);
  const host = state.players.find(player => player.isHost);
  const canRestart = !state.isSpectator && host?.id === state.viewerPlayerId && state.players.length >= 2;
  // The host can end a room without a round winner. Never turn seat order into a win.
  const ordered = state.players.slice();
  if (winner) ordered.sort((a, b) =>
    Number(b.id === winner.id) - Number(a.id === winner.id) || a.score - b.score || a.seat - b.seat
  );
  const rows = ordered.map((player, index) => {
    const events = state.actionLog.filter(event => event.playerId === player.id);
    return {
      id: player.id,
      name: player.name,
      rank: index + 1,
      winner: player.id === winner?.id,
      status: player.result ?? "Ended",
      detail: `${player.score} points · ${player.cardCount} cards left`,
      metrics: [
        { label: "Total points", value: String(player.score) },
        { label: "Cards left", value: String(player.cardCount) },
        { label: "Recorded plays", value: String(events.filter(event => event.action === "play").length) },
      ],
      actions: events.map(event => ({ at: event.at, label: event.action, detail: event.detail })),
    };
  });
  return (
    <GameResultsScreen
      gameTitle="WHOT" accent={ACCENT} roomCode={state.code}
      headline={winner ? `${winner.name} wins WHOT` : "WHOT ended"}
      subtitle={state.status} rows={rows} unplacedLabel={winner ? undefined : "Ended"}
      stats={[
        { label: "Round", value: String(state.roundNumber) },
        { label: "Mode", value: state.matchMode === "ranked" ? "Ranked" : "Casual" },
        { label: "Recorded actions", value: String(state.actionLog.length) },
      ]}
      awards={winner ? [{ title: "Round winner", winner: winner.name, detail: state.status }] : []}
      finalEventTitle={winner ? "Round complete" : "Table closed"} finalEventSteps={[state.status]}
      onDownloadReport={() => downloadWhotGameReport(state)}
      onBackToGameRoom={onLeave} onPlayAgain={canRestart ? onStart : undefined} playAgainLabel="Play another round"
    />
  );
}

export function WhotRebuildScreen({state,connectionStatus,message,darkMode,theme,soundEnabled,recoveryKey,onToggleFullscreen,onToggleDarkMode,onToggleSound,onStart,onAddAi,onRemoveAi,onPlay,onDraw,onAutopilotChange,onEndGame,onForfeit,onLeave,roomActivity}:Props){
 const [menuOpen,setMenuOpen]=useState(false); const [inviteOpen,setInviteOpen]=useState(false); const [confirm,setConfirm]=useState<"forfeit"|"end"|null>(null); const [aiDifficulty,setAiDifficulty]=useState<WhotAiDifficulty>("normal"); const [shapePick,setShapePick]=useState<{cardId:string}|null>(null);
 const viewer=state.players.find(p=>p.id===state.viewerPlayerId); const isHost=Boolean(viewer?.isHost); const myHand=viewer?.hand??[]; const current=state.players.find(p=>p.id===state.currentTurnPlayerId); const canDraw=Boolean(viewer && !state.isSpectator && state.phase==="playing" && state.currentTurnPlayerId===viewer.id && !viewer.autopilotEnabled); const status=useMemo(()=>current&&state.phase==="playing"?`${current.name}'s turn · ${state.status}`:state.status,[current,state.phase,state.status]);
 useEffect(() => {
   if (state.phase === "finished") {
     setShapePick(null);
     setConfirm(null);
     setInviteOpen(false);
     setMenuOpen(false);
   }
 }, [state.phase]);
 if (state.phase === "finished") {
   return <WhotResults state={state} onLeave={onLeave} onStart={onStart}/>;
 }
 const playCard=(card:WhotCard)=>{if(card.shape==="whot"||card.number===20){setShapePick({cardId:card.id}); return;} onPlay(card.id);};
 return <main className="rebuild-game-page rebuild-whot page-enter" style={{background:theme.pageBackground,color:theme.text,["--game-accent" as string]:ACCENT}}><GameChrome accent={ACCENT} onBackToGameRoom={onLeave} onOpenMenu={()=>setMenuOpen(true)}/><header className="rebuild-game-header"><div className="rebuild-game-title"><GameBrandIcon game="whot"/><div><p>HALIEUS GAME ROOM</p><h1>WHOT</h1><small>Classic shedding table · match shape or number · action cards 1, 2, 5, 8, 14 & 20</small></div></div><div className="rebuild-game-meta"><span>Room <b>{state.code}</b></span><span>{state.matchMode==="ranked"?"🏆 Ranked":"Casual"}</span><span>{connectionStatus}</span></div></header>
 {state.phase==="lobby"?<section className="rebuild-lobby-layout"><article className="rebuild-panel rebuild-lobby-main"><p className="modal-eyebrow">WHOT TABLE</p><h2>Set the WHOT table</h2><p>Match shape or number, use action cards tactically, and empty your hand first.</p><InviteLobbyBar accent={ACCENT} onOpen={()=>setInviteOpen(true)} title="Invite players to this WHOT room"/><RecoveryKeyPanel recoveryKey={recoveryKey}/>{isHost&&<div className="rebuild-host-controls"><label>AI difficulty<select value={aiDifficulty} onChange={e=>setAiDifficulty(e.target.value as WhotAiDifficulty)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></label><button type="button" className="button-outline" onClick={()=>onAddAi(aiDifficulty)}>＋ Add AI</button><button type="button" className="button-primary" onClick={onStart}>Start WHOT</button></div>}</article><article className="rebuild-panel"><header className="rebuild-panel-head"><h2>Players</h2><span>{state.players.length}/8</span></header><div className="rebuild-roster">{state.players.map(p=><div key={p.id}><span>{p.name.slice(0,2).toUpperCase()}</span><div><b>{p.name}</b><small>{p.isHost?"Host":p.isAi?`${p.aiDifficulty??"Normal"} AI`:p.isConnected?"Connected":"Recoverable"}</small></div><strong>{p.cardCount} cards</strong>{isHost&&p.isAi&&<button type="button" onClick={()=>onRemoveAi(p.id)}>×</button>}</div>)}</div></article></section>:<section className="rebuild-live-layout"><article className="rebuild-whot-table"><div className="rebuild-whot-opponents">{state.players.filter(p=>p.id!==state.viewerPlayerId).map(p=><div key={p.id} className={p.id===state.currentTurnPlayerId?"is-turn":""}><span>{p.name.slice(0,2).toUpperCase()}</span><b>{p.name}</b><small>{p.cardCount} cards</small></div>)}</div><div className="rebuild-whot-centre"><div className="rebuild-whot-market"><span>MARKET</span><b>{state.drawPileCount}</b></div>{state.topCard?<Card card={state.topCard}/>:<div className="rebuild-whot-empty">—</div>}<div className="rebuild-whot-contract"><b>{state.requestedShape?`${GLYPH[state.requestedShape]} ${state.requestedShape}`:"Match shape or number"}</b>{state.pendingDraw>0&&<span>Pick {state.pendingDraw}</span>}</div></div><p className="rebuild-table-status">{status}</p><div className="rebuild-whot-hand">{myHand.map(card=><Card key={card.id} card={card} playable={state.playableCardIds.includes(card.id)} onClick={state.playableCardIds.includes(card.id)&&!viewer?.autopilotEnabled?()=>playCard(card):undefined}/>)}</div></article><aside className="rebuild-panel rebuild-action-panel"><p className="modal-eyebrow">ROUND {state.roundNumber}</p><h2>{viewer?viewer.name:"Spectating"}</h2><p>{state.status}</p>{viewer&&!state.isSpectator&&<><button type="button" className="button-primary full-button" disabled={!canDraw} onClick={onDraw}>{state.pendingDraw>0?`Pick ${state.pendingDraw}`:"Go to market"}</button><AutopilotControl active={viewer.autopilotEnabled} onChange={onAutopilotChange}/></>}<div className="rebuild-rule-grid"><span>2 <b>Pick two</b></span><span>5 <b>Pick three</b></span><span>8 <b>Suspend</b></span><span>14 <b>General market</b></span><span>20/W <b>Request shape</b></span><span>1 <b>Hold on</b></span></div>{roomActivity}{message&&<p className="status-toast">{message}</p>}</aside></section>}
 {shapePick&&<div className="modal-backdrop"><section className="rebuild-shape-picker"><p className="modal-eyebrow">REQUEST A SHAPE</p><h2>Choose the next shape</h2><div>{SHAPES.map(shape=><button type="button" key={shape} onClick={()=>{onPlay(shapePick.cardId,shape);setShapePick(null);}}><span>{GLYPH[shape]}</span><b>{shape}</b></button>)}</div><button type="button" className="button-muted" onClick={()=>setShapePick(null)}>Cancel</button></section></div>}
 {inviteOpen&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setInviteOpen(false)}><section className="card-game-invite-modal"><button type="button" className="icon-button invite-modal-close" onClick={()=>setInviteOpen(false)}>×</button><InviteLobbyPanel roomCode={state.code} darkMode={darkMode} gameTitle="WHOT" invitePathPrefix="/whot" accent={ACCENT} theme={theme}/></section></div>}
 {menuOpen&&<ModalPortal onClose={() => setMenuOpen(false)}><div className="modal-backdrop game-menu-top-layer" onMouseDown={e=>e.target===e.currentTarget&&setMenuOpen(false)}><section className="game-menu-modal"><header className="modal-heading-row"><div><p className="modal-eyebrow">WHOT · {state.code}</p><h2>Game menu</h2></div><button type="button" className="icon-button" onClick={()=>setMenuOpen(false)}>×</button></header><DisplaySettingsPanel darkMode={darkMode} soundEnabled={soundEnabled} onToggleDarkMode={onToggleDarkMode} onToggleSound={onToggleSound} onToggleFullscreen={onToggleFullscreen}/><RecoveryKeyPanel recoveryKey={recoveryKey}/><button type="button" className="menu-action" onClick={onLeave}><span>←</span><span><strong>Back to Game Room</strong><small>Keep this seat recoverable</small></span></button>{viewer&&!state.isSpectator&&<button type="button" className="menu-action menu-action-danger" onClick={()=>{setMenuOpen(false);setConfirm("forfeit")}}><span>⚑</span><span><strong>Forfeit</strong><small>Leave this game permanently</small></span></button>}{isHost&&<button type="button" className="menu-action menu-action-danger" onClick={()=>{setMenuOpen(false);setConfirm("end")}}><span>■</span><span><strong>End WHOT game</strong><small>Finalise this room</small></span></button>}</section></div></ModalPortal>}
 <ConfirmDialog open={confirm!==null} title={confirm==="end"?"End WHOT game?":"Forfeit WHOT?"} message={confirm==="end"?"This finalises the game for everyone.":"Your seat will close permanently."} confirmLabel={confirm==="end"?"End game":"Forfeit"} destructive onCancel={()=>setConfirm(null)} onConfirm={()=>{const action=confirm;setConfirm(null);if(action==="end")onEndGame();else onForfeit();}}/>
 </main>;
}
