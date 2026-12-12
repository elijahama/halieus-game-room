import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {WhotRebuildScreen} from "../../client/src/games/whot/WhotRebuildScreen";
import {GAME_BY_ID} from "../../client/src/platform/games/catalog";
import type {WhotPublicState} from "../../shared/games/whot/types";

const root = createRoot(document.getElementById("root")!);
const noop = () => {};
const fixture = window as typeof window & {
  renderWhot:(s:WhotPublicState)=>void;
  actions:string[];
  accent:string;
};
fixture.actions = [];
fixture.accent = GAME_BY_ID.whot.accent;
fixture.renderWhot = state => flushSync(()=>root.render(
  <WhotRebuildScreen state={state} playerName="Fixture" recoveryKey={null}
    connectionStatus="Connected" message="" darkMode soundEnabled={false}
    theme={{pageBackground:"#101923",secondaryBackground:"#14232d",inputBackground:"#202531",
      cardBackground:"#1a2731",text:"#f8f8f8",mutedText:"#aebac3",border:"#52616d"}}
    onToggleFullscreen={noop} onToggleDarkMode={noop} onToggleSound={noop} onStart={()=>fixture.actions.push("start")}
    onAddAi={noop} onRemoveAi={noop} onAutopilotChange={noop} onEndGame={noop}
    onForfeit={noop} onLeave={()=>fixture.actions.push("leave")} onDraw={()=>fixture.actions.push("draw")}
    onPlay={(id,shape)=>fixture.actions.push(shape?id+":"+shape:id)}/>
));
