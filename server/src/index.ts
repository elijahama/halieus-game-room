import { isPrivateMaintenanceAuthorized } from './platform/privateMaintenance.js';
import { deploymentBlocker, unverifiedRooms } from "../../shared/platform/deployment-rooms.mjs";
import { archiveCompletedMegaGame } from "./games/mega-board/utils/mega-history.js";
import { registerGameHistoryRoutes } from "./platform/game-history.js";
import { registerRankedMatchHistoryRoutes } from "./platform/ranked-match-history.js";
import { createCouchSocketRegistration } from "./platform/couchPairingSockets.js";
import { registerActiveMatchRoutes } from "./platform/active-match.js";
import {registerProgressionIdentity, roomHasReservedAccount, verifiedRoomAccountIds } from "./platform/progression.js";
import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import {
  Server,
  type Socket,
} from "socket.io";

import { startAiCoordinator } from "./games/mega-board/ai/ai-engine.js";
import { registerAiLobbyHandlers } from "./games/mega-board/handlers/aiLobbyHandlers.js";
import { registerAssetHandlers } from "./games/mega-board/handlers/assetHandlers.js";
import { registerAutopilotHandlers } from "./games/mega-board/handlers/autopilotHandlers.js";
import { registerAuctionHandlers } from "./games/mega-board/handlers/auctionHandlers.js";
import { registerBankruptcyHandlers } from "./games/mega-board/handlers/bankruptcyHandlers.js";
import { registerBuildingHandlers } from "./games/mega-board/handlers/buildingHandlers.js";
import { registerCardHandlers } from "./games/mega-board/handlers/cardHandlers.js";
import { registerDisconnectHandler } from "./games/mega-board/handlers/disconnectHandler.js";
import { registerDepotHandlers } from "./games/mega-board/handlers/depotHandlers.js";
import { registerGameplayHandlers } from "./games/mega-board/handlers/gameplayHandlers.js";
import { registerJailHandlers } from "./games/mega-board/handlers/jailHandlers.js";
import { hasTicTacToeCouchReservation, registerTicTacToeCouchSockets, getTicTacToeCouchBulkRoomState, getTicTacToeCouchRoomCount, closeTicTacToeCouchRoom, loadTicTacToeCouchRooms } from "./games/tic-tac-toe/couchSockets.js";
import { registerLobbyHandlers } from "./games/mega-board/handlers/lobbyHandlers.js";
import { registerMegaSavedGameHandlers } from "./games/mega-board/handlers/savedGameHandlers.js";
import { registerMegaSpaceHandlers } from "./games/mega-board/handlers/megaSpaceHandlers.js";
import { registerOrderHandlers } from "./games/mega-board/handlers/orderHandlers.js";
import { registerPurchaseHandlers } from "./games/mega-board/handlers/purchaseHandlers.js";
import { closePokerRoom, hasPokerRecoverySeat, hasPokerReservedAccount, getPokerBulkRoomState, getPokerChatIdentity, getPokerLiveRoomSummaries, getPokerRoomCount, registerPokerHandlers } from "./games/poker/handlers.js";
import { closeLudoRoom, hasLudoRecoverySeat, hasLudoReservedAccount, getLudoBulkRoomState, getLudoChatIdentity, getLudoLiveRoomSummaries, getLudoRoomCount, registerLudoHandlers } from "./games/ludo/handlers.js";
import { closeConnectFourRoom, hasConnectFourRecoverySeat, hasConnectFourReservedAccount, getConnectFourCouchReservation, getConnectFourCouchAccounts, getConnectFourBulkRoomState, getConnectFourChatIdentity, getConnectFourLiveRoomSummaries, getConnectFourRoomCount, registerConnectFourHandlers, loadConnectFourCouchRooms } from "./games/connect-four/handlers.js";
import { closeHiddenDictatorRoom, hasHiddenDictatorRecoverySeat, hasHiddenDictatorReservedAccount, getHiddenDictatorBulkRoomState, getHiddenDictatorChatIdentity, getHiddenDictatorLiveRoomSummaries, getHiddenDictatorRoomCount, registerHiddenDictatorHandlers } from "./games/hidden-dictator/handlers.js";
import { closeWordArenaRoom, hasWordArenaRecoverySeat, hasWordArenaReservedAccount, getWordArenaBulkRoomState, getWordArenaChatIdentity, getWordArenaLiveRoomSummaries, getWordArenaRoomCount, registerWordArenaHandlers } from "./games/word-arena/handlers.js";
import { closeClassicRoom, hasClassicRecoverySeat, hasClassicReservedAccount, getClassicBulkRoomState, getClassicChatIdentity, getClassicLiveRoomSummaries, getClassicRoomCount, registerClassicTableHandlers } from "./games/classic-table/handlers.js";
import { closeAyoRoom, hasAyoRecoverySeat, hasAyoReservedAccount, getAyoBulkRoomState, getAyoChatIdentity, getAyoLiveRoomSummaries, getAyoRoomCount, registerAyoHandlers } from "./games/ayo/handlers.js";
import { hasSparRecoverySeat, hasSparReservedAccount, getSparBulkRoomState, closeSparRoom, getSparChatIdentity, getSparLiveRoomSummaries, getSparRoomCount, registerSparHandlers } from "./games/spar/handlers.js";
import { closeWordBoardRoom, hasWordBoardRecoverySeat, hasWordBoardReservedAccount, getWordBoardBulkRoomState, getWordBoardChatIdentity, getWordBoardLiveRoomSummaries, getWordBoardRoomCount, registerWordBoardHandlers } from "./games/word-board/handlers.js";
import { closeBlackjackRoom, hasBlackjackRecoverySeat, hasBlackjackReservedAccount, getBlackjackBulkRoomState, getBlackjackChatIdentity, getBlackjackLiveRoomSummaries, getBlackjackRoomCount, registerBlackjackHandlers } from "./games/blackjack/rebuild.js";
import { closeWhotRoom, hasWhotRecoverySeat, hasWhotReservedAccount, getWhotBulkRoomState, getWhotChatIdentity, getWhotLiveRoomSummaries, getWhotRoomCount, registerWhotHandlers } from "./games/whot/rebuild.js";
import { finalizeSession, getSessionArchiveStatus, recoverPendingSessions } from "./platform/sessionArchive.js";
import { APP_VERSION } from "../../shared/version.js";
import { normaliseHgrPublicOrigin } from "./platform/publicOrigin.js";
import { RELEASE_FINGERPRINT } from "../../shared/release.js";
import type { HalieusMaintenanceNotice } from "../../shared/platform/maintenance.js";
import { registerRoomChatHandlers } from "./platform/roomChat.js";
import { registerPlayerAccess, configureAccountAdminRuntimeControls, getAccountSummaryById, resolveUniqueAccountIdByDisplayName, getAuthenticatedAccount, hasAdminSession, loadAccountStore, registerAccountRoutes } from "./platform/accounts.js";
import { loadGuildStore, registerGuildRoutes } from "./platform/guilds.js";
import { configureSoloRoomResetCloser, loadSoloTournamentRegistration, reconcileSoloTournamentResets, registerSoloTournamentRegistrationRoutes } from "./platform/soloTournamentRegistration.js";
import { loadFeedbackStore, registerFeedbackRoutes } from "./platform/feedback.js";
import { initializePushNotifications, registerPushRoutes } from "./platform/pushNotifications.js";
import { startControlReleaseAlerts } from "./platform/control-release-alerts.js";
import { createReleaseWakeHandler } from "./platform/control-release-wake.js";
import { getPublicAccessState, loadPublicAccessState, onPublicAccessChanged, renderPublicClosedPage, configureMaintenanceRoomCount, enableMaintenanceScheduler, reconcileDuePublicMaintenance } from "./platform/publicAccess.js";
import { registerRankedHandlers } from "./games/mega-board/handlers/rankedHandlers.js";
import { registerSpeedDieHandlers } from "./games/mega-board/handlers/speedDieHandlers.js";
import { registerSessionHandlers } from "./games/mega-board/handlers/sessionHandlers.js";
import { registerTradeHandlers } from "./games/mega-board/handlers/tradeHandlers.js";
import { registerTurnHandlers } from "./games/mega-board/handlers/turnHandlers.js";
import type { GameRoom } from "./games/mega-board/types/game.js";
import { rooms } from "./games/mega-board/state/rooms.js";
import { endRoom } from "./games/mega-board/utils/room-lifecycle.js";
import { listSpectators, removeSpectator } from "./games/mega-board/state/spectators.js";
import { getSoloTournamentBoundRoom } from "./platform/soloTournamentRegistration.js";
import { getGuildFixtureBoundRoom } from "./platform/guildFixtures.js";
import { syncAuctionTimer } from "./games/mega-board/utils/auction-timer.js";
import { cancelHostGrace, restoreHostGraceTimers } from "./games/mega-board/utils/host-grace.js";
import {
  flushRoomSave,
  getSavePath,
  loadRoomsFromDisk,
  flushRoomSaveStrict,
} from "./games/mega-board/utils/persistence.js";
import {
  finalizeRankedMatch,
  flushRankingsSave,
  getRankingsPath,
  loadRankingsFromDisk,
  bindFoundingPodiumAccounts,
} from "./games/mega-board/utils/rankings.js";

