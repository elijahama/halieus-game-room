import { useEffect, useRef, useState } from "react";
import { socket } from "../network/sockets";
import type { ConnectFourBestOf, ConnectFourPublicState } from "../../../../shared/games/connect-four/types";

export type CouchRoomResponse={ok:boolean;reason?:string;code?:string;playerId?:string;reconnectToken?:string;state?:ConnectFourPublicState};
type Reply={ok:boolean;reason?:string;code?:string;expiresAt?:number;guestName?:string|null;status?:string;room?:CouchRoomResponse};
export function useCouchCapability(accountId:string|undefined,beta:boolean,connectionStatus:string){
 const [enabled,setEnabled]=useState(false);
 useEffect(()=>{
  let alive=true;
  const check=()=>{setEnabled(false);if(!accountId||beta||!socket.connected)return;socket.timeout(3500).emit("couch:capability",(error:unknown,result?:{enabled?:boolean})=>{if(alive&&!error)setEnabled(result?.enabled===true);});};
  check();socket.on("connect",check);socket.on("disconnect",check);
  return()=>{alive=false;socket.off("connect",check);socket.off("disconnect",check);};
 },[accountId,beta,connectionStatus]);
 return enabled;
}
export function CouchPairingPanel({bestOf,onPaired}:{bestOf:ConnectFourBestOf;onPaired:(room:CouchRoomResponse)=>void}){
 const [role,setRole]=useState<"host"|"guest">("host");
 const [code,setCode]=useState("");
 const [expiresAt,setExpiresAt]=useState(0);
 const [guest,setGuest]=useState<string|null>(null);
 const [status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [clock,setClock]=useState(Date.now());
 const alive=useRef(true),inFlight=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
 useEffect(()=>{const timer=window.setInterval(()=>setClock(Date.now()),1000);return()=>window.clearInterval(timer)},[]);
 const send=(action:string,payload:Record<string,unknown>,done:(reply:Reply)=>void)=>{
  if(inFlight.current)return;
  inFlight.current=true;setBusy(true);setMessage("");
  socket.timeout(5000).emit("couch:pair",action,payload,(error:unknown,result?:Reply)=>{
   inFlight.current=false;if(!alive.current)return;setBusy(false);
   if(error||!result?.ok){setMessage(result?.reason??"Unable to reach the pairing service. Try again.");return;}done(result);
  });
 };
 const reset=()=>{setCode("");setGuest(null);setExpiresAt(0);setStatus("");setMessage("");};
 const changeRole=(next:"host"|"guest")=>{if(code&&(expiresAt||status==="pending"||status==="paired"))return;reset();setRole(next);};
 const formatted=code.length===10?code.slice(0,5)+"-"+code.slice(5):code;
 const expired=expiresAt>0&&clock>=expiresAt;
 return <section className="modern-form" aria-label="Couch Co-op pairing">
  <div className="halieus-rule-note"><strong>Couch Co-op · Connect Four</strong><small>Two signed-in accounts, one shared board. Casual only; no Ranked or achievement rewards.</small></div>
  <div className="match-tabs is-two-mode" role="group" aria-label="Pairing role"><button type="button" className={role==="host"?"active":""} aria-pressed={role==="host"} disabled={busy||!!expiresAt||!!status} onClick={()=>changeRole("host")}>Host on this screen</button><button type="button" className={role==="guest"?"active":""} aria-pressed={role==="guest"} disabled={busy||!!expiresAt||!!status} onClick={()=>changeRole("guest")}>Link my account</button></div>
  {role==="host"? <>
   {!expiresAt?<button type="button" className="button-primary" disabled={busy} onClick={()=>send("create",{game:"connect-four",matchMode:"casual"},r=>{setCode(r.code??"");setExpiresAt(r.expiresAt??0);})}>Generate pairing code</button>:<>
    <div className="halieus-rule-note"><strong style={{fontSize:"1.5rem",letterSpacing:".08em",overflowWrap:"anywhere"}}>{formatted}</strong><small>{expired?"Code expired":Math.max(0,Math.ceil((expiresAt-clock)/1000))+" seconds remaining"} · Ask the other player to open Connect Four → Couch Co-op → Link my account on their phone.</small></div>
    {guest&&<div className="halieus-rule-note"><strong>{guest}</strong><small>Has requested to link their account.</small></div>}
    {!expired&&<><button type="button" className="button-outline" disabled={busy} onClick={()=>send("inspect",{code},r=>setGuest(r.guestName??null))}>Check for player</button><button type="button" className="button-primary" disabled={busy||!guest} onClick={()=>send("approve",{code,bestOf},r=>{if(r.room)onPaired(r.room);else setMessage("No room was returned. Re-pair before playing.");})}>Approve and enter lobby</button></>}
    <button type="button" className="button-muted" disabled={busy} onClick={()=>expired?reset():send("cancel",{code},reset)}> {expired?"Reset":"Cancel pairing"}</button>
   </>}
  </>:<>
   {!status?<><label>Pairing code<input value={formatted} autoComplete="off" autoCapitalize="characters" maxLength={11} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^0-9A-F]/g,"").slice(0,10))}/></label><button type="button" className="button-primary" disabled={busy||code.length!==10} onClick={()=>send("request",{code},()=>setStatus("pending"))}>Request account link</button></>:<>
    <div className="halieus-rule-note" role="status"><strong>{status==="paired"?"Account linked":status==="pending"?"Awaiting host approval":status==="withdrawn"?"Consent withdrawn":"Pairing expired"}</strong><small>{status==="paired"?"Play on the primary screen. You can withdraw your consent here.":status==="pending"?"Ask the host to approve your account.":"No active pairing."}</small></div>
    {(status==="pending"||status==="paired")&&<><button type="button" className="button-outline" disabled={busy} onClick={()=>send("status",{code},r=>setStatus(r.status??"expired"))}>Check status</button><button type="button" className="button-muted" disabled={busy} onClick={()=>send(status==="paired"?"withdraw":"cancel",{code},()=>setStatus("withdrawn"))}>Withdraw account consent</button></>}
    {(status==="withdrawn"||status==="expired")&&<button type="button" className="button-muted" onClick={reset}>Link another game</button>}
   </>}
  </>}
  {message&&<p role="alert" className="status-toast">{message}</p>}
 </section>;
}
