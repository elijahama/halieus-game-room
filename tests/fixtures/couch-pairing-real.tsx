import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CouchPairingPanel, readCouchPairingLink, useCouchCapability, type CouchRoomResponse } from "../../client/src/platform/components/CouchPairingPanel";
import { TicTacToeCouchPreview, readTicTacToePairingLink } from "../../client/src/games/tic-tac-toe/TicTacToeCouchPreview";
import { ConnectFourScreen } from "../../client/src/games/connect-four/ConnectFourScreen";
import type { ConnectFourPublicState } from "../../shared/games/connect-four/types";
import { socket } from "../../client/src/platform/network/sockets";

function Fixture(){
  const accountId=new URLSearchParams(location.search).get("account")??"";
  const [connection,setConnection]=useState("Connecting");
  const [room,setRoom]=useState<CouchRoomResponse|null>(null);
  useEffect(()=>{
    const connected=()=>setConnection("Connected"),disconnected=()=>setConnection("Disconnected");
    const state=(next:ConnectFourPublicState)=>setRoom(previous=>previous?.code===next.code?{...previous,state:next}:previous);
    socket.on("connect-four:state",state);socket.on("connect",connected);socket.on("disconnect",disconnected);socket.connect();
    if(socket.connected)connected();
    return()=>{socket.off("connect-four:state",state);socket.off("connect",connected);socket.off("disconnect",disconnected);socket.disconnect();};
  },[]);
  const ttt = new URLSearchParams(location.search).get("game")==="tic-tac-toe";
  const enabled=useCouchCapability(accountId,false,connection,ttt?"tic-tac-toe":"connect-four");
  if(ttt)return enabled?<div className="halieus-create-backdrop halieus-viewport-overlay">
    <TicTacToeCouchPreview key={accountId} accountId={accountId} initialGuestCode={readTicTacToePairingLink()} onClose={()=>{}}/>
  </div>:<p>Checking capability</p>;
  if(room?.state){
    const send=(event:string,payload:Record<string,unknown>={})=>socket.emit(event,{code:room.code,...payload},()=>{});
    return <ConnectFourScreen state={room.state} connectionStatus={connection} message="" darkMode theme={{pageBackground:"#101820",cardBackground:"#19232e",secondaryBackground:"#202c38",inputBackground:"#202c38",text:"#ffffff",mutedText:"#aab5c3",border:"#536172"}} soundEnabled={false} onToggleFullscreen={()=>{}} onToggleDarkMode={()=>{}} onToggleSound={()=>{}} onStart={()=>send("connect-four:start")} onNextRound={()=>send("connect-four:next-round")} onAddAi={()=>{}} onRemoveAi={()=>{}} onDrop={column=>send("connect-four:drop",{column,expectedActionSequence:room.state?.actionLog.at(-1)?.sequence})} onEndGame={()=>send("connect-four:end-game")} onForfeit={()=>{}} onLeave={()=>setRoom(null)}/>;
  }
  return <main className="pre-game-shell" style={{position:"relative",margin:"12px auto",maxWidth:"min(600px, calc(100% - 24px))",boxSizing:"border-box"}}>
    {enabled?<CouchPairingPanel accountId={accountId} bestOf={1} initialGuestCode={readCouchPairingLink()} onPaired={setRoom}/>:<p>Checking capability</p>}
  </main>;
}
createRoot(document.getElementById("fixture")!).render(<Fixture/>);