const parsedPort = Number.parseInt(
  process.env.PORT ?? "3000",
  10,
);
const PORT = Number.isFinite(parsedPort)
  ? parsedPort
  : 3000;

const PUBLIC_APP_URL = normaliseHgrPublicOrigin(process.env.PUBLIC_APP_URL);

const clientOrigins = (
  process.env.CLIENT_ORIGINS ??
  "https://halieus.remotewire.net,http://localhost:5173,http://localhost:3000,http://127.0.0.1:3000"
)
  .split(",")
  .map((origin) => {
    const value = origin.trim();
    return normaliseHgrPublicOrigin(value) ?? value;
  })
  .filter(Boolean);

const allowEveryOrigin =
  clientOrigins.includes("*");
const corsOrigin = allowEveryOrigin
  ? true
  : clientOrigins;

const app = express();
app.set("trust proxy", 1);

app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  }),
);

// Profile pictures are sent as Base64 data URLs. A raw image under the
// 1 MB profile limit expands to roughly 1.33 MB in JSON, so Express's default
// 100 KB parser ceiling incorrectly rejects otherwise-valid profile updates.
let releaseAlertWake: (()=>boolean) | undefined;
app.post("/internal/hgr/release-ready", express.json({ limit: "2kb" }), createReleaseWakeHandler(()=>releaseAlertWake?.()??false));
app.use(express.json({ limit: "2mb" }));

// Keep the private game portal reachable by direct link while instructing
// compliant search engines not to index, cache or surface it in snippets.
app.use(
  (
    _request: Request,
    response: Response,
    next: () => void,
  ) => {
    response.setHeader(
      "X-Robots-Tag",
      "noindex, nofollow, noarchive, nosnippet, noimageindex",
    );
    response.setHeader(
      "Referrer-Policy",
      "no-referrer",
    );
    next();
  },
);

// Account responses contain private profile/session information and must never
// be stored by a browser or shared cache. Apply headers before route handlers.
app.use(["/auth", "/accounts", "/admin", "/guilds", "/feedback"], (_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});
// Solo entrant identities never belong in shared/browser caches.
// 4.8 exposes the completed formats by default; the legacy flag remains an explicit opt-out.
const soloTournamentEnabled = process.env.HGR_SOLO_TOURNAMENT_ALPHA === undefined ||
  process.env.HGR_SOLO_TOURNAMENT_ALPHA === "1";
