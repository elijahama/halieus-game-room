import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CouchPairingPanel, readCouchPairingLink, useCouchCapability, type CouchRoomResponse } from "../../client/src/platform/components/CouchPairingPanel";
import { socket } from "../../client/src/platform/network/sockets";

function Fixture(){
  const accountId=new URLSearchParams(location.search).get("account")??"";
  const [connection,setConnection]=useState("Connecting");
  const [room,setRoom]=useState<CouchRoomResponse|null>(null);
  useEffect(()=>{
    const connected=()=>setConnection("Connected"),disconnected=()=>setConnection("Disconnected");
    socket.on("connect",connected);socket.on("disconnect",disconnected);socket.connect();
    if(socket.connected)connected();
    return()=>{socket.off("connect",connected);socket.off("disconnect",disconnected);socket.disconnect();};
  },[]);
  const enabled=useCouchCapability(accountId,false,connection);
  return <main className="pre-game-shell" style={{position:"relative",margin:"12px auto",maxWidth:"min(600px, calc(100% - 24px))",boxSizing:"border-box"}}>
    {room?<div role="status">Lobby ready: {room.state?.players.map(p=>p.name).join(" / ")}</div>:enabled?<CouchPairingPanel accountId={accountId} bestOf={1} initialGuestCode={readCouchPairingLink()} onPaired={setRoom}/>:<p>Checking capability</p>}
  </main>;
}
createRoot(document.getElementById("fixture")!).render(<Fixture/>);
