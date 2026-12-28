import { canRecoverPlayerSeat, getProgressionSocketIdentity, publicProgressionPlayer, roomHasReservedAccount, verifiedRoomAccountIds } from "../../platform/progression.js";
import { randomBytes } from "node:crypto";
import type { Server, Socket } from "socket.io";
import type { HalieusLiveRoomSummary } from "../../../../shared/platform/live-games.js";
import type { AyoActionLogEntry, AyoAiDifficulty, AyoMatchMode, AyoPlayer, AyoPublicState } from "../../../../shared/games/ayo/types.js";
import { hasSeeds, legalAyoPits, ownsHouse, sowAyo } from "../../../../shared/games/ayo/rules.js";
import { finalizeSession, recordWorkingSession } from "../../platform/sessionArchive.js";

interface Player extends AyoPlayer { reconnectToken:string; }
interface Room { code:string; createdAt:number; startedAt:number|null; updatedAt:number; phase:"lobby"|"playing"|"finished"; matchMode:AyoMatchMode; players:Player[]; spectators:Map<string,string>; pits:number[]; currentPlayerId:string|null; winnerPlayerId:string|null; status:string; actionSequence:number; actionLog:AyoActionLogEntry[]; }
const rooms = new Map<string,Room>();
const aiTimers = new Map<string,NodeJS.Timeout>();
const AI_NAMES=["Atlas","Nova","Rook","Echo","Mira","Juno","Sol","Vale"];
function token(){return randomBytes(9).toString("base64url").slice(0,11).toUpperCase();}
function cleanCode(v:unknown){return typeof v==="string"?v.trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6):"";}
function cleanName(v:unknown){return typeof v==="string"?v.trim().replace(/\s+/g," ").slice(0,24):"";}
function mode(v:unknown):AyoMatchMode{return v==="ranked"?"ranked":"casual";}
function difficulty(v:unknown):AyoAiDifficulty{return v==="easy"||v==="hard"?v:"normal";}
function pub(p:Player):AyoPlayer{const {reconnectToken:_r,...rest}=p;return publicProgressionPlayer(rest);}
function state(room:Room,viewerId:string|null,isSpectator:boolean):AyoPublicState{return {game:"ayo",gameTitle:"Ayo",code:room.code,createdAt:room.createdAt,startedAt:room.startedAt,updatedAt:room.updatedAt,phase:room.phase,matchMode:room.matchMode,players:room.players.map(pub),spectatorCount:room.spectators.size,viewerPlayerId:viewerId,isSpectator,pits:[...room.pits],currentPlayerId:room.currentPlayerId,winnerPlayerId:room.winnerPlayerId,status:room.status,actionLog:room.actionLog.slice(-180)};}
function log(room:Room,entry:Omit<AyoActionLogEntry,"sequence"|"at">){room.actionSequence++;room.actionLog.push({...entry,sequence:room.actionSequence,at:Date.now()});if(room.actionLog.length>180)room.actionLog.splice(0,room.actionLog.length-180);}
function archive(room:Room){return {...room,spectators:[...room.spectators.entries()]};}
function emit(io:Server,room:Room){room.updatedAt=Date.now();recordWorkingSession("ayo",room.code,room.createdAt,archive(room));for(const p of room.players)if(!p.isAi&&p.isConnected)io.to(p.id).emit("ayo:state",state(room,p.id,false));for(const id of room.spectators.keys())io.to(id).emit("ayo:state",state(room,null,true));scheduleAi(io,room);}
function other(room:Room,p:Player){return room.players.find((x)=>x.id!==p.id)??null;}
function finish(io:Server,room:Room,winner:Player|null,reason:string, archiveStatus: "completed" | "forfeit-completed" | "host-ended" = "completed"){if(room.phase==="finished")return;room.phase="finished";room.currentPlayerId=null;room.winnerPlayerId=winner?.id??null;room.status=reason;for(const p of room.players)p.result=winner?p.id===winner.id?"Winner":"Runner-up":archiveStatus==="host-ended"?"Ended":"Draw";log(room,{playerId:winner?.id??null,playerName:winner?.name??null,action:"finish",pit:null,detail:reason});void finalizeSession("ayo",room.code,room.createdAt,archiveStatus,archive(room),{winner:winner?.name??null,players:room.players.length,mode:room.matchMode,durationMs:Date.now()-(room.startedAt??room.createdAt)});emit(io,room);io.emit("platform:game-finished",{id:`ayo-${room.code}-${room.startedAt??room.createdAt}-${room.actionSequence}`,game:"ayo",gameTitle:"Ayo",code:room.code,status:"game-finished",winner:winner?.name??null,message:reason,at:room.updatedAt});}
function maybeFinish(io:Server,room:Room):boolean{const current=room.players.find((p)=>p.id===room.currentPlayerId);if(!current)return false;if (hasSeeds(room.pits,current.seat)) {
  // Only an empty row triggers the established sweep. A relay guard cannot award points.
  if (!legalAyoPits(room.pits,current.seat).length) room.status="No relay can finish. The host can end the game without a result.";
  return false;
 }
 const opponent=other(room,current);if(!opponent)return false;const remaining=room.pits.reduce((a,b)=>a+b,0);opponent.captured+=remaining;room.pits.fill(0);const winner=room.players[0].captured===room.players[1].captured?null:room.players[0].captured>room.players[1].captured?room.players[0]:room.players[1];finish(io,room,winner,winner?`${winner.name} wins Ayo ${winner.captured}-${other(room,winner)?.captured??0}.`:`Ayo ends level ${room.players[0].captured}-${room.players[1].captured}.`);return true;}