app.use("/tournaments/solo", (_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});
registerAccountRoutes(app);
registerGameHistoryRoutes(app, getAuthenticatedAccount);
registerRankedMatchHistoryRoutes(app, getAuthenticatedAccount);
registerActiveMatchRoutes(app, getAuthenticatedAccount);
registerGuildRoutes(app, getAuthenticatedAccount, getAccountSummaryById);
app.get("/tournaments/capabilities", (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (!getAuthenticatedAccount(request)) { response.status(401).json({ok:false}); return; }
  response.json({ok:true, solo:soloTournamentEnabled});
});
// Registration, room recovery and durable loading use the same release switch.
if (soloTournamentEnabled) {
  registerSoloTournamentRegistrationRoutes(app, getAuthenticatedAccount, getAccountSummaryById);
}
registerPushRoutes(app, getAuthenticatedAccount);
registerFeedbackRoutes(app, getAuthenticatedAccount, hasAdminSession);

// Live discovery omits disconnected players. Use the same unfinished room
// inventory as the administrative preflight so a reconnect stays possible.
// Mega Board also retains results until the host leaves.
function deploymentRoomCounts() {
  return {
    roomCountSchema: 1,
    activeRooms: rooms.size,
    activePokerRooms: getPokerBulkRoomState().count,
    activeBlackjackRooms: getBlackjackBulkRoomState().count,
    activeWhotRooms: getWhotBulkRoomState().count,
    activeClassicRooms: getClassicBulkRoomState().count,
    activeLudoRooms: getLudoBulkRoomState().count,
    activeConnectFourRooms: getConnectFourBulkRoomState().count,
    activeHiddenDictatorRooms: getHiddenDictatorBulkRoomState().count,
    activeWordArenaRooms: getWordArenaBulkRoomState().count,
    activeAyoRooms: getAyoBulkRoomState().count,
    activeSparRooms: getSparBulkRoomState().count,
    activeWordBoardRooms: getWordBoardBulkRoomState().count,
    activeTicTacToeCouchRooms: getTicTacToeCouchRoomCount(),
  };
}

app.get(
  "/health",
  (
    _request: Request,
    response: Response,
  ) => {
  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");
  response.json({
    name: "Halieus Game Room Server",
    version: APP_VERSION,
    releaseFingerprint: RELEASE_FINGERPRINT,
    status: "online",
    ...deploymentRoomCounts(),
    retiredModules: [],
    connectedClients: io.engine.clientsCount,
    uptimeSeconds: Math.floor(
      process.uptime(),
    ),
    publicAppUrl: PUBLIC_APP_URL,
  });
  },
);

app.get(
  "/session-archive/status",
  async (request: Request, response: Response) => {
    if (!hasAdminSession(request)) {
      response.status(403).json({ ok: false, reason: "Administrator access is required." });
      return;
    }
    try {
      response.json({ ok: true, ...(await getSessionArchiveStatus()) });
    } catch (error) {
      console.error("Unable to read session archive status:", error);
      response.status(500).json({ ok: false, reason: "Session archive status is unavailable." });
    }
  },
);

function isPrivateIpv4(
  address: string,
): boolean {
  const octets = address
    .split(".")
    .map((value) =>
      Number.parseInt(value, 10),
    );

  if (
    octets.length !== 4 ||
    octets.some(
      (value) =>
        !Number.isInteger(value) ||
        value < 0 ||
        value > 255,
    )
  ) {
    return false;
  }

  return (
    octets[0] === 10 ||
    (
      octets[0] === 172 &&
      octets[1] >= 16 &&
      octets[1] <= 31
    ) ||
    (
      octets[0] === 192 &&
      octets[1] === 168
    )
  );
}

function interfacePriority(
  interfaceName: string,
): number {
  const normalised =
    interfaceName.toLowerCase();

  if (
    normalised.includes("wi-fi") ||
    normalised.includes("wifi") ||
    normalised.includes("wlan") ||
    normalised.includes("wireless")
  ) {
    return 0;
  }

  if (
    normalised.includes("ethernet") &&
    !normalised.includes("vmware") &&
    !normalised.includes("virtual")
  ) {
    return 1;
  }

  return 2;
}

function isVirtualInterface(
  interfaceName: string,
): boolean {
  return /vmware|virtual|vbox|hyper-v|tailscale|bluetooth|loopback/i.test(
    interfaceName,
  );
}

app.get(
  "/invite-origins",
  (
    request: Request,
    response: Response,
  ) => {
  const forwardedProtocol =
    request
      .header("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim();

  const protocol =
    forwardedProtocol ||
    request.protocol ||
    "http";

  const currentHost =
    request.get("host") ??
    `localhost:${PORT}`;

  const currentOrigin =
    `${protocol}://${currentHost}`;

  const candidates = Object.entries(
    networkInterfaces(),
  )
    .flatMap(
      ([interfaceName, addresses]) =>
        (addresses ?? [])
          .filter(
            (address) =>
              address.family === "IPv4" &&
              !address.internal &&
              isPrivateIpv4(
                address.address,
              ) &&
              !isVirtualInterface(
                interfaceName,
              ),
          )
          .map((address) => ({
            interfaceName,
            address: address.address,
            priority:
              interfacePriority(
                interfaceName,
              ),
          })),
    )
    .sort(
      (left, right) =>
        left.priority -
          right.priority ||
        left.interfaceName.localeCompare(
          right.interfaceName,
        ),
    );

  const localOrigins =
    candidates.map((candidate) => ({
      label:
        `${candidate.interfaceName} ` +
        `(${candidate.address})`,
      origin:
        `${protocol}://${candidate.address}:${PORT}`,
    }));

  const origins = [
    ...(PUBLIC_APP_URL
      ? [
          {
            label:
              "Public game address",
            origin: PUBLIC_APP_URL,
          },
        ]
      : []),
    {
      label: "This browser",
      origin: currentOrigin,
    },
    ...localOrigins,
  ].filter(
    (candidate, index, all) =>
      all.findIndex(
        (item) =>
          item.origin === candidate.origin,
      ) === index,
  );

  response.json({
    currentOrigin,
    preferredOrigin:
      PUBLIC_APP_URL ??
      localOrigins[0]?.origin ??
      currentOrigin,
    publicOrigin: PUBLIC_APP_URL,
    origins,
  });
  },
);

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
  pingInterval: 25000,
  pingTimeout: 20000,
});
if (soloTournamentEnabled) {
  // Do not expose a recovery endpoint without the real Socket.IO room closer.
  configureSoloRoomResetCloser(async (code, boardMatchId, roomCreatedAt) => {
    const room = rooms.get(code);
    if (room) {
      if (room.createdAt !== roomCreatedAt) return false;
      cancelHostGrace(code);
      if (!endRoom(io, code, "Both registered Solo players approved replacing this never-started lobby.",
          { soloResetMatchId: boardMatchId })) return false;
    }
    await flushRoomSaveStrict();
    return true;
  });
}

