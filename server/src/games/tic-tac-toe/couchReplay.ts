import { gameHistory } from "../../platform/game-history.js";
import { createFinishedTimelineReplay } from "../../platform/game-replay-timeline.js";
import type { TicTacToeCouchRoom } from "./couchRoom.js";

type RecordPayload=ReturnType<TicTacToeCouchRoom["archivePayload"]>;
export function buildTicTacToeCouchReplay(p:RecordPayload){
 if(p.phase!=="finished"||p.startedAt===null||p.finishedAt===null||!p.state||p.state.outcome==="playing")throw Error("Only completed Tic-Tac-Toe matches may be replayed.");
 return createFinishedTimelineReplay({
  gameId:"tic-tac-toe",matchId:p.code+"-"+p.startedAt,roomCode:p.code,startedAt:p.startedAt,finishedAt:p.finishedAt,phase:"finished",
  players:p.players.map(seat=>({id:seat.id,name:seat.name,result:p.state!.winner===null?"Draw":p.state!.winner===seat.mark?"Win":"Loss"})),
  actions:p.actionLog.map((m,i)=>({sequence:m.sequence,at:m.at,turn:i+1,category:"move",actorId:m.playerId,description:m.mark+" placed at row "+(Math.floor(m.index/p.size)+1)+", column "+(m.index%p.size+1)+" ("+p.size+"×"+p.size+")"}))
 });
}
export function recordTicTacToeCouchReplay(p:RecordPayload,history=gameHistory){
 return history.record(buildTicTacToeCouchReplay(p),p.players.map(seat=>seat.progressionIdentity.accountId));
}
