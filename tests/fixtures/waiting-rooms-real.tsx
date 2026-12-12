import React from "react";
import { createRoot } from "react-dom/client";
import { ClassicTableScreen } from "../../client/src/games/classic-table/ClassicTableScreen";
import { WordBoardScreen } from "../../client/src/games/word-board/WordBoardScreen";
import { WordArenaScreen } from "../../client/src/games/word-arena/WordArenaScreen";
import { AyoScreen } from "../../client/src/games/ayo/AyoScreen";
import { TicTacToeCouchPreview } from "../../client/src/games/tic-tac-toe/TicTacToeCouchPreview";

const root = createRoot(document.getElementById("root")!);
const fixture = window as typeof window & {
  showLobby:(game:string,gameTitle:string,count:number)=>void;
  started:string[];
};
fixture.started = [];
fixture.showLobby = (game,gameTitle,count) => {
  const players = Array.from({length:count},(_,seat)=>({
    id:"p"+seat,seat,name:"Longname Player "+(seat+1),isConnected:true,isHost:seat===0,
    isAi:false,aiDifficulty:null,score:0,captured:0,result:null,team:seat%2?"gold":"violet"
  }));
  const state = {
    game, gameTitle, code:"HGR112", phase:"lobby", players, viewerPlayerId:"p0", matchMode:"casual",
    isSpectator:false, viewerAttempts:[], aiCount:0, viewerTiles:[], rack:[], bagCount:100,
    board:[], actionLog:[], pits:Array(12).fill(4), startedAt:null, currentPlayerId:null
  };
  const props = {state,connectionStatus:"Connected",message:"",darkMode:true,soundEnabled:false,
    theme:{pageBackground:"#101923",secondaryBackground:"#14232d",inputBackground:"#202531",
      cardBackground:"#1a2731",text:"#f8f8f8",mutedText:"#aebac3",border:"#52616d"},
    onStart:()=>fixture.started.push(game), onLeave:()=>{}};
  const Screen: React.ComponentType<any> = game==="ayo"?AyoScreen:game==="word-board"?WordBoardScreen:
    game==="cheat"||game==="dominoes"?ClassicTableScreen:WordArenaScreen;
  root.render(game==="tic-tac-toe"
    ? <div className="halieus-create-backdrop halieus-viewport-overlay">
        <TicTacToeCouchPreview accountId="waiting-fixture" onClose={()=>fixture.started.push(game)}/>
      </div>
    : <Screen key={game} {...props}/>);
};
