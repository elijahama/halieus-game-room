import { AdminFeedbackNotice } from "./AdminFeedbackNotice";
import { ActiveMatchNotice } from "./ActiveMatchNotice";
import type { ActiveMatch } from "../../../../shared/platform/active-match";
import { AdminControlLauncher } from "../control/AdminControlLauncher";
import { PreGameShell } from "./PreGameShell";
import { TicTacToeCouchPreview, readTicTacToePairingLink } from "../../games/tic-tac-toe/TicTacToeCouchPreview";
import { CouchPairingPanel, readCouchPairingLink, useCouchCapability, type CouchRoomResponse } from "./CouchPairingPanel";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type {
  HalieusAccountSummary,
  HalieusGameInviteSummary,
  HalieusGameRequestSummary,
  HalieusFriendRequest,
  HalieusGamerScoreLeaderboardEntry,
  HalieusPersonalStats,
  HalieusPlayerDirectoryEntry,
  HalieusQuickPlayProfile,
  HalieusQuickPlayPreference,
} from "../../../../shared/platform/accounts";
import type { BlackjackAiDifficulty, BlackjackMatchMode } from "../../../../shared/games/blackjack/types";
import type { ConnectFourBestOf, ConnectFourMatchMode } from "../../../../shared/games/connect-four/types";
import { DEFAULT_SPAR_CUSTOM, SPAR_REVOKE_PENALTIES, sparCustomCapacity, type SparCustomSettings, type SparTableFormat, type SparMatchMode } from "../../../../shared/games/spar/types";
import type { AyoMatchMode } from "../../../../shared/games/ayo/types";
import type { HiddenDictatorMatchMode } from "../../../../shared/games/hidden-dictator/types";
import type { LudoMatchMode } from "../../../../shared/games/ludo/types";
import type { WhotAiDifficulty, WhotMatchMode } from "../../../../shared/games/whot/types";
import type { HalieusLiveRoomSummary } from "../../../../shared/platform/live-games";
import { rankedFormatFor } from "../../../../shared/platform/rankedFormats";
import type { HalieusRankedLeaderboardSnapshot } from "../../../../shared/platform/rankedLeaderboard";
import type { HalieusGuildInvitation, HalieusGuildMessageNotification } from "../../../../shared/platform/guilds";
import type { WordArenaCreateOptions, WordArenaGameId, WordArenaMatchMode, WordGameMode } from "../../../../shared/games/word-arena/types";
import type { ClassicAiDifficulty, ClassicCreateOptions, ClassicGameId, ClassicMatchMode } from "../../../../shared/games/classic-table/types";
import { accountApi } from "../accounts/api";
import { ACTIVE_GAME_CATALOG, ACTIVE_GAME_IDS, FUTURE_GAME_QUEUE, GAME_BY_ID, TIC_TAC_TOE_PREVIEW, type GameId } from "../games/catalog";
import { filterGameLibrary, type GameLibraryCategory } from "../games/libraryDiscovery";
import { GameLibrarySearchPanel } from "./GameLibrarySearchPanel";
import { RankedMatchHistory } from "./RankedMatchHistory";
import { ThemeButton } from "./ThemeButton";
import { AchievementBar } from "./AchievementBar";
import { fullscreenUnavailableMessage, stableFullscreenAvailable } from "../fullscreen";
import { SkinLibraryButton } from "./SkinLibraryButton";
import { InstallAppButton } from "./InstallAppButton";
import { NotificationPermissionButton } from "./NotificationPermissionButton";
import { useSocialActivityNotifications } from "../socialActivityNotifications";
import { GameInviteDropdown } from "./GameInviteDropdown";
import { SocialRoomDropdown } from "./SocialRoomDropdown";
import { buildInboxTimeline, inboxUnreadCount } from "../inboxTimeline";
import type { HgrSocialActivityNotice } from "../socialActivityTransitions";
import { GuildMessageDropdown } from "./GuildMessageDropdown";
import { incomingGameNotifications, readSeenGameNotifications, saveSeenGameNotifications, type HgrIncomingGameNotification } from "./gameInviteNotifications";
import { GameBrandIcon } from "./GameBrandIcon";
import { GuildsPanel } from "./GuildsPanel";
import { TournamentHub } from "./TournamentHub";
import { HgrIcon } from "./HgrIcon";
import { MegaMatchModePicker } from "./MegaMatchModePicker";
import { HalieusBrandMark } from "./HalieusBrandMark";
import { PlayerIdentityCard, type PlayerIdentityAction } from "./PlayerIdentityCard";
import { themeAtmosphereSymbols, usesCustomAtmosphereEngine, type HalieusThemeMode, type HalieusThemeProfileId } from "../theme";

export type GameSelection = GameId;
export interface SavedSessionSummary { code: string; reconnectToken: string; playerName: string; }
type HomeView = "home" | "games" | "players" | "rankings" | "guilds" | "tournaments";
type DiscoveryShelf = "featured" | "most-played" | "recommended" | "recent" | "friends";

type GameLibraryLayout = "tiles" | "list" | "gallery";
const GAME_LIBRARY_LAYOUT_KEY = "halieus-game-library-layout-v1";
function initialGameLibraryLayout(): GameLibraryLayout {
  const fallback: GameLibraryLayout = typeof window !== "undefined" && window.matchMedia("(max-width: 980px)").matches ? "gallery" : "tiles";
  try {
    // Explicitly saved choices win. Otherwise use Gallery on phones and tablets.
    if (window.localStorage.getItem(GAME_LIBRARY_LAYOUT_KEY) === "gallery") return "gallery";
    if (window.localStorage.getItem(GAME_LIBRARY_LAYOUT_KEY) === "list") return "list";
    if (window.localStorage.getItem(GAME_LIBRARY_LAYOUT_KEY) === "tiles") return "tiles";
    return fallback;
  } catch {
    return fallback;
  }
}

type PokerVariant = "texas-holdem" | "omaha" | "five-card-draw" | "seven-card-stud";

interface HomeScreenProps {
  onCouchPaired?: (room: CouchRoomResponse) => void;
  onReturnActiveMatch?: (match: ActiveMatch) => Promise<string | null>;
  connectionStatus: string; selectedGame: GameSelection; playerName: string; roomCode: string; ranked: boolean; blitz: boolean; freeParkingJackpotEnabled: boolean; message: string;
  recoveryCode: string; pokerRecoveryCode: string; blackjackRecoveryCode: string; whotRecoveryCode: string; ludoRecoveryCode: string; connectFourRecoveryCode: string; ayoRecoveryCode: string; sparRecoveryCode: string; wordBoardRecoveryCode: string; hiddenDictatorRecoveryCode: string;
  savedSession: SavedSessionSummary | null; pokerSavedSession: SavedSessionSummary | null; blackjackSavedSession: SavedSessionSummary | null; whotSavedSession: SavedSessionSummary | null; ludoSavedSession: SavedSessionSummary | null; connectFourSavedSession: SavedSessionSummary | null; ayoSavedSession: SavedSessionSummary | null; sparSavedSession: SavedSessionSummary | null; wordBoardSavedSession: SavedSessionSummary | null; hiddenDictatorSavedSession: SavedSessionSummary | null;
  pokerStartingChips: number; pokerSmallBlind: number; pokerBigBlind: number; pokerMatchMode: "casual" | "ranked"; pokerVariant: PokerVariant; whotMatchMode: WhotMatchMode; ludoMatchMode: LudoMatchMode; blackjackMatchMode: BlackjackMatchMode; connectFourMatchMode: ConnectFourMatchMode; connectFourBestOf: ConnectFourBestOf; ayoMatchMode: AyoMatchMode; hiddenDictatorMatchMode: HiddenDictatorMatchMode;
  isCreating: boolean; isJoining: boolean; isRecovering: boolean; darkMode: boolean; account: HalieusAccountSummary | null; betaMode: boolean; onOpenAccount: () => void; onOpenFeedback?: (id: string) => void;
  theme: { pageBackground: string; cardBackground: string; secondaryBackground: string; inputBackground: string; text: string; mutedText: string; border: string; };
  themeMode: HalieusThemeMode; themeProfileId: HalieusThemeProfileId;
  onToggleDarkMode: () => void; onGameSelect: (game: GameSelection) => void; onPlayerNameChange: (value: string) => void; onRoomCodeChange: (value: string) => void;
  onRecoveryCodeChange: (value: string) => void; onPokerRecoveryCodeChange: (value: string) => void; onBlackjackRecoveryCodeChange: (value: string) => void; onWhotRecoveryCodeChange: (value: string) => void; onLudoRecoveryCodeChange: (value: string) => void; onConnectFourRecoveryCodeChange: (value: string) => void; onAyoRecoveryCodeChange: (value: string) => void; onSparRecoveryCodeChange: (value: string) => void; onWordBoardRecoveryCodeChange: (value: string) => void; onHiddenDictatorRecoveryCodeChange: (value: string) => void;
  onPokerStartingChipsChange: (value: number) => void; onPokerSmallBlindChange: (value: number) => void; onPokerBigBlindChange: (value: number) => void; onPokerMatchModeChange: (value: "casual" | "ranked") => void; onPokerVariantChange: (value: PokerVariant) => void; onWhotMatchModeChange: (value: WhotMatchMode) => void; onLudoMatchModeChange: (value: LudoMatchMode) => void; onBlackjackMatchModeChange: (value: BlackjackMatchMode) => void; onConnectFourMatchModeChange: (value: ConnectFourMatchMode) => void; onConnectFourBestOfChange: (value: ConnectFourBestOf) => void; onAyoMatchModeChange: (value: AyoMatchMode) => void; onHiddenDictatorMatchModeChange: (value: HiddenDictatorMatchMode) => void;
  onGenerateRoomCode: () => void; onOpenLeaderboard: () => void; onOpenPokerLeaderboard: () => void; onMatchModeChange: (mode: "casual" | "ranked" | "blitz") => void; onExitBetaMode?: () => void; onFreeParkingJackpotChange: (value: boolean) => void;
  onCreateGame: (event: FormEvent<HTMLFormElement>) => void; onJoinGame: () => void; onSpectateGame: (expectedRoomCreatedAt?: number) => void; onManualReconnect: () => void; onResumeSavedSession: () => void; onForgetSavedSession: () => void;
  onCreatePoker: (event: FormEvent<HTMLFormElement>) => void; onJoinPoker: () => void; onSpectatePoker: () => void; onManualPokerReconnect: () => void; onResumePokerSession: () => void; onForgetPokerSession: () => void;
  onCreateBlackjack: (event: FormEvent<HTMLFormElement>, options: { aiCount: number; aiDifficulty: BlackjackAiDifficulty }) => void; onJoinBlackjack: () => void; onSpectateBlackjack: () => void; onManualBlackjackReconnect: () => void; onResumeBlackjackSession: () => void; onForgetBlackjackSession: () => void;
  onCreateWhot: (event: FormEvent<HTMLFormElement>, options: { aiCount: number; aiDifficulty: WhotAiDifficulty }) => void; onJoinWhot: () => void; onSpectateWhot: () => void; onManualWhotReconnect: () => void; onResumeWhotSession: () => void; onForgetWhotSession: () => void;
  onCreateLudo: (event: FormEvent<HTMLFormElement>) => void; onJoinLudo: () => void; onSpectateLudo: () => void; onManualLudoReconnect: () => void; onResumeLudoSession: () => void; onForgetLudoSession: () => void;
  onCreateConnectFour: (event: FormEvent<HTMLFormElement>) => void; onJoinConnectFour: () => void; onSpectateConnectFour: () => void; onManualConnectFourReconnect: () => void; onResumeConnectFourSession: () => void; onForgetConnectFourSession: () => void;
  onCreateAyo: (event: FormEvent<HTMLFormElement>) => void; onJoinAyo: () => void; onSpectateAyo: () => void; onManualAyoReconnect: () => void; onResumeAyoSession: () => void; onForgetAyoSession: () => void;
  onCreateSpar: (event: FormEvent<HTMLFormElement>, tableFormat: SparTableFormat, matchMode: SparMatchMode, customSettings?: SparCustomSettings) => void; onJoinSpar: () => void; onSpectateSpar: () => void; onManualSparReconnect: () => void; onResumeSparSession: () => void; onForgetSparSession: () => void;
  onCreateWordBoard: (event: FormEvent<HTMLFormElement>, options: { dictionaryMode: "standard" | "challenge" | "open" }) => void; onJoinWordBoard: () => void; onSpectateWordBoard: () => void; onManualWordBoardReconnect: () => void; onResumeWordBoardSession: () => void; onForgetWordBoardSession: () => void;
  onCreateHiddenDictator: (event: FormEvent<HTMLFormElement>) => void; onJoinHiddenDictator: () => void; onSpectateHiddenDictator: () => void; onManualHiddenDictatorReconnect: () => void; onResumeHiddenDictatorSession: () => void; onForgetHiddenDictatorSession: () => void;
  classicRecoveryCodes: Record<ClassicGameId, string>; classicSavedSessions: Record<ClassicGameId, SavedSessionSummary | null>; classicMatchModes: Record<ClassicGameId, ClassicMatchMode>;
  onClassicRecoveryCodeChange: (game: ClassicGameId, value: string) => void; onClassicMatchModeChange: (game: ClassicGameId, value: ClassicMatchMode) => void; onCreateClassic: (game: ClassicGameId, event: FormEvent<HTMLFormElement>, options: ClassicCreateOptions) => void; onJoinClassic: (game: ClassicGameId) => void; onSpectateClassic: (game: ClassicGameId) => void; onManualClassicReconnect: (game: ClassicGameId) => void; onResumeClassicSession: (game: ClassicGameId) => void; onForgetClassicSession: (game: ClassicGameId) => void;
  wordArenaSavedSessions: Record<WordArenaGameId, SavedSessionSummary | null>; wordArenaRecoveryCodes: Record<WordArenaGameId, string>;
  onWordArenaRecoveryCodeChange: (game: WordArenaGameId, value: string) => void; onCreateWordArena: (game: WordArenaGameId, event: FormEvent<HTMLFormElement>, options: WordArenaCreateOptions) => void; onJoinWordArena: (game: WordArenaGameId) => void; onSpectateWordArena: (game: WordArenaGameId) => void; onManualWordArenaReconnect: (game: WordArenaGameId) => void; onResumeWordArenaSession: (game: WordArenaGameId) => void; onForgetWordArenaSession: (game: WordArenaGameId) => void;
}

const GAMES = ACTIVE_GAME_CATALOG;
const GAME_GROUPS = [
  { id: "board", label: "Board & Strategy", description: "Long-form tables, races and head-to-head board play." },
  { id: "social", label: "Social & Party", description: "Conversation-led games built around the room." },
  { id: "cards", label: "Cards & Casino", description: "Hands, tables and quick repeat rounds." },
] as const;
const RANKED_HUB_GAMES: GameId[] = [
  "mega-board",
  "poker",
  "blackjack",
  "whot",
  "ludo",
  "connect-four",
  "ayo",
  "hidden-dictator",
  "cheat",
  "dominoes",
  "word-game",
  "password",
  "anagrams-race",
];
const EMPTY_STATS: HalieusPersonalStats = { played: 0, wins: 0, winRate: 0, byGame: GAMES.map((game) => ({ game: game.id, gameTitle: game.name, played: 0, wins: 0, winRate: 0 })), recent: [] };

function isRawNetworkFetchError(value: string): boolean {
  return /^(failed to fetch|load failed|networkerror when attempting to fetch resource\.?|network request failed)$/i.test(value.trim());
}

