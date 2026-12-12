import React from "react";
import {createRoot} from "react-dom/client";
import {AyoScreen} from "../../client/src/games/ayo/AyoScreen";
import type {AyoPublicState} from "../../shared/games/ayo/types";

const root = createRoot(document.getElementById("root")!);
const noop = () => {};
const fixture = window as typeof window & {
  renderAyo: (state:AyoPublicState, connected?:boolean) => void;
  actions: number[];
};
fixture.actions = [];
fixture.renderAyo = (state, connected=true) => root.render(
  <AyoScreen state={state} connectionStatus={connected?"Connected":"Disconnected"}
    message="" darkMode theme={{pageBackground:"#101923",secondaryBackground:"#14232d",inputBackground:"#202531",cardBackground:"#1a2731",text:"#f8f8f8",mutedText:"#aebac3",border:"#52616d"}}
    soundEnabled={false} onToggleFullscreen={noop} onToggleDarkMode={noop} onToggleSound={noop}
    onStart={noop} onAddAi={noop} onRemoveAi={noop} onSow={pit=>fixture.actions.push(pit)}
    onEndGame={noop} onForfeit={noop} onLeave={noop}
    roomActivity={<section aria-label="Room activity"><p>Table chat</p><input aria-label="Message"/></section>}/>
);