let activeMaintenanceNotice: HalieusMaintenanceNotice | null = null;

// A closed public Game Room is distinct from the short deploy/restart notice.
// An authenticated owner Control socket alone can remain connected, and only
// the owner can reopen the visitor gate. No game or HTTP process is terminated.
function isOwnerControlSocket(socket: Socket): boolean {
  if (socket.handshake.auth?.hgrControl !== true) return false;
  const account = getAuthenticatedAccount(socket.request as Request);
  return account?.role === "owner";
}
io.use((socket, next) => {
  if (!getPublicAccessState().closed || isOwnerControlSocket(socket)) return next();
  next(new Error("The Game Room is temporarily closed. Please return after maintenance."));
});
onPublicAccessChanged((state) => {
  if (!state.closed) return;
  for (const connected of io.sockets.sockets.values()) {
    if (isOwnerControlSocket(connected)) continue;
    connected.emit("platform:public-closed", { message: state.reason });
    connected.disconnect(true);
  }
});

app.post("/internal/maintenance", (request: Request, response: Response) => {
  response.setHeader("Cache-Control", "no-store");
  if (!isPrivateMaintenanceAuthorized(request)) {
    response.status(403).json({ ok: false, reason: "Private maintenance authorization required." });
    return;
  }

  const body = request.body && typeof request.body === "object"
    ? request.body as Record<string, unknown>
    : {};

  if (body.state === "clear") {
    activeMaintenanceNotice = null;
    io.emit("platform:maintenance-cleared", { at: Date.now() });
    response.json({ ok: true, maintenance: null });
    return;
  }

  const rawReason = typeof body.reason === "string" ? body.reason.trim() : "";
  const reason = (rawReason || "HGR is preparing a server update. Keep your recovery key or room code handy.").slice(0, 220);
  const targetVersion = typeof body.targetVersion === "string" && body.targetVersion.trim()
    ? body.targetVersion.trim().slice(0, 40)
    : null;
  const requestedSeconds = typeof body.estimatedSeconds === "number"
    ? Math.round(body.estimatedSeconds)
    : 15;
  const estimatedSeconds = Math.max(5, Math.min(300, requestedSeconds));
  const announcedAt = Date.now();

  activeMaintenanceNotice = {
    id: randomUUID(),
    state: "scheduled",
    reason,
    targetVersion,
    announcedAt,
    restartAt: announcedAt + (estimatedSeconds * 1000),
    estimatedSeconds,
  };

  io.emit("platform:maintenance", activeMaintenanceNotice);
  response.json({ ok: true, maintenance: activeMaintenanceNotice });
});

const getMegaBoardLiveRoomCount = () => [...rooms.values()].filter((room) => room.gameState?.phase !== "finished" && room.players.some((player) => !player.isAi && player.isConnected && !player.hasLeft)).length;
const isVisibleMegaBoardRoom = (room: GameRoom) =>
  room.gameState?.phase !== "finished" && (room.players.some((player) => !player.isAi && player.isConnected && !player.hasLeft) || listSpectators(room.code).length > 0);
const getMegaBoardLiveRoomSummaries = () => [...rooms.values()]
  .filter(isVisibleMegaBoardRoom)
  .map((room) => ({
    game: "mega-board" as const,
    gameTitle: "Mega Board",
    code: room.code,
    phase: room.started ? (room.gameState?.phase ?? "playing") : "lobby",
    matchMode: room.blitz ? "blitz" as const : room.ranked ? "ranked" as const : "casual" as const,
    started: room.started,
    createdAt: room.createdAt,
    startedAt: room.gameState?.gameStartedAt ?? null,
    updatedAt: room.updatedAt,
    playerCount: room.players.filter((player) => !player.hasLeft).length,
    maximumPlayers: 8,
    humanPlayers: room.players.filter((player) => !player.isAi && player.isConnected && !player.hasLeft).map((player) => player.name),
    verifiedAccountIds: verifiedRoomAccountIds(room.players),
    aiCount: room.players.filter((player) => player.isAi && !player.hasLeft).length,
    spectatorCount: listSpectators(room.code).length,
    joinable: !room.started && room.players.filter((player) => !player.hasLeft).length < 8,
    spectatable: room.started,
  }));