export function HomeScreen(props: HomeScreenProps) {
  const {
    connectionStatus, selectedGame, playerName, roomCode, ranked, blitz, freeParkingJackpotEnabled, message,
    recoveryCode, pokerRecoveryCode, blackjackRecoveryCode, whotRecoveryCode, ludoRecoveryCode, connectFourRecoveryCode, ayoRecoveryCode, sparRecoveryCode, wordBoardRecoveryCode, hiddenDictatorRecoveryCode,
    savedSession, pokerSavedSession, blackjackSavedSession, whotSavedSession, ludoSavedSession, connectFourSavedSession, ayoSavedSession, sparSavedSession, wordBoardSavedSession, hiddenDictatorSavedSession,
    pokerStartingChips, pokerSmallBlind, pokerBigBlind, pokerMatchMode, pokerVariant, whotMatchMode, ludoMatchMode, blackjackMatchMode, connectFourMatchMode, connectFourBestOf, ayoMatchMode, hiddenDictatorMatchMode,
    isCreating, isJoining, isRecovering, darkMode, account, betaMode, onOpenAccount, onOpenFeedback, onReturnActiveMatch, theme, themeMode, themeProfileId, onToggleDarkMode, onGameSelect, onPlayerNameChange, onRoomCodeChange,
    onRecoveryCodeChange, onPokerRecoveryCodeChange, onBlackjackRecoveryCodeChange, onWhotRecoveryCodeChange, onLudoRecoveryCodeChange, onConnectFourRecoveryCodeChange, onAyoRecoveryCodeChange, onSparRecoveryCodeChange, onWordBoardRecoveryCodeChange, onHiddenDictatorRecoveryCodeChange,
    onPokerStartingChipsChange, onPokerSmallBlindChange, onPokerBigBlindChange, onPokerMatchModeChange, onPokerVariantChange, onWhotMatchModeChange, onLudoMatchModeChange, onBlackjackMatchModeChange, onConnectFourMatchModeChange, onConnectFourBestOfChange, onAyoMatchModeChange, onHiddenDictatorMatchModeChange,
    onGenerateRoomCode, onOpenLeaderboard, onOpenPokerLeaderboard, onMatchModeChange, onFreeParkingJackpotChange,
    onCreateGame, onJoinGame, onSpectateGame, onManualReconnect, onResumeSavedSession, onForgetSavedSession,
    onCreatePoker, onJoinPoker, onSpectatePoker, onManualPokerReconnect, onResumePokerSession, onForgetPokerSession,
    onCreateBlackjack, onJoinBlackjack, onSpectateBlackjack, onManualBlackjackReconnect, onResumeBlackjackSession, onForgetBlackjackSession,
    onCreateWhot, onJoinWhot, onSpectateWhot, onManualWhotReconnect, onResumeWhotSession, onForgetWhotSession,
    onCreateLudo, onJoinLudo, onSpectateLudo, onManualLudoReconnect, onResumeLudoSession, onForgetLudoSession,
    onCreateConnectFour, onJoinConnectFour, onSpectateConnectFour, onManualConnectFourReconnect, onResumeConnectFourSession, onForgetConnectFourSession,
    onCreateAyo, onJoinAyo, onSpectateAyo, onManualAyoReconnect, onResumeAyoSession, onForgetAyoSession, onCreateSpar, onJoinSpar, onSpectateSpar, onManualSparReconnect, onResumeSparSession, onForgetSparSession,
    onCreateWordBoard, onJoinWordBoard, onSpectateWordBoard, onManualWordBoardReconnect, onResumeWordBoardSession, onForgetWordBoardSession,
    onCreateHiddenDictator, onJoinHiddenDictator, onSpectateHiddenDictator, onManualHiddenDictatorReconnect, onResumeHiddenDictatorSession, onForgetHiddenDictatorSession,
    classicRecoveryCodes, classicSavedSessions, classicMatchModes, onClassicRecoveryCodeChange, onClassicMatchModeChange, onCreateClassic, onJoinClassic, onSpectateClassic, onManualClassicReconnect, onResumeClassicSession, onForgetClassicSession,
    wordArenaSavedSessions, wordArenaRecoveryCodes, onWordArenaRecoveryCodeChange, onCreateWordArena, onJoinWordArena, onSpectateWordArena, onManualWordArenaReconnect, onResumeWordArenaSession, onForgetWordArenaSession,
  } = props;

  const [view, setView] = useState<HomeView>("home");
  const [gameLibraryView, setGameLibraryView] = useState<GameLibraryLayout>(initialGameLibraryLayout);
  const [gameLibrarySearch, setGameLibrarySearch] = useState("");
  const [gameLibraryCategory, setGameLibraryCategory] = useState<GameLibraryCategory>("all");
  const matchingLibraryGames = useMemo(() => filterGameLibrary(GAMES, gameLibrarySearch, gameLibraryCategory), [gameLibrarySearch, gameLibraryCategory]);
  const matchingLibraryIds = useMemo(() => new Set(matchingLibraryGames.map((game) => game.id)), [matchingLibraryGames]);
  function changeGameLibraryView(next: GameLibraryLayout): void {
    setGameLibraryView(next);
    try { window.localStorage.setItem(GAME_LIBRARY_LAYOUT_KEY, next); }
    catch { /* Browser storage can be disabled; in-session choice still works. */ }
  }
  const [joinOpen, setJoinOpen] = useState(false);
  const [rankedLeaderboardGame, setRankedLeaderboardGame] = useState<GameId | null>(null);
  const [genericRankedSnapshot, setGenericRankedSnapshot] = useState<HalieusRankedLeaderboardSnapshot | null>(null);
  const [genericRankedLoading, setGenericRankedLoading] = useState(false);
  const [genericRankedError, setGenericRankedError] = useState("");
  const [linkedRoom, setLinkedRoom] = useState<HalieusLiveRoomSummary | null>(null);
  useEffect(() => { if (!joinOpen) setLinkedRoom(null); }, [joinOpen]);
  const [joinIntent, setJoinIntent] = useState<"join" | "watch">("join");
  const [createOpen, setCreateOpen] = useState(false);
  const [sparTableFormat, setSparTableFormat] = useState<SparTableFormat>("multiplayer");
  const [sparMatchMode, setSparMatchMode] = useState<SparMatchMode>("casual");
  const [sparCustom, setSparCustom] = useState<SparCustomSettings>({...DEFAULT_SPAR_CUSTOM});
  const [showRecovery, setShowRecovery] = useState(false);
  const [directory, setDirectory] = useState<HalieusPlayerDirectoryEntry[]>([]);
  const [friendRequests, setFriendRequests] = useState<HalieusFriendRequest[]>([]);
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const [friendListReady, setFriendListReady] = useState(false);
  const [friendListError, setFriendListError] = useState("");
  const [friendHandle, setFriendHandle] = useState("");
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendNotice, setFriendNotice] = useState("");
  const [socialListSection, setSocialListSection] = useState<"friends" | "guild-contacts">("friends");
  const [gamerScoreLeaderboard, setGamerScoreLeaderboard] = useState<HalieusGamerScoreLeaderboardEntry[]>([]);
  const [gamerScoreLoading, setGamerScoreLoading] = useState(false);
  const [personalStats, setPersonalStats] = useState<HalieusPersonalStats>(EMPTY_STATS);
  const [quickPlay, setQuickPlay] = useState<HalieusQuickPlayProfile>({ preferences: [] });
  const [dataError, setDataError] = useState("");
  const limits = account?.disabledFeatures ?? [];
  const tournamentOff = limits.includes("tournaments") || limits.includes("mega-board");
  const [soloAvailable, setSoloAvailable] = useState(false);
  useEffect(() => {
    setSoloAvailable(false);
    if (!account || betaMode || tournamentOff) return;
    const controller = new AbortController();
    void accountApi<{solo:boolean}>("/tournaments/capabilities", {signal:controller.signal,cache:"no-store"})
      .then(result => { if (!controller.signal.aborted) setSoloAvailable(result.solo === true); })
      .catch(() => {});
    return () => controller.abort();
  }, [account?.id, betaMode, tournamentOff]);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [selectedPlayerStats, setSelectedPlayerStats] = useState<HalieusPersonalStats>(EMPTY_STATS);
  const [playerStatsLoading, setPlayerStatsLoading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [fullscreenNotice, setFullscreenNotice] = useState("");
  const fullscreenSupported = stableFullscreenAvailable();
  const [liveRooms, setLiveRooms] = useState<HalieusLiveRoomSummary[]>([]);
  const [gameInvites, setGameInvites] = useState<HalieusGameInviteSummary[]>([]);
  const [gameRequests, setGameRequests] = useState<HalieusGameRequestSummary[]>([]);
  const [guildInvites, setGuildInvites] = useState<HalieusGuildInvitation[]>([]);
  const [guildMessageNotices, setGuildMessageNotices] = useState<HalieusGuildMessageNotification[]>([]);
  const [readGuildMessages, setReadGuildMessages] = useState(new Set<string>());
  const [guildPopupKeys, setGuildPopupKeys] = useState(new Set<string>());
  const [guildReceiptsReady, setGuildReceiptsReady] = useState(false);
  const guildPopupClaimInFlight = useRef(false);
  const migratedLegacyGuildReceipts = useRef(new Set<string>());
  const [guildMessageNotice, setGuildMessageNotice] = useState<HalieusGuildMessageNotification | null>(null);
  const [preferredGuildId, setPreferredGuildId] = useState<string | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const socialActivity = useSocialActivityNotifications(account?.id ?? null);
  const [readInboxKeys, setReadInboxKeys] = useState<Set<string>>(new Set());
  const [inboxReadError, setInboxReadError] = useState("");
  const [socialRoomNotice, setSocialRoomNotice] = useState<HgrSocialActivityNotice | null>(null);
  const seenSocialRoomNotice = useRef(new Set<string>());
  const [gameNotice, setGameNotice] = useState<HgrIncomingGameNotification | null>(null);
  const [gameNoticeBusy, setGameNoticeBusy] = useState(false);
  const [gameNoticeError, setGameNoticeError] = useState("");
  const seenGameNotices = useRef(new Set<string>());
  const seenGameNoticeAccount = useRef<string | null>(null);
  const [requestGameId, setRequestGameId] = useState<GameId>("mega-board");
  const [requestingPlayerId, setRequestingPlayerId] = useState<string | null>(null);
  const [invitingPlayerId, setInvitingPlayerId] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [playerFilter, setPlayerFilter] = useState<"all" | "online" | "in-game" | "offline">("all");
  const [wordArenaMatchMode, setWordArenaMatchMode] = useState<WordArenaMatchMode>("casual");
  const [wordBoardDictionaryMode, setWordBoardDictionaryMode] = useState<"standard" | "challenge" | "open">("standard");
  const [wordArenaTargetScore, setWordArenaTargetScore] = useState(5);
  const [wordGameMode, setWordGameMode] = useState<WordGameMode>("daily");
  const [blackjackAiCount, setBlackjackAiCount] = useState(1);
  const [blackjackAiDifficulty, setBlackjackAiDifficulty] = useState<BlackjackAiDifficulty>("normal");
  const [whotAiCount, setWhotAiCount] = useState(1);
  const [whotAiDifficulty, setWhotAiDifficulty] = useState<WhotAiDifficulty>("normal");
  const [classicAiCount, setClassicAiCount] = useState(1);
  const [classicAiDifficulty, setClassicAiDifficulty] = useState<ClassicAiDifficulty>("normal");
  const [featuredRotationIndex, setFeaturedRotationIndex] = useState(0);
  const [discoveryShelf, setDiscoveryShelf] = useState<DiscoveryShelf>("featured");
  const selected = GAME_BY_ID[selectedGame];
  const standardGameAtmosphere = themeMode === "system" || themeMode === "dark" || themeMode === "light";
  const customAtmosphereEngine = usesCustomAtmosphereEngine(themeMode, themeProfileId);
  const atmosphereSymbols = useMemo(
    () => standardGameAtmosphere ? selected.motifs.concat(selected.motifs.slice(0, 3)) : themeAtmosphereSymbols(themeMode, themeProfileId),
    [selected, standardGameAtmosphere, themeMode, themeProfileId],
  );
  const selectedRankedFormat = rankedFormatFor(selectedGame);
  const selectedPlayer = directory.find((entry) => entry.id === selectedPlayerId) ?? null;
  const gameAccent = selected.accent;
  const gameOff = limits.some(key => key === selectedGame);
  const hostOff = gameOff || limits.includes("host");
  const seatOff = gameOff || limits.includes("join");
  const watchOff = gameOff || limits.includes("watch");
  const guildOff = limits.includes("guilds");
  useEffect(() => {
    if ((view === "guilds" && guildOff) || (view === "tournaments" && tournamentOff)) setView("home");
  }, [view, guildOff, tournamentOff]);
  const disabled = isCreating || isJoining || isRecovering || connectionStatus !== "Connected";
  const visibleMessage = isRawNetworkFetchError(message) ? "" : message;
  const visibleDataError = isRawNetworkFetchError(dataError) ? "" : dataError;
  const pokerSelected = selectedGame === "poker";
  const blackjackSelected = selectedGame === "blackjack";
  const whotSelected = selectedGame === "whot";
  const ludoSelected = selectedGame === "ludo";
  const megaSelected = selectedGame === "mega-board";
  const connectFourSelected = selectedGame === "connect-four";
  const couchEnabled = useCouchCapability(account?.id, betaMode, connectionStatus);
  const ticTacToeEnabled = useCouchCapability(account?.id,betaMode,connectionStatus,"tic-tac-toe");
  const showTicTacToeLibrary = ticTacToeEnabled && filterGameLibrary([TIC_TAC_TOE_PREVIEW],gameLibrarySearch,gameLibraryCategory).length>0;
  const futureGames = FUTURE_GAME_QUEUE.filter(game=>game.name!=="Tic-Tac-Toe"||!ticTacToeEnabled);
  const [ticTacToeOpen,setTicTacToeOpen]=useState(false);
  const [ticTacToeIncoming,setTicTacToeIncoming]=useState(readTicTacToePairingLink);
  useEffect(()=>{if(ticTacToeEnabled&&account?.id&&ticTacToeIncoming){setTicTacToeOpen(true);}},[ticTacToeEnabled,account?.id,ticTacToeIncoming]);
  const [couchSelected,setCouchSelected] = useState(false);
  const [incomingCouchCode,setIncomingCouchCode] = useState(readCouchPairingLink);
  const [couchLinkOpened,setCouchLinkOpened] = useState(false);
  useEffect(()=>{
    if(!incomingCouchCode||couchLinkOpened||!couchEnabled||!account?.id||!props.onCouchPaired)return;
    if(!connectFourSelected){onGameSelect("connect-four");return;}
    setCouchSelected(true);onConnectFourMatchModeChange("casual");setCreateOpen(true);setCouchLinkOpened(true);
    // Remove the invitation fragment from the visible URL only after the
    // authenticated setup can open. It is never a login credential.
    if(readCouchPairingLink()===incomingCouchCode)window.history.replaceState(null,"",window.location.pathname+window.location.search);
  },[incomingCouchCode,couchLinkOpened,couchEnabled,account?.id,connectFourSelected,props.onCouchPaired,onGameSelect,onConnectFourMatchModeChange]);
  const showCouch = connectFourSelected && couchEnabled && !!props.onCouchPaired && couchSelected;
  useEffect(()=>{if(!connectFourSelected||!couchEnabled)setCouchSelected(false);},[connectFourSelected,couchEnabled]);
  const ayoSelected = selectedGame === "ayo";
  const sparSelected = selectedGame === "spar";
  const wordBoardSelected = selectedGame === "word-board";
  const hiddenDictatorSelected = selectedGame === "hidden-dictator";
  const wordArenaSelected = selectedGame === "word-game" || selectedGame === "password" || selectedGame === "anagrams-race";
  const selectedWordArenaGame = wordArenaSelected ? selectedGame as WordArenaGameId : null;
  const classicSelected = selectedGame === "cheat" || selectedGame === "dominoes";
  const selectedClassicGame = classicSelected ? selectedGame as ClassicGameId : null;

  const savedSeats = useMemo(() => [
    { game: "Mega Board", id: "mega-board" as const, session: savedSession, resume: onResumeSavedSession, forget: onForgetSavedSession },
    { game: "Poker", id: "poker" as const, session: pokerSavedSession, resume: onResumePokerSession, forget: onForgetPokerSession },
    { game: "Blackjack", id: "blackjack" as const, session: blackjackSavedSession, resume: onResumeBlackjackSession, forget: onForgetBlackjackSession },
    { game: "WHOT", id: "whot" as const, session: whotSavedSession, resume: onResumeWhotSession, forget: onForgetWhotSession },
    { game: "Cheat", id: "cheat" as const, session: classicSavedSessions.cheat, resume: () => onResumeClassicSession("cheat"), forget: () => onForgetClassicSession("cheat") },
    { game: "Dominoes", id: "dominoes" as const, session: classicSavedSessions.dominoes, resume: () => onResumeClassicSession("dominoes"), forget: () => onForgetClassicSession("dominoes") },
    { game: "Ludo", id: "ludo" as const, session: ludoSavedSession, resume: onResumeLudoSession, forget: onForgetLudoSession },
    { game: "Hidden Dictator", id: "hidden-dictator" as const, session: hiddenDictatorSavedSession, resume: onResumeHiddenDictatorSession, forget: onForgetHiddenDictatorSession },
    { game: "Connect Four", id: "connect-four" as const, session: connectFourSavedSession, resume: onResumeConnectFourSession, forget: onForgetConnectFourSession },
    { game: "Ayo", id: "ayo" as const, session: ayoSavedSession, resume: onResumeAyoSession, forget: onForgetAyoSession },
    { game: "Spar", id: "spar" as const, session: sparSavedSession, resume: onResumeSparSession, forget: onForgetSparSession },
    { game: "Word Board", id: "word-board" as const, session: wordBoardSavedSession, resume: onResumeWordBoardSession, forget: onForgetWordBoardSession },
    { game: "Word Game", id: "word-game" as const, session: wordArenaSavedSessions["word-game"], resume: () => onResumeWordArenaSession("word-game"), forget: () => onForgetWordArenaSession("word-game") },
    { game: "Password", id: "password" as const, session: wordArenaSavedSessions.password, resume: () => onResumeWordArenaSession("password"), forget: () => onForgetWordArenaSession("password") },
    { game: "Anagrams Race", id: "anagrams-race" as const, session: wordArenaSavedSessions["anagrams-race"], resume: () => onResumeWordArenaSession("anagrams-race"), forget: () => onForgetWordArenaSession("anagrams-race") },
  ].filter((entry) => entry.session), [savedSession, pokerSavedSession, blackjackSavedSession, whotSavedSession, classicSavedSessions, ludoSavedSession, hiddenDictatorSavedSession, connectFourSavedSession, ayoSavedSession, sparSavedSession, wordBoardSavedSession, wordArenaSavedSessions]);

  useEffect(() => {
    let cancelled = false;
    // Player presence must not stall because guilds, invites or stats fail.
    const loadDirectory = async () => {
      try {
        const people = await accountApi<{ ok: true; players: HalieusPlayerDirectoryEntry[] }>("/accounts/directory");
        if (!cancelled) { setDirectory(people.players); setDataError(""); }
      } catch (error) {
        if (!cancelled) setDataError(error instanceof Error ? error.message : "Player presence is temporarily unavailable.");
      }
    };
    const loadFriends = async () => {
      try {
        const social = await accountApi<{ ok: true; requests: HalieusFriendRequest[]; friendIds: string[] }>("/accounts/friends");
        if (!cancelled) {
          setFriendRequests(social.requests);
          setFriendIds(social.friendIds);
          setFriendListReady(true);
          setFriendListError("");
        }
      } catch {
        // Keep previously confirmed relationships rather than classifying
        // friends as guild contacts after a temporary API failure.
        if (!cancelled) setFriendListError("The Friends list could not refresh. Your existing connections are unchanged.");
      }
    };
    // Invitations are independent of stats, active rooms and guild services.
    // A failure elsewhere must never prevent a game request from appearing.
    const loadInvitations = () => {
      void accountApi<{ ok: true; invites: HalieusGameInviteSummary[] }>("/accounts/game-invites")
        .then((result) => { if (!cancelled) setGameInvites(result.invites.filter((invite) => ACTIVE_GAME_IDS.has(invite.game as GameId))); })
        .catch(() => undefined);
      void accountApi<{ ok: true; requests: HalieusGameRequestSummary[] }>("/accounts/game-requests")
        .then((result) => { if (!cancelled) setGameRequests(result.requests.filter((request) => ACTIVE_GAME_IDS.has(request.game as GameId))); })
        .catch(() => undefined);
      void accountApi<{ok:true; messages:HalieusGuildMessageNotification[]; readKeys:string[]; popupKeys:string[]}>("/guilds/message-notifications")
        .then(async (initial) => {
          if (cancelled || !account?.id) return;
          let result = initial;
          // One-time migration of old browser-local receipts to the durable
          // account record. Do not re-popup messages this device already handled.
          const accountId = account.id;
          if (!migratedLegacyGuildReceipts.current.has(accountId)) {
            migratedLegacyGuildReceipts.current.add(accountId);
            try {
              const locallyRead = readSeenGameNotifications(accountId, "messages");
              const locallyPopped = readSeenGameNotifications(accountId, "message-popup");
              const readKeys = initial.messages.filter(item => locallyRead.has(item.key)).map(item => item.key);
              const popupKeys = initial.messages.filter(item => locallyPopped.has(item.key)).map(item => item.key);
              if (readKeys.length) await accountApi("/guilds/message-notifications/ack", {
                method:"POST",body:JSON.stringify({kind:"read",keys:readKeys}),
              });
              if (popupKeys.length) await accountApi("/guilds/message-notifications/ack", {
                method:"POST",body:JSON.stringify({kind:"popup",keys:popupKeys}),
              });
              if (readKeys.length || popupKeys.length) result = await accountApi<typeof initial>(
                "/guilds/message-notifications");
            } catch {
              migratedLegacyGuildReceipts.current.delete(accountId);
              return; // A failed migration cannot authorize a fresh historical popup.
            }
          }
          if (cancelled || account?.id !== accountId) return;
          setReadGuildMessages(new Set(result.readKeys));
          setGuildPopupKeys(new Set(result.popupKeys));
          setGuildMessageNotices(result.messages);
          setGuildReceiptsReady(true);
        })
        .catch(() => undefined);
      void accountApi<{ ok: true; invitations: HalieusGuildInvitation[] }>("/guilds/invitations")
        .then((result) => { if (!cancelled) setGuildInvites(result.invitations.filter((invitation) => invitation.status === "pending")); })
        .catch(() => undefined);
    };
    const loadOtherData = async () => {
      try {
        const [stats, quick, live] = await Promise.all([
          accountApi<{ ok: true; stats: HalieusPersonalStats }>("/accounts/me/stats"),
          accountApi<{ ok: true; profile: HalieusQuickPlayProfile }>("/accounts/me/quick-play"),
          accountApi<{ ok: true; rooms: HalieusLiveRoomSummary[] }>("/accounts/live-games"),
        ]);
        if (!cancelled) {
          setPersonalStats(stats.stats);
          setQuickPlay(quick.profile);
          setLiveRooms(live.rooms.filter((room) => ACTIVE_GAME_IDS.has(room.game)));
        }
      } catch {
        // Retry peripheral data without hiding social or game invitations.
      }
    };
    setFriendListReady(false);
    setFriendListError("");
    setFriendIds([]);
    setFriendRequests([]);
    setDirectory([]);
    setGameInvites([]);
    setGameRequests([]);
    setGuildInvites([]);
    setGuildMessageNotices([]);
    const load = () => { void loadDirectory(); void loadOtherData(); void loadFriends(); loadInvitations(); };
    load();
    const timer = window.setInterval(load, 10000);
    const refreshOnFocus = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshOnFocus); };
  }, [account?.id]);

  // Durable per-account inbox read state, synchronised between phone/desktop.
  useEffect(() => {
    setReadInboxKeys(new Set());
    setInboxReadError("");
    if (!account?.id) return;
    let active = true;
    const refresh = () => {
      void accountApi<{ok:true;keys:string[]}>("/accounts/inbox/read")
        .then(result => { if (active) setReadInboxKeys(new Set(result.keys)); })
        .catch(() => { if (active) setInboxReadError("Notification read status could not sync."); });
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [account?.id]);

  async function acknowledgeInboxKeys(keys: string[]): Promise<void> {
    if (!account?.id || !keys.length) return;
    const accountId = account.id;
    setReadInboxKeys(current => new Set([...current, ...keys]));
    try {
      const result = await accountApi<{ok:true;keys:string[]}>("/accounts/inbox/read", {
        method:"POST", body:JSON.stringify({keys}),
      });
      if (seenGameNoticeAccount.current === accountId) {
        setReadInboxKeys(new Set(result.keys)); setInboxReadError("");
      }
    } catch {
      if (seenGameNoticeAccount.current === accountId) {
        setInboxReadError("Could not save read status. Retrying from your account.");
        void accountApi<{ok:true;keys:string[]}>("/accounts/inbox/read")
          .then(result => { if (seenGameNoticeAccount.current === accountId) setReadInboxKeys(new Set(result.keys)); })
          .catch(() => undefined);
      }
    }
  }

  useEffect(() => {
    const accountId = account?.id ?? null;
    seenSocialRoomNotice.current = accountId ? readSeenGameNotifications(accountId, "social-popup") : new Set();
    setSocialRoomNotice(null);
  }, [account?.id]);

  useEffect(() => {
    const accountId = account?.id ?? null;
    seenGameNoticeAccount.current = accountId;
    seenGameNotices.current = accountId ? readSeenGameNotifications(accountId, "in-app") : new Set();
    setGameNotice(null);
    setGameNoticeBusy(false);
    setGameNoticeError("");
    setGuildMessageNotice(null);
    setReadGuildMessages(new Set());
    setGuildPopupKeys(new Set());
    setGuildReceiptsReady(false);
    guildPopupClaimInFlight.current = false;
    setPreferredGuildId(null);
  }, [account?.id]);

  useEffect(() => {
    if (!account?.id || document.visibilityState !== "visible"
      || inboxOpen || createOpen || joinOpen || gameNotice) return;
    const notices = incomingGameNotifications(account.id, gameRequests, gameInvites);
    const unseen = notices.filter((notice) => !seenGameNotices.current.has(notice.key));
    if (!unseen.length) return;
    // One concise dropdown per poll, even when several pending requests arrived.
    // Every outstanding item remains actionable in the persistent Inbox.
    const updated = new Set([...seenGameNotices.current, ...unseen.map((notice) => notice.key)]);
    seenGameNotices.current = updated;
    saveSeenGameNotifications(account.id, "in-app", updated);
    setGameNoticeError("");
    setGameNotice(unseen[0]);
  }, [account?.id, gameRequests, gameInvites, inboxOpen, createOpen, joinOpen, gameNotice]);

  useEffect(() => {
    if (!account?.id || !guildReceiptsReady || guildPopupClaimInFlight.current
      || document.visibilityState !== "visible" || inboxOpen || createOpen || joinOpen
      || gameNotice || guildMessageNotice) return;
    // Server atomically claims a popup for this account, so simultaneous
    // devices cannot independently replay the same message.
    const unseen = guildMessageNotices.filter((item) =>
      !guildPopupKeys.has(item.key) && !readGuildMessages.has(item.key));
    if (!unseen.length) return;
    const accountId = account.id;
    guildPopupClaimInFlight.current = true;
    void accountApi<{ok:true;claimedKey:string|null;popupKeys:string[]}>("/guilds/message-notifications/ack", {
      method:"POST",body:JSON.stringify({kind:"popup",keys:unseen.map(item=>item.key)}),
    }).then((receipt) => {
      if (seenGameNoticeAccount.current !== accountId) return;
      setGuildPopupKeys(new Set(receipt.popupKeys));
      const claimed = unseen.find(item => item.key === receipt.claimedKey);
      if (claimed) setGuildMessageNotice(claimed);
    }).catch(() => undefined).finally(() => { guildPopupClaimInFlight.current = false; });
  }, [account?.id, guildMessageNotices, guildPopupKeys, readGuildMessages,
    guildReceiptsReady, inboxOpen, createOpen, joinOpen, gameNotice, guildMessageNotice]);

  async function markAllInboxRead(): Promise<void> {
    if (!account?.id) return;
    socialActivity.markRead();
    const keys = inboxTimeline.filter(item => item.kind !== "social" && item.kind !== "guild-message")
      .map(item => item.key).filter(key => !readInboxKeys.has(key));
    const messages = guildMessageNotices.filter(item => !readGuildMessages.has(item.key)).map(item => item.key);
    const accountId = account.id;
    // The guild message store has its own durable server-authoritative receipts.
    if (messages.length) {
      try {
        const response = await accountApi<{ok:true;readKeys:string[];popupKeys:string[]}>(
          "/guilds/message-notifications/ack", {method:"POST",body:JSON.stringify({kind:"read",keys:messages})});
        if (seenGameNoticeAccount.current === accountId) {
          setReadGuildMessages(new Set(response.readKeys));
          setGuildPopupKeys(new Set(response.popupKeys));
        }
      } catch { setInboxReadError("Some guild message receipts could not be saved."); }
    }
    if (keys.length) await acknowledgeInboxKeys(keys);
  }

  // Only verified friends and shared-guild peers may generate room activity.
  // Popups are brief; older notices remain in the chronological inbox.
  useEffect(() => {
    if (!account?.id || inboxOpen || createOpen || joinOpen || gameNotice || guildMessageNotice || socialRoomNotice
      || document.visibilityState !== "visible") return;
    const now = Date.now();
    const eligible = socialActivity.items.find(item => item.kind === "game" && !item.read &&
      now >= item.at && now - item.at < 45000 && !seenSocialRoomNotice.current.has(item.id) &&
      liveRooms.some(room => room.code === item.roomCode && room.game === item.gameId &&
        (room.joinable || room.spectatable)));
    if (!eligible) return;
    seenSocialRoomNotice.current.add(eligible.id);
    saveSeenGameNotifications(account.id, "social-popup", seenSocialRoomNotice.current);
    setSocialRoomNotice(eligible);
  }, [account?.id, inboxOpen, createOpen, joinOpen, gameNotice, guildMessageNotice,
    socialRoomNotice, socialActivity.items, liveRooms]);

  useEffect(() => {
    if (!socialRoomNotice) return;
    const delay = Math.max(0, socialRoomNotice.at + 45000 - Date.now());
    const timer = window.setTimeout(() => setSocialRoomNotice(current =>
      current?.id === socialRoomNotice.id ? null : current), delay);
    return () => window.clearTimeout(timer);
  }, [socialRoomNotice]);

  function markGuildMessageRead(message: HalieusGuildMessageNotification): void {
    if (!account?.id) return;
    const requestedAccountId = account.id;
    setReadGuildMessages(current => new Set([...current, message.key]));
    setGuildPopupKeys(current => new Set([...current, message.key]));
    void accountApi<{ok:true;readKeys:string[];popupKeys:string[]}>("/guilds/message-notifications/ack", {
      method:"POST",body:JSON.stringify({kind:"read",keys:[message.key]}),
    }).then(receipt => {
      if (seenGameNoticeAccount.current !== requestedAccountId) return;
      setReadGuildMessages(new Set(receipt.readKeys));
      setGuildPopupKeys(new Set(receipt.popupKeys));
    }).catch(() => {
      // Do not falsely persist a local acknowledgement when the server refused it.
      if (seenGameNoticeAccount.current !== requestedAccountId) return;
      void accountApi<{ok:true;messages:HalieusGuildMessageNotification[];readKeys:string[];popupKeys:string[]}>(
        "/guilds/message-notifications",
      ).then(result => {
        if (seenGameNoticeAccount.current !== requestedAccountId) return;
        setReadGuildMessages(new Set(result.readKeys));
        setGuildPopupKeys(new Set(result.popupKeys));
      }).catch(() => undefined);
    });
  }

  function openGuildMessage(message: HalieusGuildMessageNotification): void {
    markGuildMessageRead(message);
    setPreferredGuildId(message.guildId);
    setGuildMessageNotice(null);
    setGameNotice(null);
    setInboxOpen(false);
    setView("guilds");
  }

  useEffect(() => {
    if (!account?.id || typeof Notification === "undefined"
      || Notification.permission !== "granted" || document.visibilityState === "visible"
      || !("serviceWorker" in navigator)) return;
    const seen = readSeenGameNotifications(account.id, "system");
    const newest = incomingGameNotifications(account.id, gameRequests, gameInvites)
      .find((notice) => !seen.has(notice.key));
    if (!newest) return;
    seen.add(newest.key);
    saveSeenGameNotifications(account.id, "system", seen);
    // A real Web Push subscription delivers in the closed PWA. Only use the
    // old page-hidden fallback when this device has not registered push,
    // otherwise one invitation could trigger two system notifications.
    void navigator.serviceWorker.ready.then(async (registration) => {
      const subscribed = await registration.pushManager?.getSubscription();
      if (subscribed) return;
      const noticeGame = ACTIVE_GAME_IDS.has(newest.game as GameId) ? newest.game : null;
      await registration.showNotification(
        newest.kind === "room" ? "Halieus room invitation" : "Halieus game request",
        {
          body: `${newest.sender} invited you to ${newest.gameTitle}.`,
          icon: noticeGame ? `/game-icons/${noticeGame}.svg` : "/app-icon-192.png?identity=install-h6",
          badge: noticeGame ? `/notification-badges/${noticeGame}.png` : "/notification-badges/hgr.png",
          tag: `halieus-invite-${newest.key}`,
          data: { url: "/?inbox=1" },
        },
      );
    }).catch(() => undefined);
  }, [gameRequests, gameInvites, account?.id]);

  useEffect(() => {
    if (!account?.id) return;
    const url = new URL(window.location.href);
    const guildId = url.searchParams.get("guild");
    if (guildId && /^[a-z0-9_-]{5,100}$/i.test(guildId)) {
      setPreferredGuildId(guildId);
      setView("guilds");
      url.searchParams.delete("guild");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      return;
    }
    if (url.searchParams.get("inbox") !== "1") return;
    setInboxOpen(true);
    url.searchParams.delete("inbox");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [account?.id]);

  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    if (view !== "players" || !selectedPlayerId) return;
    let cancelled = false;
    setPlayerStatsLoading(true);
    void accountApi<{ ok: true; stats: HalieusPersonalStats }>(`/accounts/players/${encodeURIComponent(selectedPlayerId)}/stats`)
      .then((result) => { if (!cancelled) setSelectedPlayerStats(result.stats); })
      .catch(() => { if (!cancelled) setSelectedPlayerStats(EMPTY_STATS); })
      .finally(() => { if (!cancelled) setPlayerStatsLoading(false); });
    return () => { cancelled = true; };
  }, [selectedPlayerId, view]);

  useEffect(() => {
    if (view !== "rankings" || !account?.id) return;
    let cancelled = false;
    setGamerScoreLoading(true);
    void accountApi<{ ok: true; entries: HalieusGamerScoreLeaderboardEntry[] }>("/accounts/gamer-score/leaderboard")
      .then((result) => { if (!cancelled) setGamerScoreLeaderboard(result.entries); })
      .catch(() => { if (!cancelled) setGamerScoreLeaderboard([]); })
      .finally(() => { if (!cancelled) setGamerScoreLoading(false); });
    return () => { cancelled = true; };
  }, [view, account?.id]);

  useEffect(() => {
    if (!rankedLeaderboardGame || !account?.id) {
      setGenericRankedSnapshot(null);
      setGenericRankedError("");
      setGenericRankedLoading(false);
      return;
    }
    if (!["connect-four", "ludo", "ayo", "spar"].includes(rankedLeaderboardGame)) {
      setGenericRankedSnapshot(null);
      setGenericRankedError("");
      setGenericRankedLoading(false);
      return;
    }
    let cancelled = false;
    setGenericRankedLoading(true);
    setGenericRankedError("");
    void accountApi<{ ok: true; leaderboard: HalieusRankedLeaderboardSnapshot }>(`/accounts/ranked/${encodeURIComponent(rankedLeaderboardGame)}/leaderboard`)
      .then((result) => { if (!cancelled) setGenericRankedSnapshot(result.leaderboard); })
      .catch((error) => {
        if (!cancelled) {
          setGenericRankedSnapshot(null);
          setGenericRankedError(error instanceof Error ? error.message : "Unable to load Ranked standings.");
        }
      })
      .finally(() => { if (!cancelled) setGenericRankedLoading(false); });
    return () => { cancelled = true; };
  }, [rankedLeaderboardGame, account?.id]);

  const joinAction = classicSelected && selectedClassicGame ? () => onJoinClassic(selectedClassicGame) : wordArenaSelected && selectedWordArenaGame ? () => onJoinWordArena(selectedWordArenaGame) : pokerSelected ? onJoinPoker : blackjackSelected ? onJoinBlackjack : whotSelected ? onJoinWhot : ludoSelected ? onJoinLudo : connectFourSelected ? onJoinConnectFour : ayoSelected ? onJoinAyo : sparSelected ? onJoinSpar : wordBoardSelected ? onJoinWordBoard : hiddenDictatorSelected ? onJoinHiddenDictator : onJoinGame;
  const spectateAction = classicSelected && selectedClassicGame ? () => onSpectateClassic(selectedClassicGame) : wordArenaSelected && selectedWordArenaGame ? () => onSpectateWordArena(selectedWordArenaGame) : pokerSelected ? onSpectatePoker : blackjackSelected ? onSpectateBlackjack : whotSelected ? onSpectateWhot : ludoSelected ? onSpectateLudo : connectFourSelected ? onSpectateConnectFour : ayoSelected ? onSpectateAyo : sparSelected ? onSpectateSpar : wordBoardSelected ? onSpectateWordBoard : hiddenDictatorSelected ? onSpectateHiddenDictator :
    () => onSpectateGame(linkedRoom?.game === "mega-board" && linkedRoom.code === roomCode ? linkedRoom.createdAt : undefined);
  const createAction = classicSelected && selectedClassicGame ? (event: FormEvent<HTMLFormElement>) => onCreateClassic(selectedClassicGame, event, { matchMode: classicMatchModes[selectedClassicGame], aiCount: classicAiCount, aiDifficulty: classicAiDifficulty }) : wordArenaSelected && selectedWordArenaGame ? (event: FormEvent<HTMLFormElement>) => onCreateWordArena(selectedWordArenaGame, event, selectedWordArenaGame === "word-game" ? { matchMode: "casual", aiCount: 0, aiDifficulty: "normal", targetScore: 1, wordGameMode } : { matchMode: wordArenaMatchMode, aiCount: 0, aiDifficulty: "normal", targetScore: Math.min(9, Math.max(3, wordArenaTargetScore)) }) : pokerSelected ? onCreatePoker : blackjackSelected ? (event: FormEvent<HTMLFormElement>) => onCreateBlackjack(event, { aiCount: blackjackAiCount, aiDifficulty: blackjackAiDifficulty }) : whotSelected ? (event: FormEvent<HTMLFormElement>) => onCreateWhot(event, { aiCount: whotAiCount, aiDifficulty: whotAiDifficulty }) : ludoSelected ? onCreateLudo : connectFourSelected ? onCreateConnectFour : ayoSelected ? onCreateAyo : sparSelected ? (event: FormEvent<HTMLFormElement>) => onCreateSpar(event, sparMatchMode === "ranked" ? "duel" : sparTableFormat, sparMatchMode, sparMatchMode === "custom" ? sparCustom : undefined) : wordBoardSelected ? (event: FormEvent<HTMLFormElement>) => onCreateWordBoard(event, { dictionaryMode: wordBoardDictionaryMode }) : hiddenDictatorSelected ? onCreateHiddenDictator : onCreateGame;
  const activeRecovery = classicSelected && selectedClassicGame ? classicRecoveryCodes[selectedClassicGame] : wordArenaSelected && selectedWordArenaGame ? wordArenaRecoveryCodes[selectedWordArenaGame] : pokerSelected ? pokerRecoveryCode : blackjackSelected ? blackjackRecoveryCode : whotSelected ? whotRecoveryCode : ludoSelected ? ludoRecoveryCode : connectFourSelected ? connectFourRecoveryCode : ayoSelected ? ayoRecoveryCode : sparSelected ? sparRecoveryCode : wordBoardSelected ? wordBoardRecoveryCode : hiddenDictatorSelected ? hiddenDictatorRecoveryCode : recoveryCode;
  const recoveryChange = classicSelected && selectedClassicGame ? (value: string) => onClassicRecoveryCodeChange(selectedClassicGame, value) : wordArenaSelected && selectedWordArenaGame ? (value: string) => onWordArenaRecoveryCodeChange(selectedWordArenaGame, value) : pokerSelected ? onPokerRecoveryCodeChange : blackjackSelected ? onBlackjackRecoveryCodeChange : whotSelected ? onWhotRecoveryCodeChange : ludoSelected ? onLudoRecoveryCodeChange : connectFourSelected ? onConnectFourRecoveryCodeChange : ayoSelected ? onAyoRecoveryCodeChange : sparSelected ? onSparRecoveryCodeChange : wordBoardSelected ? onWordBoardRecoveryCodeChange : hiddenDictatorSelected ? onHiddenDictatorRecoveryCodeChange : onRecoveryCodeChange;
  const manualReconnect = classicSelected && selectedClassicGame ? () => onManualClassicReconnect(selectedClassicGame) : wordArenaSelected && selectedWordArenaGame ? () => onManualWordArenaReconnect(selectedWordArenaGame) : pokerSelected ? onManualPokerReconnect : blackjackSelected ? onManualBlackjackReconnect : whotSelected ? onManualWhotReconnect : ludoSelected ? onManualLudoReconnect : connectFourSelected ? onManualConnectFourReconnect : ayoSelected ? onManualAyoReconnect : sparSelected ? onManualSparReconnect : wordBoardSelected ? onManualWordBoardReconnect : hiddenDictatorSelected ? onManualHiddenDictatorReconnect : onManualReconnect;

  const quickPreferenceByGame = useMemo(() => new Map(quickPlay.preferences.map((preference) => [preference.game, preference])), [quickPlay.preferences]);
  const quickGames = useMemo(() => {
    const played = [...personalStats.byGame].sort((a, b) => b.played - a.played || GAMES.findIndex((game) => game.id === a.game) - GAMES.findIndex((game) => game.id === b.game));
    const ordered = played.filter((row) => row.played > 0 && ACTIVE_GAME_IDS.has(row.game as GameId)).map((row) => row.game as GameId);
    for (const game of GAMES) if (!ordered.includes(game.id)) ordered.push(game.id);
    return ordered.slice(0, 7);
  }, [personalStats.byGame]);
  const currentSeat = savedSeats[0] ?? null;
  const recommendationRotation = quickGames.length ? quickGames : GAMES.map((game) => game.id);
  const featureRotation = useMemo(() => {
    const ids = [...(currentSeat ? [currentSeat.id] : []), ...recommendationRotation];
    return ids.filter((game, index) => ids.indexOf(game) === index);
  }, [currentSeat, recommendationRotation]);
  const featuredGameId = featureRotation[featuredRotationIndex % Math.max(1, featureRotation.length)] ?? selectedGame;
  const featuredGame = GAME_BY_ID[featuredGameId];
  const featuredSeat = currentSeat?.id === featuredGameId ? currentSeat : null;
  useEffect(() => {
    if (featureRotation.length < 2 || view !== "home") return;
    const timer = window.setInterval(() => setFeaturedRotationIndex((current) => (current + 1) % featureRotation.length), 11_000);
    return () => window.clearInterval(timer);
  }, [featureRotation.length, view]);
  function previousFeature() { setFeaturedRotationIndex((current) => (current - 1 + featureRotation.length) % Math.max(1, featureRotation.length)); }
  function nextFeature() { setFeaturedRotationIndex((current) => (current + 1) % Math.max(1, featureRotation.length)); }

  const onlineSocialIds = new Set(socialActivity.active.filter((person) => person.online).map((person) => person.accountId));
  const onlinePlayers = directory.filter((person) => person.online || onlineSocialIds.has(person.id));
  const recentPlayers = useMemo(() => directory
    .filter((person) => person.id !== account?.id)
    .slice()
    .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))
    .slice(0, 8), [account?.id, directory]);
  const activeGameRequests = useMemo(() => gameRequests.filter((request) => request.status === "pending" || request.status === "accepted"), [gameRequests]);
  const unreadGuildMessages = useMemo(() => guildMessageNotices.filter((message) => !readGuildMessages.has(message.key)), [guildMessageNotices, readGuildMessages]);
  const incomingFriendRequests = useMemo(() => friendRequests.filter((request) =>
    request.status === "pending" && request.recipientAccountId === account?.id),
  [friendRequests, account?.id]);
  const inboxTimeline = useMemo(() => buildInboxTimeline({
    social: socialActivity.items, requests: activeGameRequests, roomInvites: gameInvites,
    guildMessages: guildMessageNotices, friendRequests: incomingFriendRequests,
    guildInvites,
  }), [socialActivity.items, activeGameRequests, gameInvites, guildMessageNotices, incomingFriendRequests, guildInvites]);
  const inboxCount = inboxUnreadCount(inboxTimeline, readInboxKeys, readGuildMessages);
  const discoveryGames = useMemo(() => {
    const mostPlayed = [...personalStats.byGame]
      .filter((row) => row.played > 0 && ACTIVE_GAME_IDS.has(row.game as GameId))
      .sort((a, b) => b.played - a.played)
      .map((row) => row.game as GameId);
    const recent = [...new Set(personalStats.recent.map((item) => item.game as GameId))]
      .filter((game) => ACTIVE_GAME_IDS.has(game));
    // Only canonical friend IDs + authenticated socket room identities qualify.
    const acceptedFriendIds = new Set(friendIds);
    const friends = socialActivity.active.filter((contact) => acceptedFriendIds.has(contact.accountId)
      && contact.game && ACTIVE_GAME_IDS.has(contact.game.id as GameId))
      .map((contact) => contact.game!.id as GameId);
    const unplayed = GAMES.filter((game) => !personalStats.byGame.some((row) => row.game === game.id && row.played > 0)).map((game) => game.id);
    const recommended = [...unplayed, ...quickGames].filter((game, index, values) => values.indexOf(game) === index);
    const shelves: Record<DiscoveryShelf, GameId[]> = {
      featured: quickGames,
      "most-played": mostPlayed.length ? mostPlayed : quickGames,
      recommended: recommended.length ? recommended : quickGames,
      recent: recent.length ? recent : quickGames,
      friends,
    };
    return shelves[discoveryShelf].slice(0, 4);
  }, [discoveryShelf, liveRooms, personalStats.byGame, personalStats.recent, quickGames, friendIds, socialActivity.active]);
  const liveRoomByPlayerName = useMemo(() => {
    const map = new Map<string, HalieusLiveRoomSummary>();
    liveRooms.forEach((room) => room.humanPlayers.forEach((name) => map.set(name.trim().toLowerCase(), room)));
    return map;
  }, [liveRooms]);
  const verifiedSocialRoomByAccountId = useMemo(() => {
    const rooms = new Map<string, HalieusLiveRoomSummary>();
    for (const contact of socialActivity.active) {
      if (!contact.game) continue;
      const room = liveRooms.find((entry) => entry.game === contact.game?.id && entry.code === contact.game?.code);
      if (room) rooms.set(contact.accountId, room);
    }
    return rooms;
  }, [socialActivity.active, liveRooms]);
  // Guild membership grants contact visibility, not automatic friendship.
  // The normal directory remains server-filtered for privacy; this split
  // simply separates accepted friends from other shared-guild contacts.
  const socialRoster = useMemo(() => {
    // Never guess a guild relationship while the friendship API is loading.
    if (!friendListReady) return { friends: [], guildContacts: [] };
    const accepted = new Set(friendIds);
    const friends = directory.filter((person) => accepted.has(person.id));
    const guildContacts = directory.filter((person) => !accepted.has(person.id));
    return { friends, guildContacts };
  }, [directory, friendIds, friendListReady]);
  const selectedSocialRoster = socialListSection === "friends" ? socialRoster.friends : socialRoster.guildContacts;
  const filteredDirectory = useMemo(() => {
    const query = playerSearch.trim().toLowerCase();
    return selectedSocialRoster.filter((person) => {
      const liveRoom = verifiedSocialRoomByAccountId.get(person.id);
      const matchesFilter = playerFilter === "all"
        || (playerFilter === "online" && (person.online || onlineSocialIds.has(person.id)))
        || (playerFilter === "in-game" && Boolean(liveRoom))
        || (playerFilter === "offline" && !person.online && !onlineSocialIds.has(person.id));
      const matchesSearch = !query || `${person.displayName} ${person.username}`.toLowerCase().includes(query);
      return matchesFilter && matchesSearch;
    });
  }, [selectedSocialRoster, verifiedSocialRoomByAccountId, playerFilter, playerSearch, socialActivity.active]);
  const selectedPlayerRoom = selectedPlayer ? verifiedSocialRoomByAccountId.get(selectedPlayer.id) ?? null : null;
  const ownLiveRoom = useMemo(() => {
    const savedCodes = new Set(savedSeats.map((entry) => `${entry.id}:${entry.session?.code ?? ""}`));
    return liveRooms.find((room) => savedCodes.has(`${room.game}:${room.code}`))
      ?? (account ? liveRoomByPlayerName.get(account.displayName.trim().toLowerCase()) ?? null : null);
  }, [account, liveRoomByPlayerName, liveRooms, savedSeats]);
  const selectedPlayerFavourite = useMemo(() => {
    const played = selectedPlayerStats.byGame.filter((row) => row.played > 0).sort((a, b) => b.played - a.played || b.winRate - a.winRate);
    return played[0] ?? null;
  }, [selectedPlayerStats.byGame]);
  const selectedPlayerStreak = useMemo(() => {
    let wins = 0;
    for (const item of selectedPlayerStats.recent) {
      if (!item.won) break;
      wins += 1;
    }
    return wins;
  }, [selectedPlayerStats.recent]);

  function quickLabel(game: GameId, preference?: HalieusQuickPlayPreference): string {
    const mode = preference?.matchMode === "ranked" ? "Ranked" : preference?.matchMode === "blitz" ? "Blitz" : "Casual";
    if (game === "poker") return `${mode} · ${preference?.pokerStartingChips ?? 5000} · ${preference?.pokerSmallBlind ?? 25}/${preference?.pokerBigBlind ?? 50}`;
    if (game === "connect-four") return `${mode} · Best of ${preference?.connectFourBestOf ?? 3}`;
    return mode;
  }

  function applyQuickPlay(game: GameId) {
    if (!ACTIVE_GAME_IDS.has(game)) return;
    const preference = quickPreferenceByGame.get(game);
    const mode = preference?.matchMode ?? "casual";
    if (game === "mega-board") onMatchModeChange(mode === "blitz" ? "blitz" : mode === "ranked" ? "ranked" : "casual");
    if (game === "poker") {
      onPokerMatchModeChange(mode === "ranked" ? "ranked" : "casual");
      onPokerVariantChange(preference?.pokerVariant ?? "texas-holdem");
      onPokerStartingChipsChange(preference?.pokerStartingChips ?? 5000);
      onPokerSmallBlindChange(preference?.pokerSmallBlind ?? 25);
      onPokerBigBlindChange(preference?.pokerBigBlind ?? 50);
    }
    if (game === "whot") onWhotMatchModeChange(mode === "ranked" ? "ranked" : "casual");
    if (game === "ludo") onLudoMatchModeChange(mode === "ranked" ? "ranked" : "casual");
    if (game === "blackjack") onBlackjackMatchModeChange(mode === "ranked" ? "ranked" : "casual");
    if (game === "connect-four") { onConnectFourMatchModeChange(mode === "ranked" ? "ranked" : "casual"); onConnectFourBestOfChange(preference?.connectFourBestOf ?? 3); }
    if (game === "hidden-dictator") onHiddenDictatorMatchModeChange(mode === "ranked" ? "ranked" : "casual");
    if (game === "cheat" || game === "dominoes") onClassicMatchModeChange(game, mode === "ranked" ? "ranked" : "casual");
    onGenerateRoomCode();
    onGameSelect(game); setShowRecovery(false); setCreateOpen(true);
  }

  function selectGame(game: GameSelection, openGames = false) { onGameSelect(game); setShowRecovery(false); if (openGames) setView("games"); }
  function prepareCreate(game: GameSelection, guildRoomCode: string | null = null) {
    onGameSelect(game); setShowRecovery(false); setView("games");
    if (guildRoomCode) onRoomCodeChange(guildRoomCode);
    else onGenerateRoomCode();
    if (game === "word-game") { setWordArenaMatchMode("casual"); setWordArenaTargetScore(1); setWordGameMode("daily"); }
    else if (game === "password" || game === "anagrams-race") { setWordArenaMatchMode("casual"); setWordArenaTargetScore(5); }
    else if (game === "blackjack") { setBlackjackAiCount((current) => current === 0 ? 1 : current); setBlackjackAiDifficulty("normal"); }
    else if (game === "whot") { setWhotAiCount((current) => current === 0 ? 1 : current); setWhotAiDifficulty("normal"); }
    else if (game === "cheat" || game === "dominoes") { setClassicAiCount((current) => current === 0 ? 1 : current); setClassicAiDifficulty("normal"); onClassicMatchModeChange(game, "casual"); }
    setCreateOpen(true);
  }
  function openCreate(game: GameSelection) { prepareCreate(game); }
  // Guilds reserve a normal HGR room code before opening the existing game
  // setup. The game module remains authoritative once Create is confirmed.
  function openGuildCreate(game: GameId, roomCode: string) { prepareCreate(game, roomCode); }
  function openJoin(intent: "join" | "watch" = "join") { setJoinIntent(intent); setJoinOpen(true); setShowRecovery(false); }
  function openLiveRoom(room: HalieusLiveRoomSummary, intent: "join" | "watch") {
    if (room.game === "mega-board" && intent === "join" && savedSession?.code === room.code) {
      onGameSelect("mega-board"); onResumeSavedSession(); return;
    }
    setLinkedRoom(room);
    onGameSelect(room.game);
    onRoomCodeChange(room.code);
    setJoinIntent(intent);
    setJoinOpen(true);
    setShowRecovery(false);
    setMobileMenuOpen(false);
  }
  async function invitePlayerToOwnRoom(person: HalieusPlayerDirectoryEntry) {
    if (!ownLiveRoom || person.id === account?.id) return;
    setInvitingPlayerId(person.id);
    setInviteNotice("");
    try {
      await accountApi<{ ok: true; invite: HalieusGameInviteSummary }>("/accounts/game-invites", {
        method: "POST",
        body: JSON.stringify({ recipientAccountId: person.id, game: ownLiveRoom.game, roomCode: ownLiveRoom.code }),
      });
      setInviteNotice(`Invite sent to ${person.displayName} for ${ownLiveRoom.gameTitle} · ${ownLiveRoom.code}.`);
    } catch (error) {
      setInviteNotice(error instanceof Error ? error.message : "Unable to send that game invite.");
    } finally {
      setInvitingPlayerId(null);
    }
  }

  async function requestGame(person: HalieusPlayerDirectoryEntry) {
    if (person.id === account?.id) return;
    setRequestingPlayerId(person.id); setInviteNotice("");
    try {
      const result = await accountApi<{ ok: true; request: HalieusGameRequestSummary }>("/accounts/game-requests", { method: "POST", body: JSON.stringify({ recipientAccountId: person.id, game: requestGameId }) });
      setGameRequests((current) => [result.request, ...current.filter((item) => item.id !== result.request.id)]);
      setInviteNotice(`Game request sent to ${person.displayName} for ${GAME_BY_ID[requestGameId].name}.`);
    } catch (error) { setInviteNotice(error instanceof Error ? error.message : "Unable to send that game request."); }
    finally { setRequestingPlayerId(null); }
  }


  async function refreshFriends(): Promise<void> {
    const [social, people] = await Promise.all([
      accountApi<{ ok: true; requests: HalieusFriendRequest[]; friendIds: string[] }>("/accounts/friends"),
      accountApi<{ ok: true; players: HalieusPlayerDirectoryEntry[] }>("/accounts/directory"),
    ]);
    setFriendRequests(social.requests);
    setFriendIds(social.friendIds);
    setFriendListReady(true);
    setFriendListError("");
    setDirectory(people.players);
  }

  async function addFriendByHandle(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (friendBusy) return;
    setFriendBusy(true);
    setFriendNotice("");
    try {
      await accountApi("/accounts/friends/requests", {
        method: "POST",
        body: JSON.stringify({ handle: friendHandle.trim() }),
      });
      setFriendNotice("Friend request sent. They must accept before appearing in your Friends list.");
      setFriendHandle("");
      await refreshFriends();
    } catch (error) {
      setFriendNotice(error instanceof Error ? error.message : "Unable to send that request.");
    } finally { setFriendBusy(false); }
  }

  async function respondToFriend(requestId: string, action: "accept" | "decline"): Promise<void> {
    if (friendBusy) return;
    setFriendBusy(true);
    setFriendNotice("");
    try {
      await accountApi("/accounts/friends/requests/" + encodeURIComponent(requestId) + "/respond", {
        method: "POST", body: JSON.stringify({ action }),
      });
      await refreshFriends();
      setFriendNotice(action === "accept" ? "Friend added." : "Friend request declined.");
    } catch (error) {
      setFriendNotice(error instanceof Error ? error.message : "Unable to respond.");
    } finally { setFriendBusy(false); }
  }

  async function removeFriend(accountId: string): Promise<void> {
    if (friendBusy) return;
    setFriendBusy(true);
    setFriendNotice("");
    try {
      await accountApi("/accounts/friends/" + encodeURIComponent(accountId), {method:"DELETE"});
      await refreshFriends();
      setFriendNotice("Friend removed. Shared guild members can still appear in your list.");
    } catch (error) {
      setFriendNotice(error instanceof Error ? error.message : "Unable to remove friend.");
    } finally { setFriendBusy(false); }
  }

  function playerCardActions(person: HalieusPlayerDirectoryEntry): PlayerIdentityAction[] {
    const actions: PlayerIdentityAction[] = [];
    const liveRoom = verifiedSocialRoomByAccountId.get(person.id) ?? null;

    actions.push({
      id: "view-profile",
      label: "View profile",
      detail: "Stats, recent games and player actions",
      onSelect: () => { setSelectedPlayerId(person.id); setView("players"); },
    });

    if (liveRoom?.joinable) {
      actions.push({
        id: "join-live-room",
        label: "Join their game",
        detail: `${liveRoom.gameTitle} · ${liveRoom.code}`,
        onSelect: () => openLiveRoom(liveRoom, "join"),
      });
    }
    if (liveRoom?.spectatable) {
      actions.push({
        id: "spectate-live-room",
        label: "Spectate",
        detail: `${liveRoom.gameTitle} · ${liveRoom.code}`,
        onSelect: () => openLiveRoom(liveRoom, "watch"),
      });
    }
    if (person.id !== account?.id) {
      actions.push({
        id: "request-game",
        label: "Request a game…",
        detail: "Choose the game from their profile",
        onSelect: () => { setSelectedPlayerId(person.id); setView("players"); setInviteNotice(""); },
      });
      if (ownLiveRoom) {
        actions.push({
          id: "invite-active-room",
          label: "Invite to my room",
          detail: `${ownLiveRoom.gameTitle} · ${ownLiveRoom.code}`,
          disabled: invitingPlayerId === person.id,
          onSelect: () => void invitePlayerToOwnRoom(person),
        });
      }
    }

    if (friendIds.includes(person.id)) {
      actions.push({
        id: "remove-friend",
        label: "Remove friend",
        detail: "Stop sharing your Friends list connection",
        disabled: friendBusy,
        onSelect: () => void removeFriend(person.id),
      });
    }
    actions.push({
      id: "copy-username",
      label: "Copy username",
      detail: `@${person.username}`,
      onSelect: () => {
        const value = `@${person.username}`;
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(value)
            .then(() => setInviteNotice(`${value} copied.`))
            .catch(() => setInviteNotice(`Username: ${value}`));
        } else {
          setInviteNotice(`Username: ${value}`);
        }
      },
    });
    return actions;
  }

  async function respondGameRequest(requestId: string, action: "accept" | "decline") {
    try {
      const result = await accountApi<{ ok: true; request: HalieusGameRequestSummary }>(`/accounts/game-requests/${encodeURIComponent(requestId)}/respond`, { method: "POST", body: JSON.stringify({ action }) });
      setGameRequests((current) => current.map((item) => item.id === requestId ? result.request : item));
      if (action === "accept") { onGameSelect(result.request.game as GameId); if (result.request.roomCode) onRoomCodeChange(result.request.roomCode); else onGenerateRoomCode(); setView("games"); setCreateOpen(true); }
    } catch (error) { setDataError(error instanceof Error ? error.message : "Unable to update that game request."); }
  }

  async function actOnGameNotice(action: "accept" | "decline"): Promise<void> {
    if (!gameNotice || gameNoticeBusy) return;
    const notice = gameNotice;
    setGameNoticeBusy(true);
    setGameNoticeError("");
    try {
      if (notice.kind === "request") {
        // Same server-authoritative, recipient-only decision as the Inbox.
        const result = await accountApi<{ ok: true; request: HalieusGameRequestSummary }>(
          `/accounts/game-requests/${encodeURIComponent(notice.id)}/respond`,
          { method: "POST", body: JSON.stringify({ action }) },
        );
        setGameRequests((current) => current.map((item) => item.id === notice.id ? result.request : item));
        if (action === "accept") {
          onGameSelect(result.request.game as GameId);
          if (result.request.roomCode) onRoomCodeChange(result.request.roomCode);
          else onGenerateRoomCode();
          setView("games");
          setCreateOpen(true);
        }
      } else if (action === "decline") {
        // Room invitations use the existing recipient-only dismiss endpoint.
        await accountApi<{ ok: true }>(
          `/accounts/game-invites/${encodeURIComponent(notice.id)}/dismiss`,
          { method: "POST" },
        );
        setGameInvites((current) => current.filter((item) => item.id !== notice.id));
      } else {
        // A room invitation is accepted by opening its authenticated join
        // flow; the game server still decides whether a seat is available.
        onGameSelect(notice.game as GameId);
        onRoomCodeChange(notice.roomCode);
        setJoinIntent("join");
        setJoinOpen(true);
        setShowRecovery(false);
        setView("games");
      }
      setGameNotice(null);
    } catch (error) {
      setGameNoticeError(error instanceof Error ? error.message : "This invitation is no longer available.");
    } finally {
      setGameNoticeBusy(false);
    }
  }

  async function cancelGameRequest(requestId: string) {
    try {
      const result = await accountApi<{ ok: true; request: HalieusGameRequestSummary }>(`/accounts/game-requests/${encodeURIComponent(requestId)}/cancel`, { method: "POST" });
      setGameRequests((current) => current.map((item) => item.id === requestId ? result.request : item));
    } catch (error) { setDataError(error instanceof Error ? error.message : "Unable to cancel that game request."); }
  }

  async function dismissGameInvite(inviteId: string) {
    setGameInvites((current) => current.filter((invite) => invite.id !== inviteId));
    try {
      await accountApi<{ ok: true }>(`/accounts/game-invites/${encodeURIComponent(inviteId)}/dismiss`, { method: "POST" });
    } catch { /* the next poll will reconcile server state */ }
  }

  async function respondGuildInvitation(invitation: HalieusGuildInvitation, action: "accept" | "decline") {
    try {
      await accountApi<{ ok: true; invitation: HalieusGuildInvitation }>(
        `/guilds/invitations/${encodeURIComponent(invitation.id)}/respond`,
        { method: "POST", body: JSON.stringify({ action }) },
      );
      setGuildInvites((current) => current.filter((item) => item.id !== invitation.id));
      if (action === "accept") {
        setInboxOpen(false);
        setView("guilds");
      }
    } catch (error) {
      setDataError(error instanceof Error ? error.message : "Unable to respond to that guild invitation.");
    }
  }

  async function openAcceptedGameRequest(request: HalieusGameRequestSummary) {
    const incoming = request.recipientAccountId === account?.id;
    try {
      const result = await accountApi<{ ok: true; request: HalieusGameRequestSummary }>(`/accounts/game-requests/${encodeURIComponent(request.id)}/close`, { method: "POST" });
      setGameRequests((current) => current.map((item) => item.id === request.id ? result.request : item));
    } catch { /* launch can still proceed; the next poll will reconcile */ }
    onGameSelect(request.game as GameId);
    if (request.roomCode) onRoomCodeChange(request.roomCode);
    setInboxOpen(false);
    setView("games");
    if (incoming) setCreateOpen(true);
    else { setJoinIntent("join"); setJoinOpen(true); }
  }
  async function toggleFullscreen() {
    setFullscreenNotice("");
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (!fullscreenSupported) {
        setFullscreenNotice(fullscreenUnavailableMessage());
        return;
      }
      await document.documentElement.requestFullscreen();
    } catch {
      setFullscreenNotice("Full screen was blocked by this browser or installed window.");
    }
  }

  function openRankedLeaderboard(game: GameId) {
    if (game === "mega-board") { onOpenLeaderboard(); return; }
    if (game === "poker") { onOpenPokerLeaderboard(); return; }
    setRankedLeaderboardGame(game);
  }

  function rankedLeaderboardAction(game: GameId, active: boolean) {
    if (!active) return null;
    return <button type="button" className="button-muted ranked-universal-leaderboard-button" onClick={() => openRankedLeaderboard(game)}>🏆 View {GAME_BY_ID[game].name} leaderboard</button>;
  }

  // Room-entry overlays are portalled outside the animated Games view so fixed
  // positioning is always relative to the real browser viewport. If Halieus is
  // ever fullscreened on a node other than <html>, keep the overlay inside that
  // fullscreen tree so the browser does not hide it.
  const overlayHost = typeof document === "undefined"
    ? null
    : document.fullscreenElement instanceof HTMLElement && document.fullscreenElement !== document.documentElement
      ? document.fullscreenElement
      : document.body;

  const ticTacToeOverlay = ticTacToeOpen && ticTacToeEnabled && account?.id && overlayHost ? createPortal(<div className="halieus-create-backdrop halieus-viewport-overlay"><TicTacToeCouchPreview key={account.id} accountId={account.id} initialGuestCode={ticTacToeIncoming} onClose={()=>{setTicTacToeOpen(false);setTicTacToeIncoming("");if(readTicTacToePairingLink())window.history.replaceState(null,"",window.location.pathname+window.location.search);}}/></div>,overlayHost):null;
  const createOverlay = createOpen && overlayHost ? createPortal(
    <div className="halieus-create-backdrop halieus-viewport-overlay" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setCreateOpen(false)}>
      <PreGameShell game={selectedGame} onClose={() => setCreateOpen(false)} style={{ ["--game-create-accent" as string]: gameAccent }}>
        {connectFourSelected && couchEnabled && props.onCouchPaired && <div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Connect Four play style"><button type="button" aria-pressed={!showCouch} className={!showCouch?"active":""} onClick={()=>{setCouchSelected(false);setIncomingCouchCode("");}}><span className="hgr-mode-emoji" aria-hidden="true">🌐</span> Online</button><button type="button" aria-pressed={showCouch} className={showCouch?"active":""} onClick={()=>{setCouchSelected(true);onConnectFourMatchModeChange("casual");}}><span className="hgr-mode-emoji" aria-hidden="true">👥</span> Couch Co-op</button></div>}
        {showCouch ? <><div className="connect-four-series-picker"><p>MATCH FORMAT</p>{([1,3,5] as ConnectFourBestOf[]).map(value=><button type="button" key={value} className={connectFourBestOf===value?"is-active":""} onClick={()=>onConnectFourBestOfChange(value)}>Best of {value}</button>)}</div><CouchPairingPanel key={account?.id} accountId={account?.id??""} initialGuestCode={incomingCouchCode} bestOf={connectFourBestOf} onPaired={room=>{setCreateOpen(false);props.onCouchPaired?.(room);}}/></> : <>
        <div className="halieus-game-options">
          {megaSelected && <>
            {betaMode && <div className="halieus-rule-note mega-beta-mode-notice" role="status"><strong>Beta Tournament Practice</strong><small>Casual and Blitz are available for practice. Ranked is locked. No Gamer Score, ratings, achievements or official statistics. Exit the Test Lab to create a normal Ranked match.</small>{props.onExitBetaMode && <button type="button" className="button-outline" onClick={props.onExitBetaMode}>Exit Beta Test Lab</button>}</div>}
            <div className="mega-mode-configuration"><MegaMatchModePicker value={ranked ? "ranked" : blitz ? "blitz" : "casual"} onChange={onMatchModeChange} locked={betaMode ? { ranked: "Ranked is unavailable in Beta practice. Casual and Blitz are available." } : {}} busy={isCreating} />{rankedLeaderboardAction("mega-board", ranked)}{!ranked && <label className="free-parking-toggle"><input type="checkbox" checked={freeParkingJackpotEnabled} onChange={(event) => onFreeParkingJackpotChange(event.target.checked)} /><span><strong>Free Parking jackpot</strong><small>Taxes and eligible Bank fines build the pot.</small></span></label>}</div>
            <section className="mega-create-cosmetics" aria-label="Mega Board appearance">
              <div><p>BOARD APPEARANCE</p><strong>Choose the table before the room starts</strong><small>Unlocked boards, requirements and beta previews live here. Cosmetics never change board geometry or rules.</small></div>
              <SkinLibraryButton stats={personalStats} betaMode={betaMode} slots={["mega-board"]} />
            </section>
          </>}
          {pokerSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Poker match type"><button type="button" aria-pressed={pokerMatchMode === "casual"} className={pokerMatchMode === "casual" ? "active" : ""} onClick={() => onPokerMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={pokerMatchMode === "ranked"} className={pokerMatchMode === "ranked" ? "active" : ""} onClick={() => onPokerMatchModeChange("ranked")}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked</button></div>{rankedLeaderboardAction("poker", pokerMatchMode === "ranked")}<div className="poker-variant-picker"><p>POKER VARIANT</p><button type="button" className="poker-variant-live" aria-pressed={pokerVariant === "texas-holdem"} onClick={() => onPokerVariantChange("texas-holdem")}><span>♠</span><div><strong>Texas Hold’em</strong><small>Live now</small></div><b>Play</b></button><div className="poker-variant-roadmap"><span>Omaha <i>Coming soon</i></span><span>Five-Card Draw <i>Planned</i></span><span>Seven-Card Stud <i>Planned</i></span></div></div><div className="poker-home-settings"><label>Starting stack<select value={pokerStartingChips} onChange={(event) => onPokerStartingChipsChange(Number(event.target.value))}><option value={2500}>Quick · 2,500</option><option value={5000}>Standard · 5,000</option><option value={10000}>Deep · 10,000</option></select></label><label>Blinds<select value={`${pokerSmallBlind}/${pokerBigBlind}`} onChange={(event) => { const [small, big] = event.target.value.split("/").map(Number); onPokerSmallBlindChange(small); onPokerBigBlindChange(big); }}><option value="10/20">10 / 20</option><option value="25/50">25 / 50</option><option value="50/100">50 / 100</option></select></label></div></>}
          {whotSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="WHOT match type"><button type="button" aria-pressed={whotMatchMode === "casual"} className={whotMatchMode === "casual" ? "active" : ""} onClick={() => onWhotMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={whotMatchMode === "ranked"} className={whotMatchMode === "ranked" ? "active" : ""} onClick={() => { setWhotAiCount(0); onWhotMatchModeChange("ranked"); }}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked</button></div>{rankedLeaderboardAction("whot", whotMatchMode === "ranked")}<div className="word-arena-create-settings"><label>AI players<select value={whotAiCount} disabled={whotMatchMode === "ranked"} onChange={(event) => setWhotAiCount(Number(event.target.value))}>{Array.from({ length: 8 }, (_, value) => <option key={value} value={value}>{value === 0 ? "None" : `${value} AI player${value === 1 ? "" : "s"}`}</option>)}</select></label><label>AI difficulty<select value={whotAiDifficulty} disabled={whotAiCount === 0 || whotMatchMode === "ranked"} onChange={(event) => setWhotAiDifficulty(event.target.value as WhotAiDifficulty)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></label></div><div className="halieus-rule-note"><strong>WHOT · rebuilt</strong><small>Classic shedding · action cards 1 / 2 / 5 / 8 / 14 / 20 · {1 + whotAiCount} starting seat{whotAiCount === 0 ? "" : "s"}.</small></div></>}
          {ludoSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Ludo match type"><button type="button" aria-pressed={ludoMatchMode === "casual"} className={ludoMatchMode === "casual" ? "active" : ""} onClick={() => onLudoMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={ludoMatchMode === "ranked"} className={ludoMatchMode === "ranked" ? "active" : ""} onClick={() => onLudoMatchModeChange("ranked")}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked placement</button></div>{rankedLeaderboardAction("ludo", ludoMatchMode === "ranked")}<div className="halieus-rule-note"><strong>{ludoMatchMode === "ranked" ? "Ludo · Placement Ranked" : "Ludo"}</strong><small>{ludoMatchMode === "ranked" ? "2–4 human players · table placement matters. Ranked compares where you finish against every opponent in that room; AI seats are not eligible." : "Race all four pieces home under the HGR classic ruleset."}</small></div></>}
          {blackjackSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Blackjack match type"><button type="button" aria-pressed={blackjackMatchMode === "casual"} className={blackjackMatchMode === "casual" ? "active" : ""} onClick={() => onBlackjackMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={blackjackMatchMode === "ranked"} className={blackjackMatchMode === "ranked" ? "active" : ""} onClick={() => { setBlackjackAiCount(0); onBlackjackMatchModeChange("ranked"); }}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked</button></div>{rankedLeaderboardAction("blackjack", blackjackMatchMode === "ranked")}<div className="word-arena-create-settings"><label>AI players<select value={blackjackAiCount} disabled={blackjackMatchMode === "ranked"} onChange={(event) => setBlackjackAiCount(Number(event.target.value))}>{Array.from({ length: 5 }, (_, value) => <option key={value} value={value}>{value === 0 ? "None" : `${value} AI player${value === 1 ? "" : "s"}`}</option>)}</select></label><label>AI difficulty<select value={blackjackAiDifficulty} disabled={blackjackAiCount === 0 || blackjackMatchMode === "ranked"} onChange={(event) => setBlackjackAiDifficulty(event.target.value as BlackjackAiDifficulty)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></label></div><div className="halieus-rule-note"><strong>Blackjack · rebuilt</strong><small>6 decks · dealer stands soft 17 · blackjack 3:2 · virtual chips only · {1 + blackjackAiCount} starting seat{blackjackAiCount === 0 ? "" : "s"}.</small></div></>}
          {sparSelected && <><div className="match-tabs is-three-mode mega-match-tabs hgr-mode-choice-group" role="group" aria-label="Spar match mode"><button type="button" aria-pressed={sparMatchMode === "casual"} className={sparMatchMode === "casual" ? "active" : ""} onClick={() => setSparMatchMode("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" disabled={!account || betaMode} aria-pressed={sparMatchMode === "ranked"} className={sparMatchMode === "ranked" ? "active" : ""} onClick={() => { setSparMatchMode("ranked"); setSparTableFormat("duel"); }}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked 1v1</button><button type="button" aria-pressed={sparMatchMode === "custom"} className={sparMatchMode === "custom" ? "active" : ""} onClick={() => setSparMatchMode("custom")}><span className="hgr-mode-emoji" aria-hidden="true">⚙️</span> Custom</button></div>{rankedLeaderboardAction("spar", sparMatchMode === "ranked")}<div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Spar table format"><button type="button" aria-pressed={sparTableFormat === "duel"} className={sparTableFormat === "duel" ? "active" : ""} onClick={() => setSparTableFormat("duel")}><span className="hgr-mode-emoji" aria-hidden="true">⚔️</span> 1v1</button><button type="button" aria-pressed={sparTableFormat === "multiplayer"} className={sparTableFormat === "multiplayer" ? "active" : ""} disabled={sparMatchMode === "ranked"} onClick={() => setSparTableFormat("multiplayer")}><span className="hgr-mode-emoji" aria-hidden="true">👥</span> Multiplayer</button></div><div className="halieus-rule-note"><strong>{sparMatchMode === "custom" ? "Spar · Custom" : sparTableFormat === "duel" ? "Spar · 1v1 duel" : "Spar · Multiplayer"}</strong><small>{sparMatchMode === "custom" ? `${sparCustom.handSize} cards per hand · ${sparTableFormat === "duel" ? 2 : sparCustomCapacity(sparCustom)} maximum seats.` : sparMatchMode === "ranked" ? "Two distinct signed-in human players · Traditional 35-card deck · Fixed two-stone follow-suit penalty · Verified results only." : sparTableFormat === "duel" ? "Exactly two seats · Human or CPU opponent · Traditional 35-card deck." : "2–8 players · 35 cards for 2–7, 40 for eight · Larger tables are an HGR house variant."} {sparMatchMode === "custom" ? " Custom rules · No Ranked ratings." : ` Five tricks · Only the last trick scores · Five-stone match pool · ${sparMatchMode === "ranked" ? "Ranked Beta" : "Casual Beta"}.`}</small></div>{sparMatchMode === "custom" && <><div className="word-arena-create-settings"><label>Hand size<select value={sparCustom.handSize} onChange={e=>setSparCustom(c=>({...c,handSize:Number(e.target.value) as 5|7}))}><option value={5}>5 cards</option><option value={7}>7 cards</option></select></label><label>Deck<select value={sparCustom.deck} onChange={e=>setSparCustom(c=>({...c,deck:e.target.value as SparCustomSettings["deck"]}))}><option value="traditional">Traditional · 35</option><option value="full">Include A♠ · 36</option><option value="noaces">Remove aces · 32</option><option value="expanded">HGR expanded · 40</option></select></label><label>Scoring<select value={sparCustom.scoring} onChange={e=>setSparCustom(c=>({...c,scoring:e.target.value as SparCustomSettings["scoring"]}))}><option value="stones">Stone pool</option><option value="target">Target score</option><option value="free">Free play</option></select></label><label>Incorrect suit penalty<select value={sparCustom.revokePenalty??0} onChange={e=>setSparCustom(c=>({...c,revokePenalty:Number(e.target.value)}))}>{SPAR_REVOKE_PENALTIES.map(n=><option key={n} value={n}>{n===0?"Restart only":n+" "+(sparCustom.scoring==="stones"?"stone":"point")+(n===1?"":"s")+" penalty"}</option>)}</select></label>{sparCustom.scoring !== "free" && <label>{sparCustom.scoring==="stones"?"Stone pool":"Target points"}<select value={sparCustom.amount} onChange={e=>setSparCustom(c=>({...c,amount:Number(e.target.value)}))}>{[5,10,15,20,30].map(n=><option key={n} value={n}>{n}</option>)}</select></label>}</div>{(["underTen","showBottom","doubleFinish"] as const).map((key,i)=><label key={key} className="free-parking-toggle"><input type="checkbox" checked={sparCustom[key]} onChange={e=>setSparCustom(c=>({...c,[key]:e.target.checked}))}/><span><strong>{["Under-Ten","Show Bottom Card","Double Finish"][i]}</strong><small>{["Exchange an opening hand containing only cards below ten, if spare cards permit.","Request the bottom undealt card during the penultimate trick.","Score both final tricks when the same player wins both with sixes or sevens."][i]}</small></span></label>)}</>}</>}
          {ayoSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Ayo match type"><button type="button" aria-pressed={ayoMatchMode === "casual"} className={ayoMatchMode === "casual" ? "active" : ""} onClick={() => onAyoMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={ayoMatchMode === "ranked"} className={ayoMatchMode === "ranked" ? "active" : ""} onClick={() => onAyoMatchModeChange("ranked")}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked duel</button></div>{rankedLeaderboardAction("ayo", ayoMatchMode === "ranked")}<div className="halieus-rule-note"><strong>Ayo · Traditional Yoruba rules</strong><small>{ayoMatchMode === "ranked" ? "Ranked is human vs human. Match result drives duel rating; captured-seed differential is retained as a tie-break statistic." : "2 players · 12 houses · 48 seeds · relay sowing · server-authoritative captures and feeding."}</small></div></>}
          {wordBoardSelected && <><div className="match-tabs is-three-mode mega-match-tabs hgr-mode-choice-group" role="group" aria-label="Word Board dictionary mode"><button type="button" aria-pressed={wordBoardDictionaryMode === "standard"} className={wordBoardDictionaryMode === "standard" ? "active" : ""} onClick={() => setWordBoardDictionaryMode("standard")}><span className="hgr-mode-emoji" aria-hidden="true">📖</span> Standard</button><button type="button" aria-pressed={wordBoardDictionaryMode === "challenge"} className={wordBoardDictionaryMode === "challenge" ? "active" : ""} onClick={() => setWordBoardDictionaryMode("challenge")}><span className="hgr-mode-emoji" aria-hidden="true">⚔️</span> Challenge</button><button type="button" aria-pressed={wordBoardDictionaryMode === "open"} className={wordBoardDictionaryMode === "open" ? "active" : ""} onClick={() => setWordBoardDictionaryMode("open")}><span className="hgr-mode-emoji" aria-hidden="true">💬</span> Open / slang</button></div><div className="halieus-rule-note"><strong>Word Board · HGR original</strong><small>2–4 players · 15×15 crossword table · seven-tile racks · {wordBoardDictionaryMode === "challenge" ? "the next player may challenge the previous play" : wordBoardDictionaryMode === "open" ? "broader informal/slang vocabulary is accepted" : "standard English words are checked automatically"} · premium squares.</small></div></>}
          {connectFourSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Connect Four match type"><button type="button" aria-pressed={connectFourMatchMode === "casual"} className={connectFourMatchMode === "casual" ? "active" : ""} onClick={() => onConnectFourMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={connectFourMatchMode === "ranked"} className={connectFourMatchMode === "ranked" ? "active" : ""} onClick={() => { onConnectFourMatchModeChange("ranked"); if (connectFourBestOf === 1) onConnectFourBestOfChange(3); }}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked series</button></div>{rankedLeaderboardAction("connect-four", connectFourMatchMode === "ranked")}<div className="connect-four-series-picker"><p>MATCH FORMAT</p>{([1,3,5] as ConnectFourBestOf[]).map((value) => <button type="button" key={value} disabled={connectFourMatchMode === "ranked" && value === 1} className={connectFourBestOf === value ? "is-active" : ""} onClick={() => onConnectFourBestOfChange(value)}>Best of {value}</button>)}</div><div className="halieus-rule-note"><strong>{connectFourMatchMode === "ranked" ? "Connect Four · Ranked series" : "Connect Four"}</strong><small>{connectFourMatchMode === "ranked" ? `Human vs human · best-of-${connectFourBestOf} · the full series is one Ranked result. Round differential is a tie-break statistic.` : `Two-player quick duel. Win ${Math.floor(connectFourBestOf / 2) + 1} round${connectFourBestOf === 1 ? "" : "s"} to take the match.`}</small></div></>}
          {hiddenDictatorSelected && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Hidden Dictator match type"><button type="button" aria-pressed={hiddenDictatorMatchMode === "casual"} className={hiddenDictatorMatchMode === "casual" ? "active" : ""} onClick={() => onHiddenDictatorMatchModeChange("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={hiddenDictatorMatchMode === "ranked"} className={hiddenDictatorMatchMode === "ranked" ? "active" : ""} onClick={() => onHiddenDictatorMatchModeChange("ranked")}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked</button></div>{rankedLeaderboardAction("hidden-dictator", hiddenDictatorMatchMode === "ranked")}<div className="halieus-rule-note"><strong>Hidden Dictator · Beta</strong><small>5–10 players · hidden roles · government votes · private policy decisions.</small></div></>}
          {selectedClassicGame && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label={`${selected.name} match type`}><button type="button" aria-pressed={classicMatchModes[selectedClassicGame] === "casual"} className={classicMatchModes[selectedClassicGame] === "casual" ? "active" : ""} onClick={() => onClassicMatchModeChange(selectedClassicGame, "casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={classicMatchModes[selectedClassicGame] === "ranked"} className={classicMatchModes[selectedClassicGame] === "ranked" ? "active" : ""} onClick={() => { setClassicAiCount(0); onClassicMatchModeChange(selectedClassicGame, "ranked"); }}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked</button></div>{rankedLeaderboardAction(selectedClassicGame, classicMatchModes[selectedClassicGame] === "ranked")}<div className="word-arena-create-settings"><label>AI players<select value={classicAiCount} disabled={classicMatchModes[selectedClassicGame] === "ranked"} onChange={(event) => setClassicAiCount(Number(event.target.value))}>{Array.from({ length: selectedClassicGame === "cheat" ? 6 : 4 }, (_, value) => <option key={value} value={value}>{value === 0 ? "None" : `${value} AI player${value === 1 ? "" : "s"}`}</option>)}</select></label><label>AI difficulty<select value={classicAiDifficulty} disabled={classicAiCount === 0 || classicMatchModes[selectedClassicGame] === "ranked"} onChange={(event) => setClassicAiDifficulty(event.target.value as ClassicAiDifficulty)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></label></div><div className="halieus-rule-note"><strong>{selected.name}</strong><small>{selectedClassicGame === "cheat" ? `2–6 players · hidden cards · bluff the required rank · Call Cheat to challenge · ${1 + classicAiCount} starting seats.` : `2–4 players · double-six set · draw from the boneyard when blocked · ${1 + classicAiCount} starting seats.`}</small></div></>}
          {selectedWordArenaGame === "word-game" && <><div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label="Word Game puzzle type"><button type="button" aria-pressed={wordGameMode === "daily"} className={wordGameMode === "daily" ? "active" : ""} onClick={() => setWordGameMode("daily")}><span className="hgr-mode-emoji" aria-hidden="true">📅</span> Daily Puzzle</button><button type="button" aria-pressed={wordGameMode === "practice"} className={wordGameMode === "practice" ? "active" : ""} onClick={() => setWordGameMode("practice")}><span className="hgr-mode-emoji" aria-hidden="true">🎯</span> Practice</button></div><div className="halieus-rule-note"><strong>{wordGameMode === "daily" ? "Daily Puzzle" : "Practice Puzzle"}</strong><small>{wordGameMode === "daily" ? "Single-player · the same five-letter puzzle for everyone today · your first completed attempt counts toward the leaderboard." : "Single-player · six guesses · random practice puzzle · does not affect daily rank or streaks."}</small></div></>}
          {(selectedWordArenaGame === "password" || selectedWordArenaGame === "anagrams-race") && <>
            <div className="match-tabs is-two-mode hgr-mode-choice-group" role="group" aria-label={`${selected.name} match type`}><button type="button" aria-pressed={wordArenaMatchMode === "casual"} className={wordArenaMatchMode === "casual" ? "active" : ""} onClick={() => setWordArenaMatchMode("casual")}><span className="hgr-mode-emoji" aria-hidden="true">🎮</span> Casual</button><button type="button" aria-pressed={wordArenaMatchMode === "ranked"} className={wordArenaMatchMode === "ranked" ? "active" : ""} onClick={() => setWordArenaMatchMode("ranked")}><span className="hgr-mode-emoji" aria-hidden="true">🏆</span> Ranked</button></div>{selectedWordArenaGame && rankedLeaderboardAction(selectedWordArenaGame, wordArenaMatchMode === "ranked")}
            <div className="word-arena-create-settings is-human-only">
              <label>Points to win<select value={wordArenaTargetScore} onChange={(event) => setWordArenaTargetScore(Number(event.target.value))}>{[3,5,7,9].map((value) => <option key={value} value={value}>First to {value}</option>)}</select><small>Choose the length of this {wordArenaMatchMode === "casual" ? "casual" : "ranked"} match.</small></label>
              <div className="word-arena-human-only-note"><strong>Human players only</strong><small>{selectedWordArenaGame === "password" ? "Password relies on human clue-giving and interpretation." : "Anagrams Race is a human speed contest; computer opponents are intentionally disabled."}</small></div>
            </div>
            <div className="halieus-rule-note"><strong>{selected.name}</strong><small>{selectedWordArenaGame === "password" ? `2–8 human players · rotating clue giver · one-word clues · first to ${wordArenaTargetScore} points.` : `2–8 human players · shared scrambled word · first correct solve scores · first to ${wordArenaTargetScore} points.`}</small></div>
          </>}
        </div>
        <form onSubmit={createAction} className="modern-form halieus-create-form">
          <label>Your player identity<input value={playerName} onChange={(event) => onPlayerNameChange(event.target.value)} readOnly={Boolean(account && !betaMode)} maxLength={24} /><small>{betaMode ? "Test identity · results are excluded from your account record." : account ? `Using ${account.displayName} from your Halieus account.` : "This name appears in the room."}</small></label>
          <label>New room code<div className="input-action-row"><input value={roomCode} onChange={(event) => onRoomCodeChange(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={6} /><button type="button" className="button-muted compact-button" onClick={onGenerateRoomCode}>Generate</button></div></label>
          {hostOff && <p role="status">Hosting this game is off for your account.</p>}
          <button type="submit" disabled={disabled || hostOff} className="button-primary full-button">{isCreating ? "Creating…" : pokerSelected || blackjackSelected ? `Create ${selected.name} table` : `Create ${selected.name} room`}</button>
        </form>
        </>}
      </PreGameShell>
    </div>,
    overlayHost,
  ) : null;

  const genericRankedLeaderboardOverlay = rankedLeaderboardGame && overlayHost ? createPortal(
    <div className="leaderboard-backdrop leaderboard-backdrop-global" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setRankedLeaderboardGame(null)}>
      <section className="leaderboard-modal glass-card halieus-generic-ranked-leaderboard" role="dialog" aria-modal="true" aria-label={`${GAME_BY_ID[rankedLeaderboardGame].name} Ranked leaderboard`} style={{ background: theme.cardBackground, borderColor: theme.border, color: theme.text, ["--game-icon-accent" as string]: GAME_BY_ID[rankedLeaderboardGame].accent }}>
        <header className="leaderboard-header">
          <div className="halieus-ranked-modal-title"><img src={GAME_BY_ID[rankedLeaderboardGame].icon} alt="" /><div><p className="modal-eyebrow">Ranked · {GAME_BY_ID[rankedLeaderboardGame].name}</p><h2>🏆 Leaderboard</h2><small style={{ color: theme.mutedText }}>Ranked standings are separated by game.</small></div></div>
          <div className="leaderboard-header-actions"><button type="button" className="button-ghost leaderboard-close" aria-label="Close leaderboard" onClick={() => setRankedLeaderboardGame(null)}>✕</button></div>
        </header>
        {rankedFormatFor(rankedLeaderboardGame) && <section className="halieus-ranked-format-card">
          <div><small>RANKING MODEL</small><strong>{rankedFormatFor(rankedLeaderboardGame)!.label}</strong><span>{rankedFormatFor(rankedLeaderboardGame)!.summary}</span></div>
          <div className="halieus-ranked-format-grid">
            <article><small>FORMAT</small><span>{rankedFormatFor(rankedLeaderboardGame)!.format}</span></article>
            <article><small>SCORING</small><span>{rankedFormatFor(rankedLeaderboardGame)!.scoring}</span></article>
            <article><small>TIE BREAKERS</small><span>{rankedFormatFor(rankedLeaderboardGame)!.tieBreakers.join(" · ")}</span></article>
            <article><small>PROVISIONAL</small><span>{rankedFormatFor(rankedLeaderboardGame)!.provisionalMatches} ranked match{rankedFormatFor(rankedLeaderboardGame)!.provisionalMatches === 1 ? "" : "es"} before the rating is considered established.</span></article>
          </div>
        </section>}
        {genericRankedLoading ? <div className="leaderboard-empty-state" style={{ borderColor: theme.border }}><div aria-hidden="true">↻</div><strong>Rebuilding verified standings…</strong><span style={{ color: theme.mutedText }}>HGR is reading finalized Ranked match archives for this game.</span></div>
        : genericRankedError ? <div className="leaderboard-empty-state" style={{ borderColor: theme.border }}><div aria-hidden="true">!</div><strong>Standings unavailable</strong><span style={{ color: theme.mutedText }}>{genericRankedError}</span></div>
        : genericRankedSnapshot?.entries.length ? <div className="halieus-generic-ranked-list">
          {genericRankedSnapshot.entries.map((entry) => <article key={entry.accountId} className="halieus-generic-ranked-row">
            <strong className="halieus-generic-ranked-position">#{entry.rank}</strong>
            <span className="halieus-generic-ranked-player"><strong>{entry.displayName}</strong><small>{entry.provisional ? `Provisional · ${entry.matches}/${rankedFormatFor(rankedLeaderboardGame)?.provisionalMatches ?? 5} matches` : `${entry.matches} ranked matches`}</small></span>
            <span><small>Rating</small><strong>{entry.rating}</strong></span>
            <span><small>Record</small><strong>{entry.wins}-{entry.losses}{entry.draws ? `-${entry.draws}` : ""}</strong></span>
            {rankedLeaderboardGame === "connect-four" && <span><small>Round diff</small><strong>{(entry.roundDifferential ?? 0) >= 0 ? "+" : ""}{entry.roundDifferential ?? 0}</strong></span>}
            {rankedLeaderboardGame === "ludo" && <span><small>Avg place</small><strong>{entry.averagePlacement?.toFixed(2) ?? "—"}</strong></span>}
            {(rankedLeaderboardGame === "ayo" || rankedLeaderboardGame === "spar") && <span><small>{rankedLeaderboardGame === "spar" ? "Stone diff" : "Seed diff"}</small><strong>{(entry.scoreDifferential ?? 0) >= 0 ? "+" : ""}{entry.scoreDifferential ?? 0}</strong></span>}
          </article>)}
        </div>
        : <div className="leaderboard-empty-state" style={{ borderColor: theme.border }}>
          <div aria-hidden="true">🏆</div><strong>No completed Ranked {GAME_BY_ID[rankedLeaderboardGame].name} results yet</strong><span style={{ color: theme.mutedText }}>Standings appear only after finalized, verified, non-Beta Ranked matches. HGR does not invent seed data.</span>
        </div>}
      </section>
    </div>,
    overlayHost,
  ) : null;

  const inboxOverlay = inboxOpen && overlayHost ? createPortal(
    <div className="halieus-inbox-backdrop" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setInboxOpen(false)}>
      <section className="halieus-inbox-panel panel-enter" role="dialog" aria-modal="true" aria-label="Halieus inbox">
        <header>
          <div><p>PLAYER INBOX</p><h2>Notifications & activity</h2><span>Requests, invitations and verified friends or guild contacts joining games appear here.</span></div>
          <button type="button" onClick={() => setInboxOpen(false)} aria-label="Close inbox">×</button>
        </header>
        <div className="hgr-inbox-toolbar">
          <div><strong>{inboxCount > 0 ? `${inboxCount} unread` : "All caught up"}</strong>
            <small>Newest first · Read messages stay here until resolved or cleared</small></div>
          <button type="button" className="button-muted" disabled={inboxCount === 0}
            onClick={() => void markAllInboxRead()}>Mark all as read</button>
        </div>
        {inboxReadError && <p role="alert" className="hgr-inbox-read-error">{inboxReadError}</p>}
        {inboxTimeline.length === 0 && <div className="halieus-inbox-empty">
          <strong>You’re all caught up.</strong><span>Room invitations, messages and social activity appear here.</span>
        </div>}
        <section className="halieus-inbox-group hgr-inbox-timeline" aria-label="Notifications ordered by date">
        {inboxTimeline.map(event => {
          const isRead = event.kind === "social" ? event.notice.read
            : event.kind === "guild-message" ? readGuildMessages.has(event.key)
            : readInboxKeys.has(event.key);
          const markOne = () => event.kind === "social"
            ? socialActivity.markOne(event.notice.id)
            : event.kind === "guild-message"
              ? markGuildMessageRead(event.notice)
              : void acknowledgeInboxKeys([event.key]);
          const actions = (node: React.ReactNode) => <div className="hgr-inbox-actions">
            {node}
            {!isRead && <button type="button" className="button-muted" onClick={markOne}>Mark read</button>}
          </div>;
          const stamp = <small className="hgr-inbox-date">
            <time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleString()}</time>
            <b>{isRead ? "Read" : "Unread"}</b>
          </small>;
          if (event.kind === "social") {
            const notice = event.notice;
            const room = notice.gameId && notice.roomCode
              ? liveRooms.find(candidate => candidate.game === notice.gameId && candidate.code === notice.roomCode) : null;
            return <article key={event.key} className={`halieus-inbox-item is-guild hgr-social-activity-item ${isRead?"is-read":"is-unread"}`}
              style={{["--inbox-accent" as string]:notice.kind === "game" ? "#65d9ae" : "#83a9f0"}}>
              <span className="halieus-inbox-guild-mark" aria-hidden="true">{notice.kind === "game" ? "●" : "○"}</span>
              <span>{stamp}<strong>{notice.title}</strong><em>{notice.detail}</em></span>
              {actions(<>
                {room?.joinable && <button className="button-primary" type="button"
                  onClick={() => { socialActivity.markOne(notice.id); setInboxOpen(false); openLiveRoom(room, "join"); }}>Join</button>}
                {room?.spectatable && <button className="button-outline" type="button"
                  onClick={() => { socialActivity.markOne(notice.id); setInboxOpen(false); openLiveRoom(room, "watch"); }}>Watch</button>}
              </>)}
            </article>;
          }
          if (event.kind === "request") {
            const request = event.request, incoming = request.recipientAccountId === account?.id;
            const game = GAME_BY_ID[request.game as GameId];
            return <article key={event.key} className={`halieus-inbox-item ${isRead?"is-read":"is-unread"}`}
              style={{["--inbox-accent" as string]:game.accent}}>
              <img src={game.icon} alt="" /><span>{stamp}<strong>{request.senderDisplayName} requested {request.gameTitle}</strong>
                <em>{request.status === "accepted" ? "Accepted" : "Awaiting response"}</em></span>
              {actions(request.status === "accepted"
                ? <button className="button-primary" type="button" onClick={() => void openAcceptedGameRequest(request)}>
                    {incoming ? "Create room" : "Join room"}</button>
                : incoming ? <><button className="button-primary" type="button" onClick={() => void respondGameRequest(request.id, "accept")}>Accept</button>
                    <button className="button-outline" type="button" onClick={() => void respondGameRequest(request.id, "decline")}>Decline</button></>
                  : <button className="button-muted" type="button" onClick={() => void cancelGameRequest(request.id)}>Cancel</button>)}
            </article>;
          }
          if (event.kind === "room") {
            const invite=event.invite, game=GAME_BY_ID[invite.game as GameId];
            const room=liveRooms.find(candidate=>candidate.game===invite.game && candidate.code===invite.roomCode);
            return <article key={event.key} className={`halieus-inbox-item ${isRead?"is-read":"is-unread"}`}
              style={{["--inbox-accent" as string]:game.accent}}>
              <img src={game.icon} alt="" /><span>{stamp}<strong>{invite.senderDisplayName} invited you to {invite.gameTitle}</strong>
                <em>Room {invite.roomCode}</em></span>
              {actions(<>
                {room?.joinable && <button className="button-primary" type="button" onClick={()=>{setInboxOpen(false);openLiveRoom(room,"join");}}>Join</button>}
                {room?.spectatable && <button className="button-outline" type="button" onClick={()=>{setInboxOpen(false);openLiveRoom(room,"watch");}}>Spectate</button>}
                <button className="button-muted" type="button" onClick={() => void dismissGameInvite(invite.id)}>Dismiss</button>
              </>)}
            </article>;
          }
          if (event.kind === "guild-message") {
            const notice=event.notice;
            return <article key={event.key} aria-label="Unread guild messages"
              className={`halieus-inbox-item is-guild ${isRead?"is-read":"is-unread"}`}
              style={{["--inbox-accent" as string]:"#83a9f0"}}>
              <span className="halieus-inbox-guild-mark" aria-hidden="true">✉</span>
              <span>{stamp}<strong>{notice.senderDisplayName} · {notice.guildName}</strong><em>{notice.preview}</em></span>
              {actions(<button type="button" className="button-primary" onClick={() => openGuildMessage(notice)}>View chat</button>)}
            </article>;
          }
          if (event.kind === "friend") {
            const friend=event.request;
            return <article key={event.key} aria-label="Incoming friend requests"
              className={`halieus-inbox-item ${isRead?"is-read":"is-unread"}`}
              style={{["--inbox-accent" as string]:"#83a9f0"}}>
              <span className="halieus-inbox-guild-mark" aria-hidden="true">@</span>
              <span>{stamp}<strong>{friend.senderDisplayName}</strong><em>@{friend.senderUsername} wants to add you</em></span>
              {actions(<>
                <button className="button-primary" type="button" disabled={friendBusy} onClick={()=>void respondToFriend(friend.id,"accept")}>Accept</button>
                <button className="button-outline" type="button" disabled={friendBusy} onClick={()=>void respondToFriend(friend.id,"decline")}>Decline</button>
              </>)}
            </article>;
          }
          const invite=event.invite;
          return <article key={event.key} className={`halieus-inbox-item is-guild ${isRead?"is-read":"is-unread"}`}
            style={{["--inbox-accent" as string]:"#8b5cf6"}}>
            {invite.guildPicture ? <img className="halieus-inbox-guild-mark is-picture" src={invite.guildPicture} alt="" />
              : <span className="halieus-inbox-guild-mark">{invite.guildName.slice(0,2).toUpperCase()}</span>}
            <span>{stamp}<strong>{invite.senderDisplayName} invited you to {invite.guildName}</strong>
              <em>Guild invitation</em></span>
            {actions(<>
              <button className="button-primary" type="button" onClick={()=>void respondGuildInvitation(invite,"accept")}>Accept</button>
              <button className="button-outline" type="button" onClick={()=>void respondGuildInvitation(invite,"decline")}>Decline</button>
            </>)}
          </article>;
        })}
        </section>
      </section>
    </div>,
    overlayHost,
  ) : null;

  const joinOverlay = joinOpen && overlayHost ? createPortal(
    <div className="halieus-join-backdrop halieus-viewport-overlay" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setJoinOpen(false)}>
      <section className={`halieus-join-modal halieus-join-modal-v452 panel-enter ${joinIntent === "watch" ? "is-watch-mode" : ""}`} style={{ ["--game-create-accent" as string]: gameAccent }} role="dialog" aria-modal="true" aria-label={joinIntent === "watch" ? "Watch a Halieus game" : "Join a Halieus game"}>
        <header>
          <div>
            <p>{joinIntent === "watch" ? "WATCH GAME" : "JOIN GAME"}</p>
            <h2>{joinIntent === "watch" ? "Watch a room" : "Enter a room"}</h2>
            <span>{joinIntent === "watch" ? "Choose a game and room code. Spectating never takes a player seat." : "Choose the game, enter the room code, and join the waiting room."}</span>
          </div>
          <button type="button" onClick={() => setJoinOpen(false)} aria-label="Close room entry">×</button>
        </header>

        <section className="halieus-join-selected-game" aria-label={`Selected game: ${selected.name}`}>
          <GameBrandIcon game={selected.id} className="halieus-join-selected-icon" />
          <div><small>SELECTED GAME</small><strong>{selected.name}</strong><span>{selected.subtitle}</span></div>
          <b>{joinIntent === "watch" ? "Spectate" : "Join"}</b>
        </section>

        <div className="halieus-join-games" aria-label="Choose game">
          {GAMES.map((game) => <button type="button" key={game.id} style={{ ["--game-card-accent" as string]: game.accent }} className={selectedGame === game.id ? "is-selected" : ""} aria-pressed={selectedGame === game.id} onClick={() => selectGame(game.id)}>
            <img src={game.icon} alt="" />
            <span>{game.name}</span>
          </button>)}
        </div>

        <section className="halieus-join-entry-card">
          <div className="halieus-join-fields">
            <label>
              <span>{joinIntent === "watch" ? "Watching as" : "Playing as"}</span>
              <input value={betaMode ? playerName : (account?.displayName ?? playerName)} readOnly />
            </label>
            <label>
              <span>Room code</span>
              <input className="halieus-room-code-input" autoFocus value={roomCode} onChange={(event) => onRoomCodeChange(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={6} placeholder="ABC123" inputMode="text" autoCapitalize="characters" />
            </label>
          </div>
          {(seatOff || watchOff) && <p role="status">{seatOff && watchOff ? "Joining and watching are off for this game." :
            seatOff ? "You can watch this game, but taking a seat is off for this account." : "Spectating is off for this account."}</p>}
          <div className="halieus-join-actions">
            {joinIntent === "watch" ? <>
              <button type="button" className="button-primary" disabled={disabled || watchOff || !roomCode.trim()} onClick={spectateAction}>Watch {selected.name}</button>
              <button type="button" className="button-outline" disabled={disabled || seatOff || !roomCode.trim()} onClick={joinAction}>{isJoining ? "Joining…" : "Take a seat instead"}</button>
            </> : <>
              <button type="button" className="button-primary" disabled={disabled || seatOff || !roomCode.trim()} onClick={joinAction}>{isJoining ? "Joining…" : `Join ${selected.name}`}</button>
              <button type="button" className="button-outline" disabled={disabled || watchOff || !roomCode.trim()} onClick={spectateAction}>Watch instead</button>
            </>}
          </div>
        </section>

        <section className={`halieus-recovery-panel ${showRecovery ? "is-open" : ""}`}>
          <button type="button" className="halieus-recovery-toggle" aria-expanded={showRecovery} onClick={() => setShowRecovery((current) => !current)}>
            <span className="halieus-recovery-symbol" aria-hidden="true">↻</span>
            <span><strong>Recover an existing seat</strong><small>Only use this if you already have a recovery key for this room.</small></span>
            <b aria-hidden="true">{showRecovery ? "−" : "+"}</b>
          </button>
          {showRecovery && <div className="halieus-join-recovery">
            <label>
              <span>Recovery key</span>
              <input value={activeRecovery} onChange={(event) => recoveryChange(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} placeholder="Enter saved key" autoCapitalize="characters" />
              <small>This reclaims your previous player seat. It is not needed for a normal room join.</small>
            </label>
            <button type="button" className="button-muted" disabled={disabled || !activeRecovery.trim() || !roomCode.trim()} onClick={manualReconnect}>{selectedGame === "mega-board" ? "Take Over Session" : "Recover seat"}</button>
          </div>}
        </section>

        {visibleMessage && <p className="status-toast" role="status">{visibleMessage}</p>}
      </section>
    </div>,
    overlayHost,
  ) : null;

  return (
    <main className={`halieus-shell page-enter game-bg-${selectedGame}`} style={{ background: theme.pageBackground, color: theme.text, ["--selected-game-accent" as string]: gameAccent }}>
      <div
        className="halieus-game-atmosphere halieus-theme-atmosphere"
        data-atmosphere-source={standardGameAtmosphere ? "game" : customAtmosphereEngine ? "custom" : "theme"}
        data-atmosphere-engine={customAtmosphereEngine ? "custom" : standardGameAtmosphere ? "game" : "profile"}
        data-theme-atmosphere={customAtmosphereEngine ? "custom" : themeMode === "profile" ? themeProfileId : themeMode}
        aria-hidden="true"
      >
        {atmosphereSymbols.map((symbol, index) => <span key={`${symbol}-${index}`} style={{ ["--float-index" as string]: index }}>{symbol}</span>)}
      </div>
      {mobileMenuOpen && <>
        <button type="button" className="halieus-mobile-more-backdrop" onClick={() => setMobileMenuOpen(false)} aria-label="Close More menu" />
        <section id="halieus-mobile-more-sheet" className="halieus-mobile-more-sheet panel-enter" role="dialog" aria-modal="true" aria-label="More navigation">
          <header>
            <div><p>MORE</p><strong>Game Room controls</strong></div>
            <button type="button" className="halieus-mobile-more-close" onClick={() => setMobileMenuOpen(false)} aria-label="Close More menu"><HgrIcon name="close" size={20} /></button>
          </header>
          <nav className="halieus-mobile-more-nav">
            <button type="button" onClick={() => { setView("rankings"); setMobileMenuOpen(false); }}><HgrIcon name="leaderboard" size={20} /><span><strong>Rankings</strong><small>Global ladders</small></span></button>
            {account && !tournamentOff && <button type="button" onClick={() => { setView("tournaments"); setMobileMenuOpen(false); }}><HgrIcon name="leaderboard" size={20} /><span><strong>Tournament Mode</strong><small>Solo and Guild formats</small></span></button>}
            <button type="button" onClick={() => { openJoin("watch"); setMobileMenuOpen(false); }}><HgrIcon name="info" size={20} /><span><strong>Watch Game</strong><small>Spectate a live room</small></span></button>
          </nav>
          <div className="halieus-mobile-admin-utility"><AdminControlLauncher account={account} /></div>
          <div className="halieus-mobile-more-controls" aria-label="Display and app controls">
            <ThemeButton darkMode={darkMode} background={theme.secondaryBackground} colour={theme.text} borderColour={theme.border} onToggle={onToggleDarkMode} />
            <InstallAppButton />
            <NotificationPermissionButton accountId={account?.id} />
          </div>
          {fullscreenNotice && <small className="halieus-fullscreen-note" role="status">{fullscreenNotice}</small>}
          {betaMode && <div className="halieus-beta-badge"><strong>BETA TEST</strong><span>Stats excluded</span></div>}
        </section>
      </>}

      <aside className="halieus-sidebar" aria-label="Halieus navigation">
        <button type="button" className="halieus-mobile-drawer-close" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu"><HgrIcon name="close" size={22} /></button>
        <button type="button" className="halieus-side-brand" onClick={() => { setView("home"); setMobileMenuOpen(false); }} aria-label="Halieus Game Room home"><HalieusBrandMark /><span>Halieus Game Room</span></button>
        {account && <button type="button" className="halieus-side-account halieus-side-account-top" onClick={onOpenAccount}><span className="halieus-avatar-media" style={account.profilePicture ? undefined : { background: account.playerColor }}>{account.profilePicture ? <img src={account.profilePicture} alt="" /> : account.avatar}</span><div><strong>{account.displayName}</strong><small>@{account.username}</small></div><i aria-hidden="true"><HgrIcon name="chevron-right" size={16} /></i></button>}
        <nav className="halieus-side-nav">
          <button type="button" className={view === "home" ? "is-active" : ""} onClick={() => { setView("home"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="home" /></span><b>Home</b></button>
          <button type="button" className={view === "games" ? "is-active" : ""} onClick={() => { setView("games"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="games" /></span><b>Games</b></button>
          <button type="button" className={view === "players" ? "is-active" : ""} onClick={() => { setView("players"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="players" /></span><b>Friends</b></button>
          <button type="button" className={view === "rankings" ? "is-active" : ""} onClick={() => { setView("rankings"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="leaderboard" /></span><b>Rankings</b></button>
          {account && !tournamentOff && <button type="button" className={view === "tournaments" ? "is-active" : ""} onClick={() => { setView("tournaments"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="leaderboard" /></span><b>Tournaments</b></button>}
          {account && !limits.includes("guilds") && <button type="button" className={view === "guilds" ? "is-active" : ""} onClick={() => { setView("guilds"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="guilds" /></span><b>Guilds</b></button>}
          {account && <button type="button" className={inboxOpen ? "is-active halieus-inbox-nav" : "halieus-inbox-nav"} onClick={() => { setInboxOpen(true); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="inbox" /></span><b>Inbox</b>{inboxCount > 0 && <span className="halieus-inbox-badge">{inboxCount > 99 ? "99+" : inboxCount}</span>}</button>}
        </nav>
        <button type="button" className="halieus-global-join" onClick={() => { openJoin("join"); setMobileMenuOpen(false); }}><span className="halieus-nav-icon"><HgrIcon name="plus" /></span><b>Join Game</b></button>
        <div className="halieus-admin-utility"><AdminControlLauncher account={account} /></div>
        <div className="halieus-side-spacer" />
        {betaMode && <div className="halieus-beta-badge"><strong>BETA TEST</strong><span>Stats excluded</span></div>}
        <div className="halieus-side-display-controls" aria-label="Display controls">
          <ThemeButton darkMode={darkMode} background={theme.secondaryBackground} colour={theme.text} borderColour={theme.border} onToggle={onToggleDarkMode} />
          <InstallAppButton />
          <NotificationPermissionButton accountId={account?.id} />
        </div>
        <button type="button" className="halieus-side-fullscreen-primary" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? "Exit full screen" : fullscreenSupported ? "Enter full screen" : "Full screen unavailable"}><span className="halieus-nav-icon"><HgrIcon name={isFullscreen ? "minimize" : "fullscreen"} /></span><b>{isFullscreen ? "Exit Full Screen" : fullscreenSupported ? "Full Screen" : "Full Screen unavailable"}</b></button>
        {fullscreenNotice && <small className="halieus-fullscreen-note" role="status">{fullscreenNotice}</small>}
      </aside>

      <section className="halieus-main">
        <header className="halieus-mobile-bar">
          <button type="button" className="halieus-mobile-brand" onClick={() => { setView("home"); setMobileMenuOpen(false); }}><HalieusBrandMark /><strong>Halieus Game Room</strong></button>
          <div className="halieus-mobile-actions">
            <button type="button" className={mobileMenuOpen ? "halieus-mobile-tools is-active" : "halieus-mobile-tools"} onClick={() => setMobileMenuOpen((open) => !open)} aria-expanded={mobileMenuOpen} aria-controls="halieus-mobile-more-sheet" aria-label="Open more tools"><HgrIcon name="menu" size={20} /></button>
            <button type="button" className="halieus-mobile-top-fullscreen" onClick={() => void toggleFullscreen()} disabled={!fullscreenSupported} aria-label={isFullscreen ? "Exit full screen" : fullscreenSupported ? "Enter full screen" : "Full screen unavailable"} title={isFullscreen ? "Exit full screen" : fullscreenSupported ? "Full screen" : "Full screen unavailable"}><HgrIcon name={isFullscreen ? "minimize" : "fullscreen"} size={19} /></button>
            {account && <button type="button" className={inboxOpen ? "halieus-mobile-inbox is-active" : "halieus-mobile-inbox"} onClick={() => setInboxOpen(true)} aria-label="Open inbox"><HgrIcon name="inbox" size={20} />{inboxCount > 0 && <b className="halieus-mobile-top-badge">{inboxCount > 9 ? "9+" : inboxCount}</b>}</button>}
            {account && <button type="button" className="halieus-mobile-account" onClick={onOpenAccount} aria-label={`Open ${account.displayName} profile`}><span className="halieus-avatar-media" style={account.profilePicture ? undefined : { background: account.playerColor }}>{account.profilePicture ? <img src={account.profilePicture} alt="" /> : account.avatar}</span><i aria-hidden="true" /></button>}
          </div>
        </header>

        {account && (account.role === "owner" || account.role === "admin") && <AdminFeedbackNotice key={account.id} accountId={account.id} onOpen={id => onOpenFeedback ? onOpenFeedback(id) : onOpenAccount()} />}
        {account && onReturnActiveMatch && <ActiveMatchNotice key={account.id} accountId={account.id} onReturn={onReturnActiveMatch} />}

        {view === "home" && <section className="halieus-view view-home panel-enter">
          <section className="halieus-showcase halieus-feature-carousel" style={{ ["--feature-accent" as string]: featuredGame.accent }}>
            <div className="halieus-showcase-copy" aria-live="polite">
              <div key={featuredGameId} className="halieus-feature-copy-stage">
                <p>{betaMode ? "BETA TEST LAB" : `GAME NIGHT STARTS HERE · ${account?.displayName ? `WELCOME BACK, ${account.displayName.toUpperCase()}` : "FEATURED TABLE"}`}</p>
                <h1>{betaMode ? "Test the room before game night." : featuredSeat ? `Continue ${featuredGame.name}.` : `${featuredGame.name} is on deck.`}</h1>
                <span>{betaMode ? "Test rooms stay separate from your normal account record." : featuredSeat ? `Room ${featuredSeat.session?.code} is waiting for you.` : `${featuredGame.subtitle}. Start a room, join with a code, or watch a live table.`}</span>
                <div className="halieus-showcase-actions">
                  {featuredSeat ? <button type="button" className="button-primary" onClick={() => { selectGame(featuredSeat.id); featuredSeat.resume(); }} disabled={disabled}>Continue {featuredSeat.game}</button> : <button type="button" className="button-primary" onClick={() => openCreate(featuredGameId)}>Start {featuredGame.name}</button>}
                  <button type="button" className="button-outline" onClick={() => openJoin("join")}>Join with code</button>
                  <button type="button" className="button-outline halieus-watch-button" onClick={() => openJoin("watch")}>Watch a game</button>
                </div>
                <div className="halieus-showcase-status" aria-label="Game Room status">
                  <button type="button" onClick={() => { setView("games"); setMobileMenuOpen(false); }}><strong>{GAMES.length}</strong><span>games ready</span></button>
                  <button type="button" onClick={() => { setView("players"); setMobileMenuOpen(false); }}><strong>{onlinePlayers.length}</strong><span>connections online</span></button>
                  <button type="button" onClick={() => savedSeats[0] ? savedSeats[0].resume() : setView("games")}><strong>{savedSeats.length}</strong><span>rooms to continue</span></button>
                </div>
              </div>
            </div>
            <div className="halieus-showcase-feature" aria-label={`Featured game: ${featuredGame.name}`}>
              {featureRotation.length > 1 && <button type="button" className="halieus-feature-arrow is-previous" onClick={previousFeature} aria-label="Previous featured game"><HgrIcon name="chevron-left" size={24} /></button>}
              <div key={featuredGameId} className="halieus-feature-card-stage">
                <span className="halieus-showcase-orbit" aria-hidden="true">{featuredGame.motifs.slice(0, 4).map((motif, index) => <i key={`${motif}-${index}`}>{motif}</i>)}</span>
                <img src={featuredGame.icon} alt="" />
                <div><p>{featuredSeat ? "ROOM TO CONTINUE" : "FEATURED NOW"}</p><h2>{featuredGame.name}</h2><span>{featuredSeat ? `Room ${featuredSeat.session?.code}` : featuredGame.subtitle}</span></div>
                <b>{featuredSeat ? "Continue" : featuredGame.status === "beta" ? "Beta" : "Available"}</b>
              </div>
              {featureRotation.length > 1 && <button type="button" className="halieus-feature-arrow is-next" onClick={nextFeature} aria-label="Next featured game"><HgrIcon name="chevron-right" size={24} /></button>}
              <nav className="halieus-feature-rail" aria-label="Featured games">
                {featureRotation.map((gameId, index) => {
                  const game = GAME_BY_ID[gameId];
                  return <button type="button" key={gameId} className={featuredGameId === gameId ? "is-active" : ""} onClick={() => setFeaturedRotationIndex(index)} aria-label={`Show ${game.name}`} aria-current={featuredGameId === gameId ? "true" : undefined}><img src={game.icon} alt="" /><span>{game.name}</span></button>;
                })}
              </nav>
            </div>
          </section>
          <AchievementBar progression={personalStats.progression} compact />
          <section className="halieus-home-discovery" aria-label="Game discovery">
            <header>
              <div><p>DISCOVER</p><h2>Pick your next table</h2><span>A short shortlist for the Home screen. The full library stays under View all games.</span></div>
              <button type="button" onClick={() => { setView("games"); setMobileMenuOpen(false); }}>View all games →</button>
            </header>
            <nav className="halieus-discovery-tabs" aria-label="Game discovery filters">
              {([
                ["featured", "Featured"],
                ["most-played", "Most Played"],
                ["recommended", "Recommended"],
                ["recent", "Recently Played"],
                ["friends", "Friends Are Playing"],
              ] as Array<[DiscoveryShelf, string]>).map(([id, label]) => <button type="button" key={id} className={discoveryShelf === id ? "is-active" : ""} onClick={() => setDiscoveryShelf(id)}>{label}</button>)}
            </nav>
            <div className={`halieus-discovery-row${discoveryGames.length === 0 ? " is-empty" : ""}`}>
              {discoveryGames.map((gameId) => {
                const game = GAME_BY_ID[gameId];
                const stat = personalStats.byGame.find((row) => row.game === gameId);
                const liveCount = liveRooms.filter((room) => room.game === gameId).reduce((count, room) => count + room.humanPlayers.length, 0);
                return <button type="button" key={game.id} className={`halieus-discovery-card tone-${game.tone}`} style={{ ["--game-card-accent" as string]: game.accent }} onClick={() => applyQuickPlay(game.id)}>
                  <span className="halieus-discovery-art"><img src={game.icon} alt="" /></span>
                  <span><strong>{game.name}</strong><small>{game.subtitle}</small><em>{liveCount > 0 ? `${liveCount} playing now` : stat?.played ? `${stat.played} played` : "Try something new"}</em></span>
                  <i>Quick Play →</i>
                </button>;
              })}
              {discoveryShelf === "friends" && discoveryGames.length === 0 && <div className="halieus-discovery-empty"><span aria-hidden="true">◇</span><div><strong>No friend activity to show</strong><small>This shelf stays empty until HGR has a real friend relationship to match against live rooms.</small></div></div>}
            </div>
          </section>
          <section className="halieus-home-social-grid">
            <section className="halieus-section-card halieus-home-player-strip">
              <header><div><p>ONLINE PLAYERS</p><h2>Who’s around</h2></div><button type="button" onClick={() => setView("players")}>View all →</button></header>
              <div>{onlinePlayers.slice(0, 3).map((person) => <PlayerIdentityCard key={person.id} player={person} compact status="Online" detail={verifiedSocialRoomByAccountId.has(person.id) ? "In game" : undefined} className="is-online" actions={playerCardActions(person)} onClick={() => { setSelectedPlayerId(person.id); setView("players"); }} />)}{onlinePlayers.length === 0 && <p>No friends or guild members are online right now.</p>}</div>
            </section>
            <section className="halieus-section-card halieus-home-player-strip">
              <header><div><p>RECENT PLAYERS</p><h2>Play together again</h2></div><button type="button" onClick={() => setView("players")}>View all →</button></header>
              <div>{recentPlayers.slice(0, 3).map((person) => <PlayerIdentityCard key={person.id} player={person} compact status={person.online ? "Online" : undefined} detail={person.online ? undefined : person.lastSeenAt ? `Last seen ${new Date(person.lastSeenAt).toLocaleDateString()}` : "Offline"} className={person.online ? "is-online" : "is-offline"} actions={playerCardActions(person)} onClick={() => { setSelectedPlayerId(person.id); setView("players"); }} />)}{recentPlayers.length === 0 && <p>Your recent friends and guild members will appear here.</p>}</div>
            </section>
          </section>
          {savedSeats.length > 1 && <section className="halieus-section-card halieus-continue-home halieus-continue-secondary"><header><div><p>OTHER ROOMS</p><h2>Ready to rejoin</h2></div><span>{savedSeats.length - 1}</span></header><div className="halieus-continue-list">{savedSeats.slice(1).map((entry) => <div key={entry.id} className="halieus-continue-row"><button type="button" onClick={() => { selectGame(entry.id); entry.resume(); }} disabled={disabled}><GameBrandIcon game={entry.id} /><span><strong>{entry.game}</strong><small>Room {entry.session?.code}</small></span><b>Continue →</b></button><button type="button" onClick={entry.forget} aria-label={`Forget ${entry.game} room`}>×</button></div>)}</div></section>}
          {liveRooms.length > 0 && <section className="halieus-live-games"><header><div><p>ACTIVE GAMES</p><h2>Players are at the table</h2><span>Join an open lobby or watch a game already in progress.</span></div><b>{liveRooms.length} live</b></header><div className="halieus-live-games-strip">{liveRooms.slice(0, 8).map((room) => { const game = GAME_BY_ID[room.game]; const elapsed = room.startedAt ? Math.max(0, Date.now() - room.startedAt) : 0; const mins = Math.floor(elapsed / 60000); return <article key={`${room.game}-${room.code}`} className={`halieus-live-game-card tone-${game.tone}`} style={{ ["--game-card-accent" as string]: game.accent }}><div className="halieus-live-game-brand"><img src={game.icon} alt="" /><span><small>{room.started ? "LIVE NOW" : "OPEN LOBBY"}</small><strong>{game.name}</strong></span><i /></div><div className="halieus-live-game-people"><strong>{room.humanPlayers.length ? room.humanPlayers.join(", ") : `${room.aiCount} AI player${room.aiCount === 1 ? "" : "s"}`}</strong><small>Room {room.code} · {room.playerCount}/{room.maximumPlayers} players{room.started ? ` · ${mins}m` : ""}</small></div><div className="halieus-live-game-actions">{room.joinable && <button type="button" className="button-primary" onClick={() => openLiveRoom(room, "join")}>Join</button>}{room.spectatable && <button type="button" className="button-outline" onClick={() => openLiveRoom(room, "watch")}>Spectate</button>}</div></article>; })}</div></section>}
          {visibleDataError && <p className="halieus-data-note">{visibleDataError}</p>}
        </section>}

        {view === "games" && <section className="halieus-view view-games panel-enter" data-game-layout={gameLibraryView}>
          {account && !tournamentOff && <button type="button" className="button-outline" onClick={() => setView("tournaments")}>Tournament Mode →</button>}
          <header className="halieus-page-heading halieus-game-library-heading">
            <div><p>GAMES</p><h1>Choose your game</h1><span>Browse the library, then open a focused room setup when you are ready to play.</span></div>
            <div className="halieus-game-layout-switch" role="group" aria-label="Game library display">
              <button type="button" className={gameLibraryView === "tiles" ? "is-active" : ""} aria-pressed={gameLibraryView === "tiles"} onClick={() => changeGameLibraryView("tiles")}>
                <span className="halieus-layout-glyph is-tiles" aria-hidden="true"><i /><i /><i /><i /></span> Tiles
              </button>
              <button type="button" className={gameLibraryView === "list" ? "is-active" : ""} aria-pressed={gameLibraryView === "list"} onClick={() => changeGameLibraryView("list")}>
                <span className="halieus-layout-glyph is-list" aria-hidden="true"><i /><i /><i /></span> List
              </button>
              <button type="button" className={gameLibraryView === "gallery" ? "is-active" : ""} aria-pressed={gameLibraryView === "gallery"} onClick={() => changeGameLibraryView("gallery")}>
                <span className="halieus-layout-glyph is-gallery" aria-hidden="true"><i /><i /><i /></span> Gallery
              </button>
            </div>
          </header>
          <GameLibrarySearchPanel query={gameLibrarySearch} category={gameLibraryCategory}
            count={matchingLibraryGames.length+(showTicTacToeLibrary?1:0)} onQueryChange={setGameLibrarySearch}
            onCategoryChange={setGameLibraryCategory} />
          <div className="halieus-games-layout is-library-only">
            <div className="halieus-game-library is-categorized" id="hgr-filtered-game-library">{matchingLibraryGames.length === 0 && !showTicTacToeLibrary && <div className="hgr-library-search-empty" role="status"><strong>No matching games</strong><span>Try another game name or category. The Coming Next roadmap is shown separately.</span><button type="button" onClick={() => { setGameLibrarySearch(""); setGameLibraryCategory("all"); }}>Show all games</button></div>}{GAME_GROUPS.map((group) => { const games = GAMES.filter((game) => game.category === group.id).filter((game) => matchingLibraryIds.has(game.id)); const includePreview=group.id==="board"&&showTicTacToeLibrary; if (!games.length&&!includePreview) return null; return <section key={group.id} className={`halieus-game-category category-${group.id}`}><header><div><h2>{group.label}</h2><span>{group.description}</span></div><b>{games.length+(includePreview?1:0)}</b></header><div>{games.map((game) => <button type="button" key={game.id} style={{ ["--game-card-accent" as string]: game.accent }} className={`halieus-library-card tone-${game.tone} ${selectedGame === game.id ? "is-selected" : ""}`} onClick={() => openCreate(game.id)}><span className="halieus-library-status">{game.status === "beta" ? "Beta" : "Available"}</span><span className="halieus-library-art"><GameBrandIcon game={game.id} /></span><span><strong>{game.name}</strong><small>{game.subtitle}</small></span><i>Create room →</i></button>)}{includePreview&&<button type="button" className="halieus-library-card tone-connect" style={{["--game-card-accent" as string]:TIC_TAC_TOE_PREVIEW.accent}} onClick={()=>setTicTacToeOpen(true)}><span className="halieus-library-status">Preview</span><span className="halieus-library-art" aria-hidden="true">× ○</span><span><strong>{TIC_TAC_TOE_PREVIEW.name}</strong><small>{TIC_TAC_TOE_PREVIEW.subtitle}</small></span><i>Open Couch Co-op →</i></button>}</div></section>; })}</div>
            <section className="halieus-future-games" aria-label="Games in development"><header><div><p>IN DEVELOPMENT</p><h2>Coming next</h2><span>These are the requested replacement modules. They are visible as roadmap items only until real rooms, gameplay and QA exist.</span></div><b>{futureGames.length}</b></header><div>{futureGames.map((game) => <article key={game.name}><span aria-hidden="true">{game.glyph}</span><div><strong>{game.name}</strong><small>{game.subtitle}</small></div><b>Planned</b></article>)}</div></section>
          </div>
        </section>}

        {view === "players" && <section className="halieus-view view-players panel-enter">
          {selectedPlayer ? <div className="halieus-player-profile-page-shell">
            <button type="button" className="halieus-profile-page-back" onClick={() => { setSelectedPlayerId(null); setInviteNotice(""); }}><HgrIcon name="chevron-left" size={17} /> Back to Friends</button>
            <article className="halieus-player-profile-page panel-enter">
              <header className="halieus-player-profile-hero">
                <span className="halieus-profile-avatar halieus-avatar-media" style={selectedPlayer.profilePicture ? undefined : { background: selectedPlayer.playerColor }}>{selectedPlayer.profilePicture ? <img src={selectedPlayer.profilePicture} alt="" /> : selectedPlayer.avatar}</span>
                <div className="halieus-profile-hero-copy"><p>{selectedPlayerRoom ? "IN A GAME" : selectedPlayer.online ? "ONLINE NOW" : "PLAYER PROFILE"}</p><h1>{selectedPlayer.displayName}</h1><small>@{selectedPlayer.username}</small></div>
                <span className={`halieus-profile-presence ${selectedPlayer.online ? "is-online" : "is-offline"}`}><i />{selectedPlayer.online ? "Online" : "Offline"}</span>
              </header>

              {selectedPlayerRoom && <section className="halieus-profile-live-room"><div><small>PLAYING NOW</small><strong>{GAME_BY_ID[selectedPlayerRoom.game].name}</strong><span>Room {selectedPlayerRoom.code} · {selectedPlayerRoom.playerCount}/{selectedPlayerRoom.maximumPlayers} players</span></div><div>{selectedPlayerRoom.joinable && <button type="button" className="button-primary" onClick={() => openLiveRoom(selectedPlayerRoom, "join")}>Join</button>}{selectedPlayerRoom.spectatable && <button type="button" className="button-outline" onClick={() => openLiveRoom(selectedPlayerRoom, "watch")}>Spectate</button>}</div></section>}

              {selectedPlayer.id !== account?.id && <section className="halieus-profile-invite-row halieus-profile-request-row"><div><small>REQUEST A GAME</small><strong>{selectedPlayer.online ? "Invite them now" : "They can accept when they return"}</strong><select value={requestGameId} onChange={(event) => setRequestGameId(event.target.value as GameId)}>{GAMES.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}</select></div><button type="button" className="button-primary" disabled={requestingPlayerId === selectedPlayer.id} onClick={() => void requestGame(selectedPlayer)}>{requestingPlayerId === selectedPlayer.id ? "Sending…" : "Request game"}</button></section>}
              {ownLiveRoom && selectedPlayer.id !== account?.id && <section className="halieus-profile-invite-row"><div><small>YOUR ACTIVE ROOM</small><strong>Invite to {ownLiveRoom.gameTitle}</strong><span>Room {ownLiveRoom.code}</span></div><button type="button" className="button-primary" disabled={invitingPlayerId === selectedPlayer.id} onClick={() => void invitePlayerToOwnRoom(selectedPlayer)}>{invitingPlayerId === selectedPlayer.id ? "Sending…" : "Invite to game"}</button></section>}
              {inviteNotice && <p className="halieus-profile-invite-notice" role="status">{inviteNotice}</p>}

              {playerStatsLoading ? <div className="halieus-profile-loading">Loading game record…</div> : <>
                <AchievementBar progression={selectedPlayerStats.progression} compact /><div className="halieus-profile-summary"><article><span>Gamer Score</span><strong>{selectedPlayerStats.progression?.gamerScore ?? 0}</strong></article><article><span>Achievements</span><strong>{selectedPlayerStats.progression?.awards.length ?? 0}</strong></article><article><span>Verified games</span><strong>{selectedPlayerStats.played}</strong></article><article><span>Favourite</span><strong>{selectedPlayerFavourite?.gameTitle ?? "—"}</strong></article><article><span>Win streak</span><strong>{selectedPlayerStreak}</strong></article></div>
                {selectedPlayerStats.breakdown && <section className="halieus-profile-stat-breakdown"><header><strong>Competitive split</strong><small>AI-involved games are shown separately from human competition.</small></header><div><article><span>Human only</span><strong>{selectedPlayerStats.breakdown.humanOnly.winRate}%</strong><small>{selectedPlayerStats.breakdown.humanOnly.played} played</small></article><article><span>Ranked</span><strong>{selectedPlayerStats.breakdown.ranked.winRate}%</strong><small>{selectedPlayerStats.breakdown.ranked.played} played</small></article><article><span>Casual</span><strong>{selectedPlayerStats.breakdown.casual.winRate}%</strong><small>{selectedPlayerStats.breakdown.casual.played} played</small></article><article><span>AI involved</span><strong>{selectedPlayerStats.breakdown.aiInvolved.winRate}%</strong><small>{selectedPlayerStats.breakdown.aiInvolved.played} played</small></article></div></section>}
                <div className="halieus-profile-detail-grid">
                  <section className="halieus-profile-games"><h3>Game record</h3>{selectedPlayerStats.byGame.map((row) => { const game = GAME_BY_ID[row.game as GameId]; return <article key={row.game}><img src={game?.icon} alt="" /><div><strong>{row.gameTitle}</strong><small>{row.played} played · {row.wins} won · {row.winRate}% overall</small></div></article>; })}</section>
                  <section className="halieus-profile-recent"><h3>Recent games</h3>{selectedPlayerStats.couchCoop && selectedPlayerStats.couchCoop.played > 0 && <p>Couch Co-op · {selectedPlayerStats.couchCoop.played} played · {selectedPlayerStats.couchCoop.wins} wins (separate from online stats)</p>}{selectedPlayerStats.recent.length ? selectedPlayerStats.recent.slice(0, 8).map((item, index) => <article key={`${item.roomCode}-${item.at}-${index}`}><span><strong>{item.gameTitle}</strong><small>{new Date(item.at).toLocaleDateString()} · {item.playStyle === "couch-coop" ? "Couch Co-op" : item.matchMode ? item.matchMode[0].toUpperCase() + item.matchMode.slice(1) : "Casual"} · {item.opponentType === "human-only" ? "Human" : item.opponentType === "ai-involved" ? "AI involved" : item.opponentType === "solo" ? "Solo" : "Unclassified"}</small></span><b className={item.won ? "is-win" : ""}>{item.result}</b></article>) : <div className="halieus-profile-empty">No completed games matched this account yet.</div>}</section>
                </div>
              </>}
            </article>
          </div> : <>
            <header className="halieus-page-heading"><div><p>HALIEUS SOCIAL</p><h1>Friends</h1><span>Friendships and guild membership are separate. Browse each list below, or add someone by their @handle.</span></div>{!guildOff && <button type="button" className="button-outline halieus-open-guilds" onClick={() => { setView("guilds"); setSelectedPlayerId(null); }}>Guilds →</button>}</header>
            <section className="halieus-friends-access">
              <form className="halieus-add-friend" onSubmit={(event) => void addFriendByHandle(event)}>
                <label htmlFor="halieus-friend-handle">Add someone by their exact @handle</label>
                <div><input id="halieus-friend-handle" autoComplete="off" spellCheck={false} maxLength={33}
                  value={friendHandle} onChange={(event) => setFriendHandle(event.target.value)}
                  placeholder="@their-handle" aria-label="Friend's exact @handle" />
                <button type="submit" className="button-primary" disabled={friendBusy || !/^@[a-z0-9._-]{3,32}$/i.test(friendHandle.trim())}>
                  {friendBusy ? "Working…" : "Send request"}
                </button></div>
                <small>A friendship requires acceptance. Sharing a guild does not automatically make you friends.</small>
              </form>
              {friendNotice && <p className="halieus-friend-notice" role="status">{friendNotice}</p>}
              {friendRequests.some((request) => request.recipientAccountId === account?.id && request.status === "pending") &&
                <section className="halieus-friend-requests" aria-label="Incoming friend requests">
                  <h3>Requests for you</h3>
                  {friendRequests.filter((request) => request.recipientAccountId === account?.id && request.status === "pending").map((request) =>
                    <article key={request.id}><span><strong>{request.senderDisplayName}</strong><small>@{request.senderUsername}</small></span>
                      <div><button type="button" onClick={() => void respondToFriend(request.id, "accept")} disabled={friendBusy}>Accept</button>
                        <button type="button" onClick={() => void respondToFriend(request.id, "decline")} disabled={friendBusy}>Decline</button></div>
                    </article>)}
                </section>}
              {friendRequests.some((request) => request.senderAccountId === account?.id && request.status === "pending") &&
                <p className="halieus-friend-pending">Pending requests: {friendRequests.filter((request) => request.senderAccountId === account?.id && request.status === "pending").map((request) => "@" + request.recipientUsername).join(", ")}</p>}
            </section>
            <div className="halieus-social-roster-switch">
              <div className="halieus-social-roster-tabs" role="group" aria-label="Choose social list">
                <button type="button" className={socialListSection === "friends" ? "is-active" : ""}
                  aria-pressed={socialListSection === "friends"}
                  onClick={() => { setSocialListSection("friends"); setPlayerSearch(""); setPlayerFilter("all"); }}>
                  Friends <span>{socialRoster.friends.length}</span>
                </button>
                <button type="button" className={socialListSection === "guild-contacts" ? "is-active" : ""}
                  aria-pressed={socialListSection === "guild-contacts"}
                  onClick={() => { setSocialListSection("guild-contacts"); setPlayerSearch(""); setPlayerFilter("all"); }}>
                  Guild contacts <span>{socialRoster.guildContacts.length}</span>
                </button>
              </div>
              <p>{socialListSection === "friends"
                ? "People who have accepted your friendship. Guild membership alone never adds them here."
                : "Other members of your guilds who aren't already friends. Open Guilds to manage your guilds."}</p>
            </div>
            <div className="halieus-player-tools">
              <label><span>{socialListSection === "friends" ? "Search friends" : "Search guild contacts"}</span><input value={playerSearch} onChange={(event) => setPlayerSearch(event.target.value)} placeholder="Name or username" /></label>
              <div className="halieus-player-filters" role="group" aria-label="Player status filter">
                {(["all", "online", "in-game", "offline"] as const).map((filter) => <button type="button" key={filter} className={playerFilter === filter ? "is-active" : ""} onClick={() => { setPlayerFilter(filter); if (filter === "all" || filter === "online") setPlayerSearch(""); }}>{filter === "in-game" ? "In Game" : filter[0].toUpperCase() + filter.slice(1)}</button>)}
              </div>
            </div>
            <div className="halieus-player-result-summary" role="status" aria-live="polite">
              <span>{filteredDirectory.length} of {selectedSocialRoster.length} {socialListSection === "friends" ? "friends" : "guild contacts"} shown · {selectedSocialRoster.filter((person) => person.online).length} online</span>
              {playerSearch.trim() && <button type="button" onClick={() => setPlayerSearch("")}>Clear search “{playerSearch.trim()}”</button>}
            </div>
            {friendListError && <p className="halieus-social-refresh-error" role="status">{friendListError}</p>}
            <div className="halieus-player-directory is-social-list" aria-label={socialListSection === "friends" ? "Accepted friends" : "Guild contacts who are not friends"}>
              {filteredDirectory.map((person) => {
                const liveRoom = verifiedSocialRoomByAccountId.get(person.id) ?? null;
                const liveGame = liveRoom ? GAME_BY_ID[liveRoom.game] : null;
                return <PlayerIdentityCard
                  key={person.id}
                  player={person}
                  compact
                  className={`${person.online || onlineSocialIds.has(person.id) ? "is-online" : "is-offline"} ${liveRoom ? "is-in-game" : ""}`}
                  status={person.online || onlineSocialIds.has(person.id) ? "Online" : undefined}
                  detail={liveRoom && liveGame ? `Playing ${liveGame.name} · ${liveRoom.code}` : person.online ? undefined : "Offline"}
                  actions={playerCardActions(person)}
                  onClick={() => setSelectedPlayerId(person.id)}
                />;
              })}
              {filteredDirectory.length === 0 && <div className="halieus-player-empty">{!friendListReady ? (friendListError || "Loading your friends and guild contacts…") : selectedSocialRoster.length === 0 ? (socialListSection === "friends" ? "Your friends list is empty. Add someone by @handle and wait for them to accept." : "No guild-only contacts yet. Open Guilds to join or create a guild.") : "Nobody in this list matches your search or status filter."}</div>}
            </div>
          </>}
        </section>}

        {view === "rankings" && <section className="halieus-view view-rankings panel-enter">
          <header className="halieus-page-heading"><div><p>GLOBAL RANKINGS</p><h1>Ranked ladders</h1><span>Competitive rating stays game-specific. Elo measures skill inside each ranked game; Gamer Score and Achievements stay separate.</span></div></header>
          <section className="halieus-rankings-overview">
            <article><small>RATING MODEL</small><strong>Per-game Elo</strong><span>No single combined Elo across unrelated games.</span></article>
            <article><small>ACCOUNT PROGRESSION</small><strong>Gamer Score</strong><span>Accomplishments and achievements live on your profile, not in ranked Elo.</span></article>
            <article><small>RANKED PLAY</small><strong>Human competition</strong><span>AI-involved matches never inflate competitive ladders.</span></article>
          </section>
          <section className="halieus-gamer-score-leaderboard" aria-label="Gamer Score leaderboard">
            <header><div><small>ACCOUNT PROGRESSION</small><h2>Gamer Score leaderboard</h2><span>Achievement points across Halieus. This board is separate from every game-specific Elo ladder.</span></div><b>{gamerScoreLeaderboard.length} player{gamerScoreLeaderboard.length === 1 ? "" : "s"}</b></header>
            {gamerScoreLoading ? <div className="halieus-gamer-score-empty">Loading Gamer Score…</div> : gamerScoreLeaderboard.length ? <div className="halieus-gamer-score-list">
              {gamerScoreLeaderboard.map((entry) => <button type="button" key={entry.accountId} className={entry.accountId === account?.id ? "is-self" : ""} onClick={() => { setSelectedPlayerId(entry.accountId); setView("players"); }}>
                <strong className="halieus-gamer-score-rank">#{entry.rank}</strong>
                <span className="halieus-gamer-score-avatar halieus-avatar-media" style={entry.profilePicture ? undefined : { background: entry.playerColor }}>{entry.profilePicture ? <img src={entry.profilePicture} alt="" /> : entry.avatar}</span>
                <span className="halieus-gamer-score-player"><strong>{entry.displayName}</strong><small>@{entry.username}{entry.accountId === account?.id ? " · You" : ""}</small></span>
                <span className="halieus-gamer-score-detail"><small>Achievements</small><strong>{entry.achievements}</strong></span>
                <span className="halieus-gamer-score-detail"><small>Verified games</small><strong>{entry.verifiedGames}</strong></span>
                <span className="halieus-gamer-score-points"><strong>{entry.gamerScore}</strong><small>GS</small></span>
              </button>)}
            </div> : <div className="halieus-gamer-score-empty">No Gamer Score has been earned yet. Completed non-Beta achievements will appear here.</div>}
          </section>
          <header className="halieus-elo-section-heading">
            <div><small>COMPETITIVE RANKING</small><h2>Per-game Elo ladders</h2><span>Open the standings for a specific game. Ratings never combine unrelated games or Gamer Score.</span></div>
          </header>
          <div className="halieus-rankings-grid">
            {RANKED_HUB_GAMES.map((gameId) => {
              const game = GAME_BY_ID[gameId];
              const stat = personalStats.byGame.find((row) => row.game === gameId);
              return <button type="button" key={gameId} className={`halieus-ranking-card tone-${game.tone}`} style={{ ["--game-card-accent" as string]: game.accent }} onClick={() => openRankedLeaderboard(gameId)}>
                <span className="halieus-ranking-game-icon"><img src={game.icon} alt="" /></span>
                <span><small>RANKED LADDER</small><strong>{game.name}</strong><em>{stat?.played ? `${stat.played} total games on your account` : "Open standings"}</em></span>
                <b>View leaderboard →</b>
              </button>;
            })}
          </div>
          <RankedMatchHistory accountId={account?.id ?? null} games={RANKED_HUB_GAMES.map(id => ({ id, name: GAME_BY_ID[id].name }))} />
        </section>}

        {view === "tournaments" && account && <section className="halieus-view view-tournaments panel-enter">
          <TournamentHub key={account.id} account={account} soloAvailable={soloAvailable}
            liveRooms={liveRooms} onOpenGuilds={() => setView("guilds")}
            onCreateRoom={() => { onMatchModeChange("casual"); prepareCreate("mega-board"); }}
            onOpenLiveRoom={openLiveRoom} />
        </section>}

        {view === "guilds" && account && (
          <section className="halieus-view view-guilds panel-enter">
            <GuildsPanel
            preferredGuildId={preferredGuildId}
              account={account}
              liveRooms={liveRooms}
              onBackToPlayers={() => { setSelectedPlayerId(null); setSocialListSection("friends"); setView("players"); }}
              onCreateRoom={openGuildCreate}
              onOpenLiveRoom={openLiveRoom}
            />
          </section>
        )}
      </section>

      <nav className="halieus-mobile-nav" aria-label="Mobile navigation">
        <button type="button" className={view === "home" ? "is-active" : ""} onClick={() => { setView("home"); setMobileMenuOpen(false); }}><HgrIcon name="home" size={20} /><span>Home</span></button>
        <button type="button" className={view === "games" ? "is-active" : ""} onClick={() => { setView("games"); setMobileMenuOpen(false); }}><HgrIcon name="games" size={20} /><span>Games</span></button>
        <button type="button" className="halieus-mobile-join-game" onClick={() => { openJoin("join"); setMobileMenuOpen(false); }} aria-label="Join Game"><span className="halieus-mobile-join-game-icon"><HgrIcon name="plus" size={24} /></span><span>Join</span></button>
        <button type="button" className={view === "players" ? "is-active" : ""} onClick={() => { setView("players"); setMobileMenuOpen(false); }}><HgrIcon name="players" size={20} /><span>Friends</span></button>
        <button type="button" className={view === "guilds" ? "is-active" : ""} disabled={!account || limits.includes("guilds")} onClick={() => { if (account) setView("guilds"); setMobileMenuOpen(false); }}><HgrIcon name="guilds" size={20} /><span>Guilds</span></button>
      </nav>

      {guildMessageNotice && account && !gameNotice && !inboxOpen && !createOpen && !joinOpen && overlayHost && createPortal(
        <GuildMessageDropdown
          message={guildMessageNotice}
          onOpen={() => openGuildMessage(guildMessageNotice)}
          onLater={() => setGuildMessageNotice(null)}
          onOpenInbox={() => { setGuildMessageNotice(null); setInboxOpen(true); }}
        />,
        overlayHost,
      )}
      {socialRoomNotice && account && !gameNotice && !guildMessageNotice &&
        !inboxOpen && !createOpen && !joinOpen && overlayHost &&
        liveRooms.filter(room => room.game === socialRoomNotice.gameId && room.code === socialRoomNotice.roomCode &&
          (room.joinable || room.spectatable)).map(room => createPortal(
          <SocialRoomDropdown key={socialRoomNotice.id} notice={socialRoomNotice} room={room}
            onJoin={() => { socialActivity.markOne(socialRoomNotice.id); setSocialRoomNotice(null); openLiveRoom(room, "join"); }}
            onWatch={() => { socialActivity.markOne(socialRoomNotice.id); setSocialRoomNotice(null); openLiveRoom(room, "watch"); }}
            onLater={() => setSocialRoomNotice(null)}
            onOpenInbox={() => { setSocialRoomNotice(null); setInboxOpen(true); }}
          />, overlayHost))}
      {gameNotice && account && !inboxOpen && !createOpen && !joinOpen && overlayHost && createPortal(
        <GameInviteDropdown
          notification={gameNotice}
          busy={gameNoticeBusy}
          error={gameNoticeError}
          onAccept={() => void actOnGameNotice("accept")}
          onDecline={() => void actOnGameNotice("decline")}
          onLater={() => setGameNotice(null)}
          onOpenInbox={() => { setGameNotice(null); setInboxOpen(true); }}
        />,
        overlayHost,
      )}
      {inboxOverlay}
      {createOverlay}
      {ticTacToeOverlay}
      {joinOverlay}
      {genericRankedLeaderboardOverlay}
    </main>
  );
}
