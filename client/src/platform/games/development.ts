import type { GameId } from "./catalog";

/** Internal release-readiness is not the same as catalogue availability or Ranked rating. */
export type GameMaturity = "unassessed" | "beta" | "needs-repair" | "release-candidate" | "stable" | "retired";

export interface GameDevelopmentRecord {
  /** Independent per-game version; never infer it from the HGR platform version. */
  version: string | null;
  maturity: GameMaturity;
  /** Date of a game-specific audited build/owner acceptance, if any. */
  verifiedAt: string | null;
  notes: string;
  /** Scoped test evidence. This is distinct from release or owner acceptance. */
  review?: {
    date: string;
    revision: string;
    checked: string;
    issueIds: readonly number[];
  };
}

const UNASSESSED: GameDevelopmentRecord = {
  version: null,
  maturity: "unassessed",
  verifiedAt: null,
  notes: "Individual version and completion acceptance have not yet been audited.",
};

// A dated source review, not live GitHub status. Only link the issues directly
// relevant to each review. Missing issue links do not mean a game has no bugs.
function reviewed(checked: string, notes: string, issueIds: readonly number[] = [],
  maturity: GameMaturity = "unassessed"): GameDevelopmentRecord {
  return {
    ...UNASSESSED, maturity, notes,
    review: {date: "2026-12-12", revision: "c2324f83cdf1aa4d20ed660fbe566e77ab7f5a4e", checked, issueIds},
  };
}

/** Every supported game has one explicit, independently reviewable entry. */
export const GAME_DEVELOPMENT: Record<GameId, GameDevelopmentRecord> = {
  "mega-board": reviewed("Tile labels, purchases, token groups and tournament replays.",
    "Check tiny targets, all palettes and human tournament finals.", [218, 281, 199, 153]),
  poker: reviewed("Eight seats, side pots, private hands and raise limits.",
    "Check touch and keyboard play across a full table."),
  blackjack: reviewed("Seat access, hidden cards, actions and settled stakes.",
    "Check scrolling and live dealing on a phone."),
  whot: reviewed("Private hands, draw and play, results and host rematch.",
    "Check a last-card win with a full table."),
  ludo: reviewed("Isolated two to four seat Couch engine and separate histories.",
    "Connect pairing and verify recovery before enabling Couch play."),
  "hidden-dictator": reviewed("Hidden roles, votes, policy choices and recovery.",
    "Check voting and results with a full group on phones.", [], "beta"),
  "connect-four": reviewed("Couch pairing, rematches and history recovery.",
    "Confirm consent and reconnection across physical devices.", [191]),
  "word-game": reviewed("Waiting room with enlarged text.", "Check keyboard reach and guess feedback."),
  password: reviewed("Waiting room with enlarged text.", "Check private clues and timer visibility."),
  "anagrams-race": reviewed("Waiting room with enlarged text.", "Check timed input and result order."),
  cheat: reviewed("Waiting room with enlarged text.", "Check hidden hands and challenges."),
  dominoes: reviewed("Waiting room with enlarged text.", "Check tile selection and long chains."),
  ayo: reviewed("Seed conservation, capture, turn guards and reconnect.",
    "Verify relay moves and touch play on two physical devices.", [112], "needs-repair"),
  "word-board": reviewed("Waiting room with enlarged text.", "Check board placement and rack controls."),
  spar: reviewed("Two to eight seats, suit hints, revokes and penalties.",
    "Check turn direction and stone totals on phones.", [282, 288], "beta"),
};

export const GAME_MATURITY_LABEL: Record<GameMaturity, string> = {
  unassessed: "Not assessed",
  beta: "Beta",
  "needs-repair": "Needs repair",
  "release-candidate": "Release candidate",
  stable: "Stable — verified",
  retired: "Retired",
};