const authoritativeRoomCount = () => getMegaBoardLiveRoomCount() + getPokerRoomCount() + getBlackjackRoomCount() + getWhotRoomCount() + getLudoRoomCount() + getConnectFourRoomCount() + getHiddenDictatorRoomCount() + getWordArenaRoomCount() + getClassicRoomCount() + getAyoRoomCount() + getSparRoomCount() + getWordBoardRoomCount() + getTicTacToeCouchRoomCount();
configureMaintenanceRoomCount(authoritativeRoomCount);
const getBulkRoomState = () => {
  const mega = [...rooms.values()];
  const megaOpen = mega.filter(room => room.gameState?.phase !== "finished");
  const megaProtected = mega.filter(room => (room.ranked && room.gameState?.phase !== "finished") ||
    getSoloTournamentBoundRoom(room.code) || getGuildFixtureBoundRoom(room.code)).length;
  const states = [ { count: megaOpen.length, protected: megaProtected,
    rooms: megaOpen.map(room => ({ game: "mega-board", code: room.code, createdAt: room.createdAt, startedAt: room.gameState?.gameStartedAt ?? null })) },
    getPokerBulkRoomState(), getLudoBulkRoomState(), getConnectFourBulkRoomState(), getHiddenDictatorBulkRoomState(), getWordArenaBulkRoomState(), getClassicBulkRoomState(), getAyoBulkRoomState(), getSparBulkRoomState(), getWordBoardBulkRoomState(), getBlackjackBulkRoomState(), getWhotBulkRoomState(), getTicTacToeCouchBulkRoomState() ];
  const targets = states.flatMap(state => state.rooms);
  const snapshotId = createHash("sha256").update(JSON.stringify(targets.map(room => JSON.stringify([room.game, room.code, room.createdAt, room.startedAt])).sort())).digest("hex");
  return { count: targets.length, protected: states.reduce((total, state) => total + state.protected, 0), snapshotId, targets };
};
const publicBulkRoomState = () => {
  const { count, protected: protectedCount, snapshotId } = getBulkRoomState();
  return { count, protected: protectedCount, snapshotId };
};
async function closeMegaBoardRoom(code: string, createdAt: number, reason: string): Promise<boolean> {
  const room = rooms.get(code);
  if (!room || room.createdAt !== createdAt || room.gameState?.phase === "finished" ||
      room.ranked || getSoloTournamentBoundRoom(code) || getGuildFixtureBoundRoom(code)) return false;
  const spectators = listSpectators(code);
  const recipients = new Set([...room.players.filter(p => !p.isAi && p.isConnected && !p.hasLeft).map(p => p.id), ...spectators.map(s => s.id)]);
  cancelHostGrace(code);
  // The guarded lifecycle clears the auction and removes the room. Suppress the
  // legacy global Mega reset; only the cancelled board's recipients are notified.
  if (!endRoom(io, code, reason, { ownerCancellation: true })) return false;
  for (const spectator of spectators) removeSpectator(code, spectator.id);
  for (const id of recipients) io.to(id).emit("platform:room-closed", { game: "mega-board", code, createdAt, reason });
  // Preserve the unfinished board as evidence, never call normal victory or ranking paths.
  await Promise.all([
    flushRoomSaveStrict(),
    finalizeSession("mega-board", code, createdAt, "incomplete", { ...room, spectators }, { winner: null, mode: room.blitz ? "blitz" : "casual", cancellation: "owner-closed" }),
  ]);
  return true;
}
function closeRoomByIdentity(game: string, code: string, createdAt: number, reason: string): Promise<boolean> {
    if (game === "mega-board") return closeMegaBoardRoom(code, createdAt, reason);
    if (game === "tic-tac-toe") return closeTicTacToeCouchRoom(io, code, createdAt, reason);
    if (game === "ludo") return closeLudoRoom(io, code, createdAt, reason);
    if (game === "connect-four") return closeConnectFourRoom(io, code, createdAt, reason);
    if (game === "poker") return closePokerRoom(io, code, createdAt, reason);
    if (game === "blackjack") return closeBlackjackRoom(io, code, createdAt, reason);
    if (game === "whot") return closeWhotRoom(io, code, createdAt, reason);
    if (game === "ayo") return closeAyoRoom(io, code, createdAt, reason);
    if (game === "hidden-dictator") return closeHiddenDictatorRoom(io, code, createdAt, reason);
    if (game === "word-board") return closeWordBoardRoom(io, code, createdAt, reason);
    if (game === "cheat" || game === "dominoes") return closeClassicRoom(io, game, code, createdAt, reason);
    if (game === "word-game" || game === "password" || game === "anagrams-race") return closeWordArenaRoom(io, game, code, createdAt, reason);
    if (game === "spar") return closeSparRoom(io, code, createdAt, reason);
    return Promise.resolve(false);
}
const getAllLiveRoomSummaries = () => [
    ...getMegaBoardLiveRoomSummaries(),
    ...getPokerLiveRoomSummaries(),
    ...getBlackjackLiveRoomSummaries(),
    ...getWhotLiveRoomSummaries(),
    ...getClassicLiveRoomSummaries(),
    ...getLudoLiveRoomSummaries(),
    ...getConnectFourLiveRoomSummaries(),
    ...getHiddenDictatorLiveRoomSummaries(),
    ...getWordArenaLiveRoomSummaries(),
    ...getAyoLiveRoomSummaries(),
    ...getSparLiveRoomSummaries(),
    ...getWordBoardLiveRoomSummaries(),
];
// Include recoverable, disconnected seats instead of relying on social presence.
const hasReservedGame = (accountId: string, exceptCouchCode?: string): boolean =>
  [...rooms.values()].some(room => room.gameState?.phase !== "finished" && roomHasReservedAccount(room.players, accountId)) ||
  hasPokerReservedAccount(accountId) ||
  hasLudoReservedAccount(accountId) ||
  hasConnectFourReservedAccount(accountId, exceptCouchCode) ||
  hasHiddenDictatorReservedAccount(accountId) ||
  hasWordArenaReservedAccount(accountId) ||
  hasClassicReservedAccount(accountId) ||
  hasAyoReservedAccount(accountId) ||
  hasSparReservedAccount(accountId) ||
  hasWordBoardReservedAccount(accountId) ||
  hasBlackjackReservedAccount(accountId) ||
  hasWhotReservedAccount(accountId) ||
  hasTicTacToeCouchReservation(accountId, exceptCouchCode);