function play(io:Server,room:Room,p:Player,pit:number){if(room.phase!=="playing")return "Ayo is not currently in play.";if(room.currentPlayerId!==p.id)return "It is not your turn.";if(!Number.isInteger(pit)||!ownsHouse(p.seat,pit))return "Choose one of your six houses.";const legal=legalAyoPits(room.pits,p.seat);if(!legal.includes(pit)){
  if(!room.pits[pit])return "That house is empty.";
  return sowAyo(room.pits,p.seat,pit)?"That move must feed the opponent.":"This relay cannot finish. Choose another house.";
 }
 const before=room.pits[pit];const result=sowAyo(room.pits,p.seat,pit);if(!result)return "That Ayo move is unavailable.";room.pits=result.pits;p.captured+=result.captured;log(room,{playerId:p.id,playerName:p.name,action:"sow",pit,detail:`${p.name} sowed ${before} seed${before===1?"":"s"} from house ${p.seat===0?pit+1:pit-5}.`});if(result.captured)log(room,{playerId:p.id,playerName:p.name,action:"capture",pit:result.last,detail:`${p.name} captured ${result.captured} seed${result.captured===1?"":"s"}.`});const opponent=other(room,p);room.currentPlayerId=opponent?.id??null;room.status=opponent?`${opponent.name} to sow.`:"Ayo continues.";const finished=maybeFinish(io,room);if(!finished)emit(io,room);return null;}
