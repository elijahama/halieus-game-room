import type { BoardSize, GameState, Mark } from "./rules.js";
export type TicTacToeCouchSnapshot = Readonly<{
  code:string;game:"tic-tac-toe";playStyle:"couch-coop";matchMode:"casual";
  phase:"lobby"|"playing"|"finished"|"closed";size:BoardSize;series:number;actionSequence:number;hostConnected:boolean;
  seats:readonly Readonly<{id:string;mark:Mark;name:string}>[];state:GameState|null;consentWithdrawn:boolean;
}>;
export type TicTacToeCouchResponse={ok:boolean;reason?:string;game:"tic-tac-toe";code:string;reconnectToken:string;state:TicTacToeCouchSnapshot};