const registerCouchSocket = createCouchSocketRegistration(io, accountId => hasReservedGame(accountId));
configureAccountAdminRuntimeControls({
  getRoomCount: authoritativeRoomCount,
  getUpdateBlocker: () => {
    const blocker = deploymentBlocker({ status: "online", ...deploymentRoomCounts() });
    if (!blocker || blocker === unverifiedRooms) return blocker;
    const guidance = ["Check Live and let play finish. Disconnected players may still have a saved seat."];
    const boards = [...rooms.values()];
    if (boards.some(room => room.gameState?.phase !== "finished" && !isVisibleMegaBoardRoom(room))) {
      guidance.push("A Mega Board room has no connected players or spectators. Players can check Continue game.");
    }
    if (boards.some(room => room.gameState?.phase === "finished")) {
      guidance.push("A Mega Board result is still open. The host can leave the results screen.");
    }
    return [blocker, ...guidance].join(" ");
  },
  getTicTacToeControlRooms:()=>getTicTacToeCouchBulkRoomState().rooms,
  getBulkRoomState: publicBulkRoomState,
  getLiveRooms: getAllLiveRoomSummaries,
  closeSparRoom: (actor, code, createdAt) => closeSparRoom(io, code, createdAt, `${actor.displayName} closed this Spar room from Control.`),
  closeIndividualRoom: (actor, game, code, createdAt) =>
    closeRoomByIdentity(game, code, createdAt, `${actor.displayName} closed this room from Control.`),
  closeAllRooms: async (actor, expectedRooms, expectedSnapshotId) => {
    const snapshot = getBulkRoomState();
    if (snapshot.protected) return { closed: 0, reason: "Ranked, Daily Puzzle or unsettled tournament rooms are protected. No rooms were closed." };
    if (expectedRooms !== undefined && (snapshot.count !== expectedRooms || snapshot.snapshotId !== expectedSnapshotId))
      return { closed: 0, reason: "The confirmed room set changed. Refresh and confirm again." };
    if (!snapshot.count) return { closed: 0 };
    const reason = `${actor.displayName} closed all unfinished rooms.`;
    // All adapters synchronously detach before their first await. Do not await
    // inside this loop: no newly created room may enter the confirmed batch.
    const operations = snapshot.targets.map(room => closeRoomByIdentity(room.game, room.code, room.createdAt, reason));
    const results = await Promise.allSettled(operations);
    if (results.some(result => result.status !== "fulfilled" || result.value !== true))
      throw Error("At least one room cancellation or archive was not confirmed.");
    // The old account panel expects a global notice. New Control uses scoped
    // notices exclusively, retaining completed and unrelated local sessions.
    if (expectedRooms === undefined && getBulkRoomState().count === 0) {
      io.emit("platform:all-rooms-closed", { reason, at: Date.now() });
    }
    return { closed: snapshot.count };
  },
});

