import {useMemo,useState} from "react";
import {reconstructTicTacToeReplay,type HgrReplayTrack} from "../../../../shared/platform/game-replay";
export function TicTacToeReplayViewer({track}:{track:Extract<HgrReplayTrack,{kind:"tic-tac-toe-board"}>}){
 const states=useMemo(()=>{try{return reconstructTicTacToeReplay(track);}catch{return null;}},[track]);
 const [step,setStep]=useState(0);
 if(!states)return <p role="alert">This board replay is invalid. Use the recorded action timeline instead.</p>;
 const last=states.length-1,current=Math.min(step,last),state=states[current];
 return <section aria-label="Tic-Tac-Toe board replay" className="modern-form">
  <p role="status">{track.size}×{track.size} · Move {current} of {last} · {state.outcome==="won"?state.winner+" wins":state.outcome==="draw"?"Draw":state.next+" to play"}</p>
  <div role="grid" aria-label="Recorded board" style={{display:"grid",gridTemplateColumns:"repeat("+track.size+",minmax(0,1fr))",gap:6,width:"min(100%,360px)",margin:"0 auto"}}>
   {state.board.map((cell,i)=><div key={i} role="gridcell" aria-label={"Row "+(Math.floor(i/track.size)+1)+", column "+(i%track.size+1)+", "+(cell??"empty")} style={{display:"grid",placeItems:"center",aspectRatio:"1",border:"1px solid currentColor",borderRadius:8,fontWeight:700,fontSize:"clamp(18px,5vw,34px)",outline:state.winningLine.includes(i)?"2px solid currentColor":undefined}}>{cell??""}</div>)}
  </div>
  <div className="hgr-history-actions" style={{flexWrap:"wrap"}}>
   <button type="button" disabled={current===0} onClick={()=>setStep(0)}>First</button>
   <button type="button" disabled={current===0} onClick={()=>setStep(current-1)}>Previous move</button>
   <button type="button" disabled={current===last} onClick={()=>setStep(current+1)}>Next move</button>
   <button type="button" disabled={current===last} onClick={()=>setStep(last)}>Last</button>
  </div>
  <label>Move position<input type="range" min={0} max={last} value={current} onChange={e=>setStep(Number(e.target.value))}/></label>
 </section>;
}
