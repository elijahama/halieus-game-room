import { useEffect, useRef, useState } from "react";
import type { BoardSize } from "../../../../shared/games/tic-tac-toe/rules";
import type { TicTacToeCouchResponse, TicTacToeCouchSnapshot } from "../../../../shared/games/tic-tac-toe/couchTypes";
import { CouchPairingPanel } from "../../platform/components/CouchPairingPanel";
import { socket } from "../../platform/network/sockets";
type Recovery={code:string;token:string};
type Reply={ok:boolean;reason?:string;state?:TicTacToeCouchSnapshot};
function readRecovery(key:string):Recovery|null{
 try{const p=JSON.parse(sessionStorage.getItem(key)??"null");return p&&/^[A-F0-9]{12}$/.test(p.code)&&/^[a-f0-9]{48}$/.test(p.token)?p:null;}catch{return null;}
}
export function readTicTacToePairingLink(){
 try{return /^#couch-ttt=([0-9a-f]{10})$/i.exec(window.location.hash)?.[1]?.toUpperCase()??"";}catch{return "";}
}
export function TicTacToeCouchPreview({accountId,initialGuestCode="",onClose}:{accountId:string;initialGuestCode?:string;onClose:()=>void}){
 const key="hgr-ttt-couch-recovery:"+accountId;
 const [recovery,setRecovery]=useState<Recovery|null>(()=>readRecovery(key));
 const [state,setState]=useState<TicTacToeCouchSnapshot|null>(null);
 const [size,setSize]=useState<BoardSize>(3);
 const [busy,setBusy]=useState(false);
 const [connected,setConnected]=useState(socket.connected);
 const [message,setMessage]=useState("");
 const pending=useRef(false),alive=useRef(true),current=useRef<Recovery|null>(recovery);
 current.current=recovery;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
 function accept(next:TicTacToeCouchSnapshot){
  setState(previous=>previous&&previous.code===next.code&&previous.actionSequence>next.actionSequence?previous:next);
  if(next.consentWithdrawn){try{sessionStorage.removeItem(key);}catch{}}
 }
 function send(action:string,session:Recovery,payload:Record<string,unknown>={}){
  if(pending.current||!socket.connected)return;
  pending.current=true;setBusy(true);setMessage("");
  socket.timeout(5000).emit("tic-tac-toe:couch-action",action,{code:session.code,...payload},(error:unknown,reply?:Reply)=>{
   pending.current=false;if(!alive.current)return;setBusy(false);
   if(error||!reply?.ok||!reply.state){setMessage(reply?.reason??"Unable to confirm the room. Reconnect or retry.");return;}
   accept(reply.state);
  });
 }
 useEffect(()=>{
  const update=(next:TicTacToeCouchSnapshot)=>{if(current.current?.code===next.code)accept(next);};
  const connect=()=>{setConnected(true);const session=current.current;if(session)send("recover",session,{token:session.token});};
  const disconnect=()=>setConnected(false);
  socket.on("tic-tac-toe:couch-state",update);socket.on("connect",connect);socket.on("disconnect",disconnect);
  if(socket.connected&&current.current)connect();
  return()=>{socket.off("tic-tac-toe:couch-state",update);socket.off("connect",connect);socket.off("disconnect",disconnect);};
 },[accountId]);
 function paired(room:TicTacToeCouchResponse){
  const session={code:room.code,token:room.reconnectToken};
  current.current=session;setRecovery(session);accept(room.state);
  try{sessionStorage.setItem(key,JSON.stringify(session));}catch{}
 }
 function action(name:string,payload:Record<string,unknown>={}){
  if(recovery&&state)send(name,recovery,{sequence:state.actionSequence,...payload});
 }
 const winner=state?.state?.winner;
 const turn=state?.state?.next;
 const canMove=connected&&!busy&&state?.phase==="playing"&&state.hostConnected&&!state.consentWithdrawn;
 return <section role="dialog" aria-modal="true" aria-label="Tic-Tac-Toe developer preview" className="pre-game-shell" style={{width:"min(560px,calc(100% - 24px))",maxHeight:"calc(100dvh - 24px)",overflowY:"auto",boxSizing:"border-box"}}>
  <header><p className="modal-eyebrow">DEVELOPMENT PREVIEW · COUCH CO-OP</p><h2>Tic-Tac-Toe</h2><button type="button" className="button-muted" onClick={onClose}>Back to games</button></header>
  {!state&&!recovery&&<>
   {!initialGuestCode&&<div className="match-tabs" role="group" aria-label="Board size">{([3,4,5] as BoardSize[]).map(n=><button type="button" key={n} aria-pressed={size===n} className={size===n?"active":""} onClick={()=>setSize(n)}>{n}×{n}</button>)}</div>}
   <CouchPairingPanel accountId={accountId} game="tic-tac-toe" boardSize={size} bestOf={1} initialGuestCode={initialGuestCode} onPaired={()=>{}} onTicTacToePaired={paired}/>
  </>}
  {!state&&recovery&&<div className="modern-form"><p>Recover your existing shared-screen room.</p><button type="button" className="button-primary" disabled={!connected||busy} onClick={()=>send("recover",recovery,{token:recovery.token})}>Recover room</button><button type="button" className="button-muted" disabled={busy} onClick={()=>{if(window.confirm("Forget the local recovery key? This does not close a live room.")){try{sessionStorage.removeItem(key);}catch{}setRecovery(null);}}}>Forget local key</button></div>}
  {state&&<div className="modern-form">
   <div className="halieus-rule-note"><strong>{state.size}×{state.size} · Casual</strong><small>{state.seats.map(p=>p.mark+" · "+p.name).join(" | ")}</small></div>
   <p role="status">{state.consentWithdrawn?"Pairing ended":state.phase==="lobby"?"Ready to start":state.phase==="closed"?"Session closed":state.phase==="finished"?(winner?state.seats.find(p=>p.mark===winner)?.name+" wins":"Draw"):(state.seats.find(p=>p.mark===turn)?.name+"'s turn · "+turn)}</p>
   {state.state&&<div role="grid" aria-label="Tic-Tac-Toe board" style={{display:"grid",gridTemplateColumns:"repeat("+state.size+",minmax(0,1fr))",gap:6,width:"min(100%,420px)",margin:"0 auto"}}>{state.state.board.map((cell,i)=><button type="button" key={i} aria-label={"Row "+(Math.floor(i/state.size)+1)+", column "+(i%state.size+1)+(cell?", "+cell:", empty")} disabled={!canMove||cell!==null} className="button-outline" onClick={()=>action("move",{index:i})} style={{aspectRatio:"1",minWidth:0,padding:0,fontSize:"clamp(18px,6vw,38px)",fontWeight:700,opacity:cell?1:undefined,outline:state.state?.winningLine.includes(i)?"2px solid currentColor":undefined}}>{cell??""}</button>)}</div>}
   {(state.phase==="lobby"||state.phase==="finished")&&!state.consentWithdrawn&&<button type="button" className="button-primary" disabled={!connected||busy} onClick={()=>action("start")}>{state.phase==="lobby"?"Start match":"Play again"}</button>}
   {!state.consentWithdrawn&&<button type="button" className="button-muted" disabled={!connected||busy} onClick={()=>{if(window.confirm("End the pairing for both accounts?"))action("withdraw");}}>End pairing</button>}
   {state.consentWithdrawn&&<button type="button" className="button-primary" onClick={()=>{setRecovery(null);setState(null);}}>New pairing</button>}
   {!connected&&<p role="status">Disconnected. Your seat is reserved; reconnect to recover.</p>}
  </div>}
  {message&&<p role="alert" className="status-toast">{message}</p>}
 </section>;
}