io.on(
  "connection",
  (socket: Socket) => {
  // A socket connected before the owner closes visitor access must not
  // create a new room during the brief durable-write/disconnect interval.
  socket.use((_packet, next) => {
    if (!getPublicAccessState().closed || isOwnerControlSocket(socket)) return next();
    next(new Error("Public game creation is paused for maintenance."));
  });
  registerPlayerAccess(socket);
  let progressionBeta = socket.handshake.auth?.betaMode === true;
  socket.data.betaMode = progressionBeta;
  const clearProgressionIdentity = registerProgressionIdentity(socket.id, () => { const account = getAuthenticatedAccount(socket.request as Request); return account ? { accountId: account.id, beta: progressionBeta } : null; });
  socket.on("platform:progression-mode", (value: { beta?: boolean }) => { progressionBeta = value?.beta === true; socket.data.betaMode = progressionBeta; });
  socket.once("disconnect", clearProgressionIdentity);
  // Only an active Couch reservation changes ordinary room-entry behavior.
  // All actual game handlers retain their own authentication/recovery checks.
  socket.use((packet, next) => {
    if (process.env.HGR_COUCH_COOP_PILOT !== "1") return next();
    const [event, payload] = packet;
    if (typeof event !== "string" || !/^(game|connect-four|ludo|poker|blackjack|whot|hidden-dictator|ayo|spar|word-board|word-game|password|anagrams-race|cheat|dominoes):(create|join|reconnect|start|resume-room|restore-slot)$/.test(event)) return next();
    const account = getAuthenticatedAccount(socket.request as Request);
    if (!account) return next();
    const roomCode = typeof payload?.code === "string" ? payload.code.trim().toUpperCase() : "";
    const reservation = getConnectFourCouchReservation(account.id);
    const sameHostRoom = reservation && reservation.hostAccountId === account.id && reservation.code === roomCode &&
      (event === "connect-four:start" || event === "connect-four:reconnect");
    const deny = (reason: string) => {
      const ack = packet.at(-1);
      if (typeof ack === "function") { ack({ ok: false, reason }); return; }
      next(new Error(reason));
    };
    if (hasTicTacToeCouchReservation(account.id)) return deny("Finish or leave your Couch Co-op session before entering another game.");
    if (reservation && !sameHostRoom) return deny("Finish or leave your Couch Co-op session before entering another game.");
    if (event === "connect-four:start" || event === "connect-four:reconnect") {
      const accounts = getConnectFourCouchAccounts(roomCode);
      if (accounts.length && accounts.some(id => hasReservedGame(id, roomCode)))
        return deny("One of the paired accounts has another unfinished game.");
    }
    next();
  });
  // One bounded, read-only check per connection; credentials are never returned
  // or logged and do not change any game state or account binding.
  let recoveryChecked = false;
  socket.on("platform:recovery-check", (entries: unknown, ack: (response: unknown) => void) => {
    if (typeof ack !== "function") return;
    if (recoveryChecked || !Array.isArray(entries) || entries.length > 15) { ack({ ok: false }); return; }
    recoveryChecked = true;
    const statuses = entries.map(entry => {
      if (!entry || typeof entry.game !== "string" || typeof entry.code !== "string" ||
          typeof entry.token !== "string" || !entry.token.trim() || entry.token.length > 128 ||
          !/^[A-Z0-9]{1,12}$/.test(entry.code)) return "unknown";
      const { game, code } = entry;
      const token = entry.token.trim().toUpperCase();
      let exists: boolean;
      switch (game) {
        case "mega-board": exists = !!rooms.get(code)?.players.some(p => !p.isAi && p.reconnectToken === entry.token.trim()); break;
        case "poker": exists = hasPokerRecoverySeat(code, token); break;
        case "blackjack": exists = hasBlackjackRecoverySeat(code, token); break;
        case "whot": exists = hasWhotRecoverySeat(code, token); break;
        case "ludo": exists = hasLudoRecoverySeat(code, token); break;
        case "connect-four": exists = hasConnectFourRecoverySeat(code, token); break;
        case "ayo": exists = hasAyoRecoverySeat(code, token); break;
        case "spar": exists = hasSparRecoverySeat(code, token); break;
        case "hidden-dictator": exists = hasHiddenDictatorRecoverySeat(code, token); break;
        case "word-board": exists = hasWordBoardRecoverySeat(code, token); break;
        case "cheat": case "dominoes": exists = hasClassicRecoverySeat(game, code, token); break;
        case "word-game": case "password": case "anagrams-race": exists = hasWordArenaRecoverySeat(game, code, token); break;
        default: return "unknown";
      }
      return exists ? "present" : "missing";
    });
    ack({ ok: true, statuses });
  });
  console.log(
    `Player connected: ${socket.id}`,
  );

  socket.emit("server:ready", {
    message: "Connected to Halieus Game Room Server",
    version: APP_VERSION,
    releaseFingerprint: RELEASE_FINGERPRINT,
  });
  if (activeMaintenanceNotice) {
    socket.emit("platform:maintenance", activeMaintenanceNotice);
  }

  registerRoomChatHandlers(io, socket, {
    "mega-board": (code, socketId) => {
      const room = rooms.get(code);
      const player = room?.players.find((candidate) => candidate.id === socketId && candidate.isConnected && !candidate.hasLeft);
      if (player) return { name: player.name, role: "player" };
      const spectator = listSpectators(code).find((candidate) => candidate.id === socketId);
      return spectator ? { name: spectator.name, role: "spectator" } : null;
    },
    poker: getPokerChatIdentity,
    blackjack: getBlackjackChatIdentity,
    whot: getWhotChatIdentity,
    ludo: getLudoChatIdentity,
    "connect-four": getConnectFourChatIdentity,
    "hidden-dictator": getHiddenDictatorChatIdentity,
    "word-game": (code, socketId) => getWordArenaChatIdentity("word-game", code, socketId),
    password: (code, socketId) => getWordArenaChatIdentity("password", code, socketId),
    "anagrams-race": (code, socketId) => getWordArenaChatIdentity("anagrams-race", code, socketId),
    cheat: (code, socketId) => getClassicChatIdentity("cheat", code, socketId),
    dominoes: (code, socketId) => getClassicChatIdentity("dominoes", code, socketId),
    ayo: getAyoChatIdentity,
    spar: getSparChatIdentity,
    "word-board": getWordBoardChatIdentity,
  });

  registerPokerHandlers(io, socket);
  registerBlackjackHandlers(io, socket);
  registerWhotHandlers(io, socket);
  registerClassicTableHandlers(io, socket);
  registerLudoHandlers(io, socket);
  registerConnectFourHandlers(io, socket);
  registerCouchSocket(socket);
  registerTicTacToeCouchSockets(io,socket,hasReservedGame);
  registerHiddenDictatorHandlers(io, socket);
  registerWordArenaHandlers(io, socket);
  registerAyoHandlers(io, socket);
  registerSparHandlers(io, socket);
  registerWordBoardHandlers(io, socket);
  registerLobbyHandlers(io, socket, undefined, currentSocket => {
    if (process.env.HGR_COUCH_COOP_PILOT !== "1") return true;
    const account = getAuthenticatedAccount(currentSocket.request as Request);
    return !account || (!getConnectFourCouchReservation(account.id) && !hasTicTacToeCouchReservation(account.id));
  });
  registerMegaSavedGameHandlers(io, socket);
  registerAiLobbyHandlers(io, socket);
  registerOrderHandlers(io, socket);
  registerGameplayHandlers(io, socket);
  registerMegaSpaceHandlers(io, socket);
  registerSpeedDieHandlers(io, socket);
  registerSessionHandlers(io, socket);
  registerJailHandlers(io, socket);
  registerPurchaseHandlers(io, socket);
  registerRankedHandlers(io, socket);
  registerTradeHandlers(io, socket);
  registerTurnHandlers(io, socket);
  registerBuildingHandlers(io, socket);
  registerDepotHandlers(io, socket);
  registerBankruptcyHandlers(io, socket);
  registerCardHandlers(io, socket);
  registerAssetHandlers(io, socket);
  registerAutopilotHandlers(io, socket);
  registerAuctionHandlers(io, socket);
  registerDisconnectHandler(io, socket);
  },
);

await loadAccountStore();
try {
  const receipts = await recoverPendingSessions();
  if (receipts.repaired || receipts.pending) console.info("Session archive recovery", receipts);
} catch {
  console.error("Session archive recovery could not read the pending directory.");
}

await loadPublicAccessState();
await loadGuildStore();
await loadConnectFourCouchRooms();
await loadTicTacToeCouchRooms();
if (soloTournamentEnabled) {
  // Restore locked Solo lobbies before accepting any real game:start or join events.
  await loadSoloTournamentRegistration();
}
await loadFeedbackStore();
const pushAvailable = await initializePushNotifications();

const recoveredRoomCount =
  await loadRoomsFromDisk({ strict: soloTournamentEnabled });
if (soloTournamentEnabled) {
  await reconcileSoloTournamentResets();
}
const recoveredRankedPlayers =
  await loadRankingsFromDisk();
// Legacy pre-season rankings used player names. Bind unique unchanged names
// to account IDs once; subsequent rewards never depend on a mutable name.
await bindFoundingPodiumAccounts(resolveUniqueAccountIdByDisplayName);

