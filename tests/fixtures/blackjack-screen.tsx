import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { BlackjackRebuildScreen } from "../../client/src/games/blackjack/BlackjackRebuildScreen";
import type { BlackjackPublicState } from "../../shared/games/blackjack/types";

const root = createRoot(document.getElementById("root")!);
const noop = () => {};
const theme = {
  pageBackground: "#101923", cardBackground: "#1a2731", secondaryBackground: "#14232d",
  inputBackground: "#111f2b", text: "#f8f8f8", mutedText: "#aebac3", border: "#52616d",
};
const w = window as typeof window & {
  actions: string[];
  showTable: (state: BlackjackPublicState) => void;
};
w.actions = [];
w.showTable = state => flushSync(() => root.render(
  <BlackjackRebuildScreen state={state} connectionStatus="Connected" message="" darkMode={true}
    theme={theme} playerName="Fixture" soundEnabled={false} recoveryKey="PRIOR-SEAT"
    onStart={() => w.actions.push("deal")} onAction={action => w.actions.push(action)}
    onNextRound={() => w.actions.push("next")} onAddAi={noop} onRemoveAi={noop} onLeave={noop}
    onToggleDarkMode={noop} onToggleSound={noop} onToggleFullscreen={noop}
    onForfeit={noop} onEndTable={noop} />
));