function choose(room:Room,p:Player){const legal=legalAyoPits(room.pits,p.seat);if(!legal.length)return -1;if(p.aiDifficulty==="easy")return legal[Math.floor(Math.random()*legal.length)];const scored=legal.map((pit)=>({pit,result:sowAyo(room.pits,p.seat,pit)})).sort((a,b)=>(b.result?.captured??0)-(a.result?.captured??0));if(p.aiDifficulty==="hard"){const safe=scored.find((item)=>{if(!item.result)return false;const opponentSeat=p.seat===0?1:0;return hasSeeds(item.result.pits,opponentSeat);});if(safe)return safe.pit;}return scored[0]?.pit??legal[0];}
function scheduleAi(io:Server,room:Room){const old=aiTimers.get(room.code);if(old){clearTimeout(old);aiTimers.delete(room.code);}if(room.phase!=="playing")return;const p=room.players.find((x)=>x.id===room.currentPlayerId);if(!p?.isAi)return;aiTimers.set(room.code,setTimeout(()=>{if(room.phase!=="playing"||room.currentPlayerId!==p.id)return;const pit=choose(room,p);if(pit>=0)play(io,room,p,pit);else maybeFinish(io,room);},800));}
export function getAyoRoomCount(){return [...rooms.values()].filter((room)=>room.phase!=="finished"&&(room.players.some((p)=>!p.isAi&&p.isConnected)||room.spectators.size>0)).length;}
export function getAyoChatIdentity(c:string,socketId:string){const room=rooms.get(cleanCode(c));if(!room)return null;const p=room.players.find((x)=>x.id===socketId&&x.isConnected);if(p)return{name:p.name,role:"player" as const};const s=room.spectators.get(socketId);return s?{name:s,role:"spectator" as const}:null;}
export function registerAyoHandlers(io:Server,socket:Socket){
 socket.on("ayo:create",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const c=cleanCode(payload?.code)||randomBytes(3).toString("hex").toUpperCase();if(rooms.has(c)&&rooms.get(c)?.phase!=="finished")return ack({ok:false,reason:"That Ayo room already exists."});const n=cleanName(payload?.playerName);if(!n)return ack({ok:false,reason:"Enter a player name."});const p:Player={id:socket.id,reconnectToken:token(),name:n,isHost:true,isAi:false,aiDifficulty:null,isConnected:true,seat:0,captured:0,result:null};const room:Room={code:c,createdAt:Date.now(),startedAt:null,updatedAt:Date.now(),phase:"lobby",matchMode:mode(payload?.matchMode),players:[p],spectators:new Map(),pits:Array(12).fill(4),currentPlayerId:null,winnerPlayerId:null,status:"Waiting for one more player.",actionSequence:0,actionLog:[]};rooms.set(c,room);emit(io,room);ack({ok:true,code:c,playerId:p.id,reconnectToken:p.reconnectToken,state:state(room,p.id,false)});});
 socket.on("ayo:join",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));if(!room)return ack({ok:false,reason:"Ayo room not found."});if(room.phase!=="lobby"||room.players.length>=2)return ack({ok:false,reason:"That Ayo board is full or already started."});
 const account = getProgressionSocketIdentity(socket.id);
 if (room.players.some(p => p.id === socket.id) || (account && roomHasReservedAccount(room.players, account.accountId)))
   return ack({ok:false, reason:"You already have a seat at this board."});
 const n=cleanName(payload?.playerName);if(!n)return ack({ok:false,reason:"Enter a player name."});const p:Player={id:socket.id,reconnectToken:token(),name:n,isHost:false,isAi:false,aiDifficulty:null,isConnected:true,seat:1,captured:0,result:null};room.spectators.delete(socket.id);room.players.push(p);emit(io,room);ack({ok:true,code:room.code,playerId:p.id,reconnectToken:p.reconnectToken,state:state(room,p.id,false)});});
 socket.on("ayo:reconnect",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));const t=typeof payload?.reconnectToken==="string"?payload.reconnectToken.trim().toUpperCase():"";const p=room?.players.find((x)=>x.reconnectToken===t&&!x.isAi);if(!room||!p)return ack({ok:false,reason:"That saved Ayo seat is not available."});const account = getProgressionSocketIdentity(socket.id);
 if (!canRecoverPlayerSeat(p, socket.id))
   return ack({ok:false, reason:"Sign in to the original Ayo account to recover this seat."});
 const others = room.players.filter(other => other !== p);
 if (others.some(other => other.id === socket.id) || (account && roomHasReservedAccount(others, account.accountId)))
   return ack({ok:false, reason:"You already have another seat at this board."});
 room.spectators.delete(socket.id);
 const old=p.id;
 for (const entry of room.actionLog) if (entry.playerId === old) entry.playerId = socket.id;
 p.id=socket.id;p.isConnected=true;if(room.currentPlayerId===old)room.currentPlayerId=p.id;if(room.winnerPlayerId===old)room.winnerPlayerId=p.id;emit(io,room);ack({ok:true,code:room.code,playerId:p.id,reconnectToken:p.reconnectToken,state:state(room,p.id,false)});});
 socket.on("ayo:spectate",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));if(!room)return ack({ok:false,reason:"Ayo room not found."});if(room.players.some(p=>p.id===socket.id))return ack({ok:false,reason:"You already have a seat at this board."});room.spectators.set(socket.id,cleanName(payload?.playerName)||"Spectator");emit(io,room);ack({ok:true,state:state(room,null,true)});});
 socket.on("ayo:add-ai",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));const host=room?.players.find((x)=>x.id===socket.id&&x.isConnected&&x.isHost);if(!room||!host)return ack({ok:false,reason:"Only the host can add AI."});if(room.matchMode==="ranked")return ack({ok:false,reason:"Ranked Ayo is human vs human."});if(room.phase!=="lobby"||room.players.length>=2)return ack({ok:false,reason:"Ayo has two seats."});const used=new Set(room.players.map((p)=>p.name));const n=AI_NAMES.find((x)=>!used.has(x))??`AI ${room.players.length + 1}`;room.players.push({id:`ayo-ai-${token()}`,reconnectToken:"",name:n,isHost:false,isAi:true,aiDifficulty:difficulty(payload?.difficulty),isConnected:true,seat:1,captured:0,result:null});emit(io,room);ack({ok:true});});
 socket.on("ayo:remove-ai",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));const host=room?.players.find((x)=>x.id===socket.id&&x.isConnected&&x.isHost);if(!room||!host||room.phase!=="lobby")return ack({ok:false,reason:"Only the host can remove AI before play."});room.players=room.players.filter((x)=>!(x.id===payload?.playerId&&x.isAi));emit(io,room);ack({ok:true});});
 socket.on("ayo:start",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));const host=room?.players.find((x)=>x.id===socket.id&&x.isConnected&&x.isHost);if(!room||!host)return ack({ok:false,reason:"Only the host can start Ayo."});if(room.phase!=="lobby"&&room.phase!=="finished")return ack({ok:false,reason:"The current match is already in progress."});if(room.players.length!==2)return ack({ok:false,reason:"Ayo needs exactly two players."});if(room.matchMode==="ranked"&&room.players.some((p)=>p.isAi))return ack({ok:false,reason:"Ranked Ayo requires two human players."});if (room.players.some(player => !player.isConnected)) return ack({ok:false,reason:"Wait for both players to reconnect."});
 room.actionLog = [];
 room.actionSequence = 0;
 room.pits=Array(12).fill(4);room.players.forEach((p)=>{p.captured=0;p.result=null});room.phase="playing";room.startedAt=Math.max(Date.now(),(room.startedAt??0)+1);room.currentPlayerId=room.players[0].id;room.winnerPlayerId=null;room.status=`${room.players[0].name} to sow.`;log(room,{playerId:null,playerName:null,action:"start",pit:null,detail:"Traditional Yoruba Ayo started with four seeds in each house."});emit(io,room);ack({ok:true});});
 socket.on("ayo:sow", (payload, ack) => {
   if (typeof ack !== "function") return;
   const room = rooms.get(cleanCode(payload?.code));
   const player = room?.players.find(p => p.id === socket.id && p.isConnected && !p.isAi);
   if (!room || !player) return ack({ok:false, reason:"Ayo seat not found."});
   // Reject buffered taps even if the same player has the turn again.
   if (room.startedAt !== payload.startedAt || room.actionSequence !== payload.sequence) {
     return ack({ok:false, reason:"This Ayo board has changed. Refresh to restore your seat."});
   }
   const reason = play(io, room, player, payload.pit);
   ack(reason ? {ok:false, reason} : {ok:true});
 });
 socket.on("ayo:forfeit",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));const p=room?.players.find((x)=>x.id===socket.id&&x.isConnected&&!x.isAi);if(!room||!p)return ack({ok:false,reason:"Ayo seat not found."});if(room.phase!=="playing" || payload.startedAt !== room.startedAt)return ack({ok:false,reason:"There is no matching active game to forfeit."});
 const winner=other(room,p);
 log(room,{playerId:p.id,playerName:p.name,action:"forfeit",pit:null,detail:`${p.name} forfeited.`});
 finish(io,room,winner,winner?`${p.name} forfeited. ${winner.name} wins Ayo.`:`${p.name} forfeited.`,"forfeit-completed");ack({ok:true});});
 socket.on("ayo:end-game",(payload:any,ack:(r:any)=>void)=>{if(typeof ack!=="function")return;const room=rooms.get(cleanCode(payload?.code));const host=room?.players.find((x)=>x.id===socket.id&&x.isConnected&&x.isHost);if(!room||!host)return ack({ok:false,reason:"Only the host can end Ayo."});if(room.phase==="finished" || payload.startedAt!==room.startedAt)return ack({ok:false,reason:"This Ayo room has changed."});finish(io,room,null,`${host.name} ended the Ayo game.`,"host-ended");ack({ok:true});});
 socket.on("ayo:leave",(payload:any,ack?:(r:any)=>void)=>{const room=rooms.get(cleanCode(payload?.code));const p=room?.players.find((x)=>x.id===socket.id);if(p)p.isConnected=false;room?.spectators.delete(socket.id);if(room)emit(io,room);ack?.({ok:true});});
 socket.on("disconnect",()=>{for(const room of rooms.values()){const p=room.players.find((x)=>x.id===socket.id);if(p){p.isConnected=false;emit(io,room);}if(room.spectators.delete(socket.id))emit(io,room);}});
}
export function getAyoLiveRoomSummaries():HalieusLiveRoomSummary[]{return [...rooms.values()].filter((room)=>room.phase!=="finished"&&(room.players.some((p)=>!p.isAi&&p.isConnected)||room.spectators.size>0)).map((room)=>({game:"ayo",gameTitle:"Ayo",code:room.code,phase:room.phase,matchMode:room.matchMode,started:room.phase!=="lobby",createdAt:room.createdAt,startedAt:room.startedAt,updatedAt:room.updatedAt,playerCount:room.players.length,maximumPlayers:2,humanPlayers:room.players.filter((p)=>!p.isAi&&p.isConnected).map((p)=>p.name),
    verifiedAccountIds: verifiedRoomAccountIds(room.players),aiCount:room.players.filter((p)=>p.isAi).length,spectatorCount:room.spectators.size,joinable:room.phase==="lobby"&&room.players.length<2,spectatable:true}));}