let recoveredRankedMatches = 0;
for (const room of rooms.values()) {
  if (!room.betaTournamentTest && room.gameState?.phase === "finished" && room.gameState.winnerId) {
    await archiveCompletedMegaGame(room).catch(() => console.error("Unable to recover completed Mega Board replay."));
  }
  if (room.ranked && room.gameState?.phase === "finished" && !room.gameState.rankedProcessed) {
    if (finalizeRankedMatch(room.gameState)) recoveredRankedMatches += 1;
  }
}
if (recoveredRankedMatches > 0) {
  await Promise.all([flushRoomSave(), flushRankingsSave()]);
}

const aiCoordinator =
  startAiCoordinator(io);

for (const code of rooms.keys()) {
  syncAuctionTimer(io, code);
}

restoreHostGraceTimers(io);
 
// Do not run a future closure before the persisted rooms have been recovered.
enableMaintenanceScheduler();

process.on("SIGINT", async () => {
  clearInterval(aiCoordinator);
  await Promise.all([flushRoomSave(), flushRankingsSave()]);
  process.exit(0);
});

process.on("SIGTERM", async () => {
  clearInterval(aiCoordinator);
  const now = Date.now();
  const restartingNotice: HalieusMaintenanceNotice = activeMaintenanceNotice
    ? {
        ...activeMaintenanceNotice,
        state: "restarting",
        restartAt: now,
        estimatedSeconds: 10,
      }
    : {
        id: randomUUID(),
        state: "restarting",
        reason: "HGR is restarting. Keep your recovery key or room code handy while the server comes back online.",
        targetVersion: null,
        announcedAt: now,
        restartAt: now,
        estimatedSeconds: 10,
      };
  activeMaintenanceNotice = restartingNotice;
  io.emit("platform:maintenance", restartingNotice);
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 750));
  await Promise.all([flushRoomSave(), flushRankingsSave()]);
  process.exit(0);
});

// The public read-only maintenance status is intentionally outside the PWA
// service-worker cache. Never infer reopening from a cached HTML shell.
app.get("/public-access/status", async (_request: Request, response: Response) => {
  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  try {
    await reconcileDuePublicMaintenance();
    const gate = getPublicAccessState();
    response.json({ closed: gate.closed, reopenAt: gate.reopenAt, serverNow: Date.now() });
  } catch (error) {
    console.error("[HGR] Public access status could not be reconciled.", error);
    response.status(503).json({ closed: true, reopenAt: null, serverNow: Date.now() });
  }
});
// Keep authentication, Control, API health and account-owned recovery routes
// available. Only ordinary visitor HTML navigations become a 503 notice.
app.use((request: Request, response: Response, next: NextFunction) => {
  if (request.method !== "GET" ||
      request.path === "/control" || request.path.startsWith("/control/")) return next();
  const hasFileExtension = /\.[a-z0-9]{1,8}$/i.test(request.path);
  if (hasFileExtension && !request.path.endsWith(".html")) return next();
  // Reconcile a due schedule before returning public HTML, even after a lost
  // timer tick. Only persisted, game-safe transitions can change the gate.
  void reconcileDuePublicMaintenance().then(() => {
    const gate = getPublicAccessState();
    if (!gate.closed) { next(); return; }
    response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    response.setHeader("Pragma", "no-cache");
    response.setHeader("X-Robots-Tag", "noindex,nofollow,noarchive");
    response.status(503).type("html").send(renderPublicClosedPage(
      gate.reason, gate.reopenAt, gate.scheduledWindow?.endTimeZone ?? "Europe/London"));
  }).catch(next);
});

const shouldServeClient =
  process.env.SERVE_CLIENT === "true";
const clientDistPath = resolve(
  process.cwd(),
  "../client/dist",
);

const canServeClient =
  shouldServeClient &&
  existsSync(clientDistPath);

if (canServeClient) {
  // Never let an old HTML shell pin the browser to an obsolete compiled client.
  app.use((request: Request, response: Response, next: NextFunction) => {
    const acceptsHtml = request.method === "GET" && request.accepts("html");
    if (request.path === "/" || request.path.endsWith(".html") || acceptsHtml) {
      response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      response.setHeader("Pragma", "no-cache");
      response.setHeader("Expires", "0");
    }
    next();
  });

  // Install identity must never inherit a stale browser HTTP cache after a
  // release refresh. Versioned manifest/icon URLs remain the first safeguard.
  app.use(
    express.static(clientDistPath, {
      setHeaders: (response, filePath) => {
        if (/(?:^|[\\/])(?:site\.webmanifest|app-icon-(?:180|192|512)\.png|halieus-app-icon\.(?:png|svg)|halieus-mark\.svg|favicon-32\.png|favicon\.ico)$/.test(filePath)) {
          response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          response.setHeader("Pragma", "no-cache");
        }
      },
    }),
  );

  app.get(
    "*",
    (
      _request: Request,
      response: Response,
    ) => {
    response.sendFile(
      resolve(
        clientDistPath,
        "index.html",
      ),
    );
    },
  );
} else {
  app.get(
    "/",
    (
      _request: Request,
      response: Response,
    ) => {
    response.json({
      name: "Halieus Game Room Server",
      version: APP_VERSION,
      releaseFingerprint: RELEASE_FINGERPRINT,
      status: "online",
      health: "/health",
      servingClient: false,
    });
    },
  );
}

httpServer.listen({ port: PORT, host: process.env.HALIEUS_BIND_HOST || undefined }, () => {
  if (pushAvailable && process.env.SERVE_CLIENT === "true") releaseAlertWake = startControlReleaseAlerts(id => {const account=getAccountSummaryById(id);return account?.role==="owner"||account?.role==="admin";}).wake;
  console.log(
    "🎮 Halieus Game Room Server",
  );

  console.log(
    `Listening on port ${PORT}`,
  );
  console.log(
    `Recovered rooms: ${recoveredRoomCount}`,
  );
  console.log(
    `Save file: ${getSavePath()}`,
  );
  console.log(`Ranked players: ${recoveredRankedPlayers}`);
  console.log(`Recovered unscored Ranked matches: ${recoveredRankedMatches}`);
  console.log(`Rankings file: ${getRankingsPath()}`);
  console.log(
    `Serving client: ${canServeClient}`,
  );
});
