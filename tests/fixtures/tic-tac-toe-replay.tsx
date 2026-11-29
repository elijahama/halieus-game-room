import React from "react";
import {createRoot} from "react-dom/client";
import {TicTacToeReplayViewer} from "../../client/src/games/tic-tac-toe/TicTacToeReplayViewer";
import type {HgrReplayTrack} from "../../shared/platform/game-replay";
const size=Number(new URLSearchParams(location.search).get("size")) as 3|4|5;
const frames=Array.from({length:2*size-1},(_,i)=>({index:i%2===0?i/2:size+(i-1)/2,mark:(i%2===0?"X":"O") as "X"|"O",sequence:i+1,at:1000+i}));
const track:Extract<HgrReplayTrack,{kind:"tic-tac-toe-board"}>={kind:"tic-tac-toe-board",size,starting:"X",frames,truncated:false};
createRoot(document.getElementById("fixture")!).render(<main style={{maxWidth:"min(600px,100%)",margin:"0 auto"}}><TicTacToeReplayViewer track={track}/></main>);
