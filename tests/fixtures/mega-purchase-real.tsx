import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { GameBoard } from "../../client/src/games/mega-board/components/GameBoard";
import { GameSidebar } from "../../client/src/games/mega-board/components/GameSidebar";
import { emptyTradeDraft } from "../../client/src/games/mega-board/types/trade";
import type { GameState } from "../../shared/games/mega-board/game-state";

const theme = {
  cardBackground: "#101d2b", secondaryBackground: "#0a1422",
  text: "#fff", mutedText: "#a4b0c1", border: "#3a536a",
};

declare global {
  interface Window {
    match: GameState;
    act: (action: string, spaceId?: number) => Promise<GameState>;
    busMove?: number;
    spectator: boolean;
    nextState: (value: GameState) => void;
  }
}

function Match() {
  const [gameState, setGameState] = useState(window.match);
  const [signal, setSignal] = useState(0);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  window.nextState = setGameState;
  const playerId = gameState.players[0].id;
  const act = async (action: string, spaceId?: number) => {
    setSubmitting(true);
    try { setGameState(await window.act(action, spaceId)); }
    finally { setSubmitting(false); }
  };
  const common = { gameState, theme, isSpectator: window.spectator };
  return <main className="game-page mega-live-page mega-mobile-participant-mode">
    <div className="game-layout mega-live-layout-v3 mega-mobile-participant-layout">
      <GameBoard {...common} {...{
        playerId, roomCode: "FUNDS1", message: "", darkMode: true,
        onOpenActionPanel: () => setSignal(value => value + 1),
        purchaseManagementOpen: open,
        isResolvingPurchase: submitting,
        onPurchase: () => act("purchase"),
        onDeclinePurchase: () => act("decline-purchase"),
        onBusTicketMove: (position: number) => { window.busMove = position; },
        onSpeedDieBusMove: (distance: number) => { window.busMove = distance; },
        onSpeedDieMrMonopoly: () => { throw new Error("Unexpected bonus during a purchase"); },
      } as any} />
      <div className="right-game-stack">
        <GameSidebar {...common} {...{
          lobby: { playerId, code: "FUNDS1", players: gameState.players },
          connectionStatus: "Connected", tradeDraft: emptyTradeDraft(),
          isBuilding: false, isManagingAsset: submitting,
          onMortgage: (id: number) => act("mortgage", id),
          onSellBuilding: (id: number) => act("sell-building", id),
          onSellDepot: (id: number) => act("sell-depot", id),
          openPanel: "properties", openSignal: signal,
          onOpenChange: (visible: boolean, panel: string) => setOpen(visible && panel === "properties"),
        } as any} />
      </div>
    </div>
  </main>;
}

createRoot(document.getElementById("fixture")!).render(<Match />);
