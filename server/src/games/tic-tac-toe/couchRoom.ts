import { randomUUID, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import type { TicTacToeCouchSnapshot } from "../../../../shared/games/tic-tac-toe/couchTypes.js";
export type { TicTacToeCouchSnapshot } from "../../../../shared/games/tic-tac-toe/couchTypes.js";
import { newGame, play, finalResultCandidate, type BoardSize, type GameState, type Mark } from "../../../../shared/games/tic-tac-toe/rules.js";

/** Internal room primitive only. No public sockets, catalogue entry or archive writes.
 * All actor identities must come from the authenticated server transport.
 * The future integration must atomically reserve accounts across all game rooms.
 */
export type CouchActor = Readonly<{accountId:string;socketId:string;beta?:boolean}>;
export type CouchPair = Readonly<{game:string;boardSize?:number;hostAccountId:string;guestAccountId:string}>;
type Seat = Readonly<{id:string;mark:Mark;name:string}>;
type Phase = "lobby"|"playing"|"finished"|"closed";
export type TicTacToeCheckpoint={version:1;code:string;createdAt:number;hostAccountId:string;guestAccountId:string;size:BoardSize;seats:readonly Seat[];recoveryDigest:string;phase:Phase;series:number;sequence:number;withdrawn:boolean;startedAt:number|null;finishedAt:number|null;moves:{index:number;mark:Mark;sequence:number;at:number}[]};
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");
function requireCondition(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message);}
function sameSecret(a:string,b:string):boolean{
  const left=Buffer.from(a),right=Buffer.from(b);
  return left.length===right.length&&timingSafeEqual(left,right);
}
function copyState(state:GameState|null):GameState|null{
  return state?{...state,board:[...state.board],winningLine:[...state.winningLine]}:null;
}
export class TicTacToeCouchRoom {
  readonly code:string;
  readonly createdAt:number;
  #startedAt:number|null=null;
  #finishedAt:number|null=null;
  #moves:{index:number;mark:Mark;sequence:number;at:number}[]=[];
  readonly #hostAccountId:string;
  readonly #guestAccountId:string;
  readonly #size:BoardSize;
  readonly #seats:readonly Seat[];
  readonly #recoveryToken:string|null;
  readonly #recoveryDigest:string;
  #hostSocketId:string|null;
  #phase:Phase="lobby";
  #state:GameState|null=null;
  #series=0;
  #sequence=0;
  #withdrawn=false;

