import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { PokerScreen } from "../../client/src/games/poker/PokerScreen";
import type { PokerPublicState } from "../../client/src/games/poker/types";

const root = createRoot(document.getElementById("root")!);
const noop = () => {};
const theme = {
  pageBackground: "#101923", cardBackground: "#1a2731", secondaryBackground: "#14232d",
  inputBackground: "#111f2b", text: "#f8f8f8", mutedText: "#aebac3", border: "#52616d",
};
const w = window as typeof window & {
  pokerActions: [string, number | null][];
  showTable: (state: PokerPublicState, connection?: string) => void;
};
w.pokerActions = [];
w.showTable = (state, connection = "Connected") => flushSync(() => root.render(
  <PokerScreen state={state} connectionStatus={connection} message="" darkMode={true}
    theme={theme} soundEnabled={false} recoveryKey="FIXTURE-SEAT" isUpdatingAutopilot={false}
    onAction={(action, amount) => w.pokerActions.push([action, amount ?? null])}
    onStart={noop} onNextHand={noop} onAutopilotChange={noop} onAiDifficultyChange={noop}
    onToggleDarkMode={noop} onToggleSound={noop} onToggleFullscreen={noop}
    onAddAi={noop} onRemoveAi={noop} onForfeit={noop} onEndTable={noop}
    onLeave={noop} onOpenLeaderboard={noop} roomActivity={<p>Fixture chat</p>} />
));