/** Administrative preflight includes disconnected recovery rooms, not just discovery. */
/** Read-only credential existence check; never reconnect or replace a seat. */
export function hasAyoRecoverySeat(code: string, token: string): boolean {
  const room = rooms.get(code);
  return !!room && room.players.some(player => !player.isAi && player.reconnectToken === token);
}
/** Internal only: unfinished room reservations include disconnected seats. */
export function hasAyoReservedAccount(accountId: string): boolean {
  const open = [...rooms.values()].filter(room => room.phase !== "finished");
  return open.some(room => roomHasReservedAccount(room.players, accountId));
}
export function getAyoBulkRoomState() {
  const open = [...rooms.values()].filter(room => room.phase !== "finished");
  return { count: open.length, protected: open.filter(room => String(room.matchMode) === "ranked").length,
    rooms: open.map(room => ({ game: "ayo", code: room.code, createdAt: room.createdAt, startedAt: room.startedAt ?? null })) };
}
/** Administrative cancellation is not a completed match. */
export async function closeAyoRoom(io: Server, code: string, createdAt: number, reason: string): Promise<boolean> {
  const room = rooms.get(code);
  if (!room || room.createdAt !== createdAt || room.phase === "finished" || room.matchMode === "ranked") return false;
  const timer = aiTimers.get(code); if (timer) clearTimeout(timer); aiTimers.delete(code);
  rooms.delete(code);
  room.phase = "finished"; room.currentPlayerId = null; room.winnerPlayerId = null;
  room.status = reason; room.updatedAt = Date.now();
  for (const player of room.players) player.result = null;
  const payload = { game: "ayo", code, createdAt, reason };
  for (const player of room.players) if (!player.isAi && player.isConnected) io.to(player.id).emit("platform:room-closed", payload);
  for (const id of room.spectators.keys()) io.to(id).emit("platform:room-closed", payload);
  await finalizeSession("ayo", code, createdAt, "incomplete", archive(room), { winner: null, mode: room.matchMode, cancellation: "owner-closed" });
  return true;
}
export function closeAllAyoRooms(){const count=getAyoRoomCount();for(const timer of aiTimers.values())clearTimeout(timer);aiTimers.clear();rooms.clear();return count;}