  constructor(actor:CouchActor,pair:CouchPair,names:{host:string;guest:string},checkpoint?:TicTacToeCheckpoint){
    requireCondition(pair.game==="tic-tac-toe"&&(pair.boardSize===3||pair.boardSize===4||pair.boardSize===5),"Invalid paired game format.");
    requireCondition(typeof pair.hostAccountId==="string"&&pair.hostAccountId.trim()&&typeof pair.guestAccountId==="string"&&pair.guestAccountId.trim()&&pair.hostAccountId!==pair.guestAccountId,"Distinct accounts required.");
    requireCondition(actor.accountId===pair.hostAccountId&&actor.socketId&&!actor.beta,"Authenticated host required.");
    requireCondition(typeof names.host==="string"&&names.host.trim()&&typeof names.guest==="string"&&names.guest.trim(),"Verified display names required.");
    this.#hostAccountId=pair.hostAccountId;this.#guestAccountId=pair.guestAccountId;this.#size=pair.boardSize;
    this.code=checkpoint?.code??randomBytes(6).toString("hex").toUpperCase();this.createdAt=checkpoint?.createdAt??Date.now();
    this.#hostSocketId=checkpoint?null:actor.socketId;
    this.#recoveryToken=checkpoint?null:randomBytes(24).toString("hex");
    this.#recoveryDigest=checkpoint?.recoveryDigest??digest(this.#recoveryToken!);
    this.#seats=checkpoint?checkpoint.seats.map(seat=>({...seat})):[{id:randomUUID(),mark:"X",name:names.host},{id:randomUUID(),mark:"O",name:names.guest}];
    if(checkpoint){
      this.#phase=checkpoint.phase;this.#series=checkpoint.series;this.#sequence=checkpoint.sequence;this.#withdrawn=checkpoint.withdrawn;
      this.#startedAt=checkpoint.startedAt;this.#finishedAt=checkpoint.finishedAt;this.#moves=checkpoint.moves.map(move=>({...move}));
      if(this.#startedAt!==null){
        let board=newGame(this.#size,"casual",this.#series%2===1?"X":"O");
        for(const move of this.#moves)board=play(board,move.mark,move.index);
        this.#state=board;
      }
    }
  }
  #requireHost(actor:CouchActor){
    requireCondition(!actor.beta&&actor.accountId===this.#hostAccountId&&actor.socketId===this.#hostSocketId,"Host control unavailable.");
    requireCondition(!this.#withdrawn,"Pairing ended.");
  }
  #requireSequence(sequence:number){
    requireCondition(Number.isSafeInteger(sequence)&&sequence===this.#sequence,"Stale action.");
  }
  snapshot():TicTacToeCouchSnapshot{
    return {code:this.code,game:"tic-tac-toe",playStyle:"couch-coop",matchMode:"casual",phase:this.#phase,size:this.#size,series:this.#series,actionSequence:this.#sequence,hostConnected:this.#hostSocketId!==null,seats:this.#seats.map(seat=>({...seat})),state:copyState(this.#state),consentWithdrawn:this.#withdrawn};
  }
  /** Only a trusted host response may include this private recovery credential. */
  hostRecoveryToken(actor:CouchActor):string{this.#requireHost(actor);requireCondition(this.#recoveryToken,"Recovery key is issued only on initial pairing.");return this.#recoveryToken;}
  start(actor:CouchActor,sequence:number):TicTacToeCouchSnapshot{
    this.#requireHost(actor);this.#requireSequence(sequence);
    requireCondition(this.#phase==="lobby"||this.#phase==="finished","Series already running.");
    // Stable X/O seats; alternate the opening mark across completed series.
    this.#state=newGame(this.#size,"casual",this.#series%2===0?"X":"O");
    this.#startedAt=Math.max(Date.now(),(this.#startedAt??this.createdAt)+1);
    this.#finishedAt=null;this.#moves=[];
    this.#series++;this.#sequence++;this.#phase="playing";return this.snapshot();
  }
  move(actor:CouchActor,index:number,sequence:number):TicTacToeCouchSnapshot{
    this.#requireHost(actor);this.#requireSequence(sequence);
    requireCondition(this.#phase==="playing"&&this.#state,"No active series.");
    // The authoritative rules select the current mark. Clients never choose a seat.
    const next=play(this.#state,this.#state.next,index);
    this.#moves.push({index,mark:this.#state.next,sequence:this.#sequence+1,at:Math.max(Date.now(),this.#startedAt!,this.#moves.at(-1)?.at??0)});
    if(next.outcome!=="playing"){finalResultCandidate(next);this.#phase="finished";this.#finishedAt=Math.max(Date.now(),this.#startedAt!,this.#moves.at(-1)?.at??0); }
    this.#state=next;this.#sequence++;return this.snapshot();
  }
  disconnect(socketId:string):void{if(socketId===this.#hostSocketId){this.#hostSocketId=null;}}
  recover(actor:CouchActor,token:string):TicTacToeCouchSnapshot{
    requireCondition(!this.#withdrawn&&!actor.beta&&actor.accountId===this.#hostAccountId&&actor.socketId&&typeof token==="string"&&/^[a-f0-9]{48}$/.test(token)&&sameSecret(digest(token),this.#recoveryDigest),"Recovery unavailable.");
    this.#hostSocketId=actor.socketId;
    // Invalidate queued input from the previous transport even if it reconnects.
    this.#sequence++;
    return this.snapshot();
  }
  withdraw(actor:CouchActor):TicTacToeCouchSnapshot{
    requireCondition(!actor.beta&&actor.socketId&&(actor.accountId===this.#hostAccountId||actor.accountId===this.#guestAccountId),"Consent unavailable.");
    if(!this.#withdrawn){
      this.#withdrawn=true;this.#sequence++;
      // Completed results survive closure; incomplete matches award no result.
      if(this.#phase!=="finished")this.#phase="closed";
    }
    return this.snapshot();
  }
  /** Private disk checkpoint. The original recovery credential is never persisted. */
  checkpoint():TicTacToeCheckpoint{
    return {version:1,code:this.code,createdAt:this.createdAt,hostAccountId:this.#hostAccountId,guestAccountId:this.#guestAccountId,size:this.#size,seats:this.#seats.map(s=>({...s})),recoveryDigest:this.#recoveryDigest,phase:this.#phase,series:this.#series,sequence:this.#sequence,withdrawn:this.#withdrawn,startedAt:this.#startedAt,finishedAt:this.#finishedAt,moves:this.#moves.map(m=>({...m}))};
  }
  static restore(raw:unknown){
    const c=raw as TicTacToeCheckpoint;
    requireCondition(c&&c.version===1&&/^[A-F0-9]{12}$/.test(c.code)&&/^[a-f0-9]{64}$/.test(c.recoveryDigest)&&Number.isSafeInteger(c.createdAt)&&c.createdAt>0,"Invalid checkpoint identity.");
    requireCondition(["lobby","playing","finished","closed"].includes(c.phase)&&Number.isSafeInteger(c.series)&&c.series>=0&&Number.isSafeInteger(c.sequence)&&c.sequence>=c.series&&typeof c.withdrawn==="boolean","Invalid checkpoint lifecycle.");
    requireCondition(Array.isArray(c.seats)&&c.seats.length===2&&c.seats[0].mark==="X"&&c.seats[1].mark==="O"&&c.seats.every(s=>typeof s.id==="string"&&s.id.length>0&&typeof s.name==="string"&&s.name.trim())&&c.seats[0].id!==c.seats[1].id,"Invalid checkpoint seats.");
    requireCondition(Array.isArray(c.moves)&&c.moves.length<=25&&(c.startedAt===null?c.series===0&&c.moves.length===0:Number.isSafeInteger(c.startedAt)&&c.startedAt>c.createdAt&&c.series>0),"Invalid checkpoint game.");
    let seq=0,at=c.startedAt??0;
    for(const move of c.moves){requireCondition(Number.isSafeInteger(move.sequence)&&move.sequence>seq&&move.sequence<=c.sequence&&Number.isSafeInteger(move.at)&&move.at>=at,"Invalid checkpoint move order.");seq=move.sequence;at=move.at;}
    const room=new TicTacToeCouchRoom({accountId:c.hostAccountId,socketId:"restore"},{game:"tic-tac-toe",boardSize:c.size,hostAccountId:c.hostAccountId,guestAccountId:c.guestAccountId},{host:c.seats[0].name,guest:c.seats[1].name},c);
    const board=room.#state;
    requireCondition(c.phase==="finished"?!!board&&board.outcome!=="playing"&&Number.isSafeInteger(c.finishedAt)&&c.finishedAt!>=at:c.finishedAt===null&&(c.phase==="lobby"?board===null&&!c.withdrawn:c.phase==="playing"?!!board&&board.outcome==="playing"&&!c.withdrawn:c.withdrawn&&(!board||board.outcome==="playing")),"Invalid checkpoint outcome.");
    return room;
  }
  /** Private canonical session record; only the archive adapter may persist it. */
  archivePayload(){
    const state=this.snapshot();
    return {...state,createdAt:this.createdAt,startedAt:this.#startedAt,finishedAt:this.#finishedAt,
      winnerPlayerId:this.#seats.find(p=>p.mark===this.#state?.winner)?.id??null,
      players:this.#seats.map((seat,i)=>({...seat,isAi:false,progressionIdentity:{accountId:this.accountIds()[i],beta:false,activePlayMs:0,lastActionAt:null,lastActionKey:null}})),
      actionLog:this.#moves.map(m=>({...m,action:"place",playerId:this.#seats.find(p=>p.mark===m.mark)!.id}))};
  }
  /** Owner cancellation is not a win or a forfeit. */
  closeByOwner(){
    requireCondition(this.#phase==="lobby"||this.#phase==="playing","Room is not active.");
    this.#withdrawn=true;this.#phase="closed";this.#sequence++;return this.snapshot();
  }
  /** Trusted coordinator only; never serialize account identities. */
  accountIds():readonly string[]{return [this.#hostAccountId,this.#guestAccountId];}
  isHost(actor:CouchActor):boolean{return !actor.beta&&actor.accountId===this.#hostAccountId&&actor.socketId===this.#hostSocketId;}
  /** Internal reservation check; disconnected seats remain reserved until completion/closure.
   * The caller must recheck both accounts before starting another series.
   */
  reserves(accountId:string):boolean{
    return !this.#withdrawn&&(this.#phase==="lobby"||this.#phase==="playing")&&(accountId===this.#hostAccountId||accountId===this.#guestAccountId);
  }
}
