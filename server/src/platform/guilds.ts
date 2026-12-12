import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import type { Express, Request, Response } from "express";

import type { HalieusAccountSummary, HalieusGameStatLine } from "../../../shared/platform/accounts.js";
import { normaliseRankedPlayerKey } from "../../../shared/games/mega-board/ranked.js";
import { getRankedLeaderboard } from "../games/mega-board/utils/rankings.js";
import type {
  HalieusGuildDetail,
  HalieusGuildInvitation,
  HalieusGuildLeaderboardEntry,
  HalieusGuildMember,
  HalieusGuildMembershipSnapshotEntry,
  HalieusGuildMessage,
  HalieusGuildMessageNotification,
  HalieusGuildRole,
  HalieusGuildRoom,
  HalieusGuildRoomPolicy,
  HalieusGuildSummary,
} from "../../../shared/platform/guilds.js";
import { getGuildDataDirectory } from "./dataPaths.js";
import { sendHgrPush } from "./pushNotifications.js";
import { loadGuildFixtures, registerGuildFixtureRoutes } from "./guildFixtures.js";
import { loadGuildTournaments, registerGuildTournamentRoutes } from "./guildTournaments.js";
import { acknowledgeGuildMessages, loadGuildMessageReceipts, messageReceiptsFor } from "./guildMessageReceipts.js";

type GuildAuthResolver = (request: Request) => HalieusAccountSummary | null;
type GuildAccountLookup = (accountId: string) => HalieusAccountSummary | null;

let lookupAccountById: GuildAccountLookup = () => null;

interface StoredGuild {
  id: string;
  name: string;
  description: string;
  picture: string | null;
  createdAt: number;
  updatedAt: number;
  roomCreationPolicy: HalieusGuildRoomPolicy;
  inviteCodeHash: string;
  inviteCodeReveal: string;
  members: HalieusGuildMember[];
  messages: HalieusGuildMessage[];
  rooms: HalieusGuildRoom[];
  invitations: HalieusGuildInvitation[];
}

interface GuildStore {
  version: 1;
  guilds: StoredGuild[];
}

const MAX_MESSAGES_PER_GUILD = 500;
const MAX_ROOMS_PER_GUILD = 300;
const dataDirectory = getGuildDataDirectory();
const storePath = resolve(dataDirectory, "guilds.json");

let store: GuildStore = { version: 1, guilds: [] };
let saveQueue: Promise<void> = Promise.resolve();

const GAME_TITLES: Record<HalieusGameStatLine["game"], string> = {
  "mega-board": "Mega Board",
  poker: "Poker",
  blackjack: "Blackjack",
  whot: "WHOT",
  ludo: "Ludo",
  "hidden-dictator": "Hidden Dictator",
  "connect-four": "Connect Four",
  "word-game": "Word Game",
  password: "Password",
  "anagrams-race": "Anagrams Race",
  cheat: "Cheat",
  dominoes: "Dominoes",
  ayo: "Ayo",
  spar: "Spar (Cha-Cha)",
  "word-board": "Word Board",
};

function id(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(5).toString("hex")}`;
}

function normaliseName(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 48) : "";
}

function normaliseDescription(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 240) : "";
}

function normaliseMessage(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 600) : "";
}

function validGuildPicture(value: string): boolean {
  return /^data:image\/(?:png|jpeg|webp);base64,/i.test(value) && value.length <= 1_400_000;
}

function inviteHash(value: string): string {
  return createHash("sha256").update(value.trim().toUpperCase()).digest("hex");
}

function makeInviteCode(): string {
  const body = randomBytes(8).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(8, "X").slice(0, 8);
  return `GUILD-${body.slice(0, 4)}-${body.slice(4)}`;
}

function makeRoomCode(): string {
  const used = new Set(store.guilds.flatMap((guild) => guild.rooms.map((room) => room.roomCode)));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = randomBytes(6).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (candidate.length === 6 && !used.has(candidate)) return candidate;
  }
  return randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
}

function memberFromAccount(account: HalieusAccountSummary, role: HalieusGuildRole): HalieusGuildMember {
  return {
    accountId: account.id,
    username: account.username,
    displayName: account.displayName,
    avatar: account.avatar,
    profilePicture: account.profilePicture,
    playerColor: account.playerColor,
    role,
    joinedAt: Date.now(),
  };
}

function memberFor(guild: StoredGuild, accountId: string): HalieusGuildMember | null {
  return guild.members.find((member) => member.accountId === accountId) ?? null;
}

function membershipSnapshotFor(guild: StoredGuild): HalieusGuildMembershipSnapshotEntry[] {
  return guild.members.map((member) => ({
    accountId: member.accountId,
    aliases: [...new Set([member.displayName, member.username]
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean))],
  }));
}

function accountIdFromSnapshot(room: HalieusGuildRoom, guild: StoredGuild, playerName: string): string | null {
  const key = playerName.trim().toLowerCase();
  if (!key) return null;
  const snapshot = room.membershipSnapshot?.length ? room.membershipSnapshot : membershipSnapshotFor(guild);
  return snapshot.find((entry) => entry.aliases.some((alias) => alias === key))?.accountId ?? null;
}

function canManage(role: HalieusGuildRole): boolean {
  return role === "owner" || role === "admin";
}

function canModerate(role: HalieusGuildRole): boolean {
  return role === "owner" || role === "admin" || role === "moderator";
}

function canCreateRoom(role: HalieusGuildRole, policy: HalieusGuildRoomPolicy): boolean {
  if (role === "owner" || role === "admin") return true;
  if (policy === "admins") return false;
  if (role === "moderator") return true;
  return policy === "members";
}

function leaderboardFor(guild: StoredGuild): HalieusGuildLeaderboardEntry[] {
  const megaBoardGlobal = getRankedLeaderboard();
  const globalByKey = new Map(
    megaBoardGlobal.map((entry, index) => [entry.playerKey, { entry, rank: index + 1 }]),
  );

  return guild.members
    .map((member) => {
      const aliases = new Set([member.displayName, member.username].map((value) => value.trim().toLowerCase()));
      const eligibleCompleted = guild.rooms.filter((room) => {
        if (room.status !== "completed") return false;
        const allGuild = room.allHumanParticipantsWereGuildMembers
          ?? (room.participants.length > 0 && room.participantAccountIds.length === room.participants.length);
        if (!allGuild) return false;
        return room.participantAccountIds.includes(member.accountId)
          || room.participants.some((name) => aliases.has(name.trim().toLowerCase()));
      });
      const wins = eligibleCompleted.filter((room) =>
        room.winnerAccountId === member.accountId ||
        Boolean(room.winner && aliases.has(room.winner.trim().toLowerCase())),
      ).length;
      const hosted = guild.rooms.filter((room) => room.createdByAccountId === member.accountId).length;

      const globalMatch = [member.displayName, member.username]
        .map((value) => globalByKey.get(normaliseRankedPlayerKey(value)))
        .find((value) => Boolean(value));
      const globalRanks = globalMatch ? [{
        game: "mega-board" as const,
        rank: globalMatch.rank,
        rating: globalMatch.entry.rating,
        played: globalMatch.entry.gamesPlayed,
        wins: globalMatch.entry.wins,
      }] : [];

      return {
        accountId: member.accountId,
        displayName: member.displayName,
        playerColor: member.playerColor,
        played: eligibleCompleted.length,
        wins,
        winRate: eligibleCompleted.length ? Math.round((wins / eligibleCompleted.length) * 100) : 0,
        hosted,
        globalRanks,
      };
    })
    .sort((a, b) => {
      const globalA = a.globalRanks.find((row) => row.game === "mega-board");
      const globalB = b.globalRanks.find((row) => row.game === "mega-board");
      if (globalA || globalB) {
        if (!globalA) return 1;
        if (!globalB) return -1;
        if (globalA.rating !== globalB.rating) return globalB.rating - globalA.rating;
        if (globalA.rank !== globalB.rank) return globalA.rank - globalB.rank;
      }
      return b.wins - a.wins || b.played - a.played || b.hosted - a.hosted || a.displayName.localeCompare(b.displayName);
    });
}

function summaryFor(guild: StoredGuild, accountId: string): HalieusGuildSummary | null {
  const member = memberFor(guild, accountId);
  if (!member) return null;
  const manager = canManage(member.role);
  return {
    id: guild.id,
    name: guild.name,
    description: guild.description,
    picture: guild.picture,
    createdAt: guild.createdAt,
    updatedAt: guild.updatedAt,
    role: member.role,
    memberCount: guild.members.length,
    roomCount: guild.rooms.length,
    roomCreationPolicy: guild.roomCreationPolicy,
    canManage: manager,
    canCreateRooms: canCreateRoom(member.role, guild.roomCreationPolicy),
    inviteCode: manager ? guild.inviteCodeReveal : null,
  };
}

function detailFor(guild: StoredGuild, accountId: string): HalieusGuildDetail | null {
  const summary = summaryFor(guild, accountId);
  if (!summary) return null;
  return {
    ...summary,
    rooms: guild.rooms.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80),
    messages: guild.messages.slice(-100),
    leaderboard: leaderboardFor(guild),
    members: guild.members.slice().sort((a, b) => {
      const weight: Record<HalieusGuildRole, number> = { owner: 4, admin: 3, moderator: 2, member: 1 };
      return weight[b.role] - weight[a.role] || a.displayName.localeCompare(b.displayName);
    }).map((member) => {
      const current = lookupAccountById(member.accountId);
      return current ? {
        ...member,
        username: current.username,
        displayName: current.displayName,
        avatar: current.avatar,
        profilePicture: current.profilePicture,
        playerColor: current.playerColor,
      } : member;
    }),
    pendingInvitations: summary.canManage
      ? guild.invitations.filter((invitation) => invitation.status === "pending").slice().sort((a, b) => b.createdAt - a.createdAt)
      : [],
  };
}

async function saveStore(): Promise<void> {
  const snapshot = JSON.stringify(store, null, 2);
  saveQueue = saveQueue.then(async () => {
    await mkdir(dataDirectory, { recursive: true });
    const temporary = `${storePath}.tmp`;
    await writeFile(temporary, snapshot, "utf8");
    await rename(temporary, storePath);
  });
  return saveQueue;
}

export async function loadGuildStore(): Promise<void> {
  await mkdir(dataDirectory, { recursive: true });
  await loadGuildMessageReceipts();
  await loadGuildFixtures().catch((error) => {
    // Corrupt fixture drafts must disable only tournament planning, not all HGR games.
    console.error("[HGR] Guild fixture store unavailable; fixtures remain blocked.", error);
  });
  await loadGuildTournaments().catch(error => {
    console.error("[HGR] Guild knockout brackets unavailable; existing games remain online.", error);
  });
  if (!existsSync(storePath)) {
    await saveStore();
    return;
  }

  const parsed = JSON.parse(await readFile(storePath, "utf8")) as Partial<GuildStore>;
  store = {
    version: 1,
    guilds: Array.isArray(parsed.guilds) ? parsed.guilds as StoredGuild[] : [],
  };

  // Older/future-tolerant normalisation keeps a partially written optional
  // field from taking the entire social layer offline after a deployment.
  for (const guild of store.guilds) {
    guild.description = typeof guild.description === "string" ? guild.description : "";
    guild.picture = typeof guild.picture === "string" && validGuildPicture(guild.picture) ? guild.picture : null;
    guild.roomCreationPolicy = guild.roomCreationPolicy === "admins" || guild.roomCreationPolicy === "moderators"
      ? guild.roomCreationPolicy
      : "members";
    guild.members = Array.isArray(guild.members) ? guild.members : [];
    guild.messages = Array.isArray(guild.messages) ? guild.messages.slice(-MAX_MESSAGES_PER_GUILD) : [];
    guild.rooms = Array.isArray(guild.rooms) ? guild.rooms.slice(-MAX_ROOMS_PER_GUILD) : [];
    guild.invitations = Array.isArray(guild.invitations) ? guild.invitations.slice(-200) : [];
    for (const invitation of guild.invitations) invitation.guildPicture = guild.picture;
    for (const room of guild.rooms) {
      room.participants = Array.isArray(room.participants) ? room.participants : [];
      room.participantAccountIds = Array.isArray(room.participantAccountIds) ? room.participantAccountIds : [];
      room.winnerAccountId = typeof room.winnerAccountId === "string" ? room.winnerAccountId : null;
    }
  }
  await saveStore();
}

function requireAccount(resolveAccount: GuildAuthResolver, request: Request, response: Response): HalieusAccountSummary | null {
  const account = resolveAccount(request);
  if (!account) {
    response.status(401).json({ ok: false, reason: "Sign in first." });
    return null;
  }
  return account;
}

function requireGuildMember(guildId: string, account: HalieusAccountSummary, response: Response): { guild: StoredGuild; member: HalieusGuildMember } | null {
  const guild = store.guilds.find((candidate) => candidate.id === guildId);
  const member = guild ? memberFor(guild, account.id) : null;
  if (!guild || !member) {
    response.status(404).json({ ok: false, reason: "Guild not found." });
    return null;
  }
  return { guild, member };
}

/**
 * Guild rooms reserve a normal HGR room code; the existing game module still
 * creates and validates the actual live room. This keeps one authoritative
 * room/game stack instead of inventing a second multiplayer implementation.
 */
/**
 * Social discovery only. Read the authoritative current memberships, not
 * frozen game-result snapshots or cached client Guild details.
 */
export function getGuildPeerAccountIds(accountId: string): Set<string> {
  const peers = new Set<string>();
  for (const guild of store.guilds) {
    if (!guild.members.some((member) => member.accountId === accountId)) continue;
    for (const member of guild.members) if (member.accountId !== accountId) peers.add(member.accountId);
  }
  return peers;
}

/** Server-verified guild membership and join date gate every chat notice. */
export function getGuildMessageNotifications(accountId: string, now = Date.now()): HalieusGuildMessageNotification[] {
  const cutoff = now - 14 * 24 * 60 * 60 * 1000;
  return store.guilds.flatMap((guild) => {
    const member = guild.members.find((item) => item.accountId === accountId);
    if (!member) return [];
    return guild.messages
      .filter((message) => message.senderAccountId !== accountId
        && message.senderAccountId !== "system"
        && message.createdAt >= Math.max(cutoff, member.joinedAt)
        && message.createdAt <= now)
      .map((message) => ({
        key: "guild-message:" + message.id,
        id: message.id,
        guildId: guild.id,
        guildName: guild.name,
        senderAccountId: message.senderAccountId,
        senderDisplayName: message.senderDisplayName,
        preview: message.body.slice(0, 140),
        createdAt: message.createdAt,
      }));
  }).sort((a, b) => b.createdAt - a.createdAt || a.key.localeCompare(b.key)).slice(0, 60);
}

export function registerGuildRoutes(app: Express, resolveAccount: GuildAuthResolver, resolveAccountById: GuildAccountLookup): void {
  app.get("/guilds/message-notifications", (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    response.json({ ok: true, messages: getGuildMessageNotifications(account.id), ...messageReceiptsFor(account.id) });
  });
  app.post("/guilds/message-notifications/ack", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const kind = request.body?.kind;
    const keys = request.body?.keys;
    if ((kind !== "read" && kind !== "popup") || !Array.isArray(keys) || keys.length > 60
      || keys.some((key: unknown) => typeof key !== "string" || key.length > 130)) {
      response.status(400).json({ ok: false, reason: "Invalid notification acknowledgement." });
      return;
    }
    const permitted = new Set(getGuildMessageNotifications(account.id).map(item => item.key));
    if (keys.some((key: string) => !permitted.has(key))) {
      response.status(403).json({ ok: false, reason: "Notification not available to this account." });
      return;
    }
    try {
      const result = await acknowledgeGuildMessages(account.id, kind, keys);
      response.json({ ok: true, ...result, ...messageReceiptsFor(account.id) });
    } catch {
      response.status(503).json({ ok: false, reason: "Notification acknowledgement could not be saved." });
    }
  });
  lookupAccountById = resolveAccountById;
  const competitionGuildLookup = (guildId: string) => {
    const guild = store.guilds.find((item) => item.id === guildId);
    return guild ? {
      id: guild.id, name: guild.name,
      memberIds: guild.members.map((member) => member.accountId),
      managerIds: guild.members.filter((member) => member.role === "owner" || member.role === "admin").map((member) => member.accountId),
    } : null;
  };
  registerGuildFixtureRoutes(app, resolveAccount, competitionGuildLookup);
  registerGuildTournamentRoutes(app, resolveAccount, competitionGuildLookup);
  app.get("/guilds", (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const guilds = store.guilds
      .map((guild) => summaryFor(guild, account.id))
      .filter((guild): guild is HalieusGuildSummary => Boolean(guild))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    response.json({ ok: true, guilds });
  });

  app.post("/guilds", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;

    const name = normaliseName(request.body?.name);
    const description = normaliseDescription(request.body?.description);
    const roomCreationPolicy: HalieusGuildRoomPolicy =
      request.body?.roomCreationPolicy === "admins" || request.body?.roomCreationPolicy === "moderators"
        ? request.body.roomCreationPolicy
        : "members";

    if (name.length < 3) {
      response.status(400).json({ ok: false, reason: "Guild names need at least 3 characters." });
      return;
    }

    const inviteCode = makeInviteCode();
    const now = Date.now();
    const guild: StoredGuild = {
      id: id("guild"),
      name,
      description,
      picture: null,
      createdAt: now,
      updatedAt: now,
      roomCreationPolicy,
      inviteCodeHash: inviteHash(inviteCode),
      inviteCodeReveal: inviteCode,
      members: [memberFromAccount(account, "owner")],
      messages: [],
      rooms: [],
      invitations: [],
    };
    store.guilds.push(guild);
    await saveStore();
    response.status(201).json({ ok: true, guild: detailFor(guild, account.id) });
  });

  app.post("/guilds/join", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const code = typeof request.body?.inviteCode === "string" ? request.body.inviteCode.trim().toUpperCase() : "";
    const guild = store.guilds.find((candidate) => candidate.inviteCodeHash === inviteHash(code));
    if (!guild) {
      response.status(404).json({ ok: false, reason: "That guild invite code is not valid." });
      return;
    }

    const existing = memberFor(guild, account.id);
    if (!existing) {
      guild.members.push(memberFromAccount(account, "member"));
      guild.updatedAt = Date.now();
      guild.messages.push({
        id: id("guild-message"),
        guildId: guild.id,
        senderAccountId: account.id,
        senderDisplayName: account.displayName,
        body: `${account.displayName} joined the guild.`,
        createdAt: Date.now(),
      });
      guild.messages = guild.messages.slice(-MAX_MESSAGES_PER_GUILD);
      guild.invitations.forEach((invitation) => {
        if (invitation.recipientAccountId === account.id && invitation.status === "pending") {
          invitation.status = "accepted";
          invitation.respondedAt = Date.now();
        }
      });
      await saveStore();
    }
    response.json({ ok: true, guild: detailFor(guild, account.id) });
  });

  app.get("/guilds/invitations", (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const invitations = store.guilds
      .flatMap((guild) => guild.invitations)
      .filter((invitation) => invitation.recipientAccountId === account.id && invitation.status === "pending")
      .sort((a, b) => b.createdAt - a.createdAt);
    response.json({ ok: true, invitations });
  });

  app.post("/guilds/invitations/:invitationId/respond", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const match = store.guilds
      .map((guild) => ({ guild, invitation: guild.invitations.find((candidate) => candidate.id === request.params.invitationId) }))
      .find((candidate) => candidate.invitation);
    const invitation = match?.invitation;
    if (!match || !invitation || invitation.recipientAccountId !== account.id || invitation.status !== "pending") {
      response.status(404).json({ ok: false, reason: "Guild invitation not found." });
      return;
    }
    const action = request.body?.action;
    if (action !== "accept" && action !== "decline") {
      response.status(400).json({ ok: false, reason: "Choose accept or decline." });
      return;
    }
    invitation.status = action === "accept" ? "accepted" : "declined";
    invitation.respondedAt = Date.now();
    if (action === "accept" && !memberFor(match.guild, account.id)) {
      match.guild.members.push(memberFromAccount(account, "member"));
      match.guild.messages.push({
        id: id("guild-message"),
        guildId: match.guild.id,
        senderAccountId: account.id,
        senderDisplayName: account.displayName,
        body: `${account.displayName} joined the guild.`,
        createdAt: Date.now(),
      });
      match.guild.messages = match.guild.messages.slice(-MAX_MESSAGES_PER_GUILD);
    }
    match.guild.updatedAt = Date.now();
    await saveStore();
    response.json({ ok: true, invitation, guild: action === "accept" ? detailFor(match.guild, account.id) : null });
  });

  app.get("/guilds/:guildId", (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    response.json({ ok: true, guild: detailFor(membership.guild, account.id) });
  });

  app.post("/guilds/:guildId/messages", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    const body = normaliseMessage(request.body?.body);
    if (!body) {
      response.status(400).json({ ok: false, reason: "Write a message first." });
      return;
    }

    const message: HalieusGuildMessage = {
      id: id("guild-message"),
      guildId: membership.guild.id,
      senderAccountId: account.id,
      senderDisplayName: account.displayName,
      body,
      createdAt: Date.now(),
    };
    membership.guild.messages.push(message);
    membership.guild.messages = membership.guild.messages.slice(-MAX_MESSAGES_PER_GUILD);
    membership.guild.updatedAt = Date.now();
    await saveStore();
    void sendHgrPush(membership.guild.members
      .filter((member) => member.accountId !== account.id)
      .map((member) => member.accountId), {
      topic:"messages", title:"HGR guild message",
      // Never include private chat content in lock-screen notifications.
      body:`${account.displayName} messaged ${membership.guild.name}.`,
      url:"/?guild="+encodeURIComponent(membership.guild.id),
      tag:"hgr-message-"+message.id,
    });
    response.status(201).json({ ok: true, message });
  });

  app.delete("/guilds/:guildId/messages/:messageId", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;

    const message = membership.guild.messages.find((candidate) => candidate.id === request.params.messageId);
    if (!message) {
      response.status(404).json({ ok: false, reason: "Guild message not found." });
      return;
    }

    // Members may clean up their own posts. Moderator+ can remove any guild
    // message, including stale system chatter, without receiving admin powers.
    if (message.senderAccountId !== account.id && !canModerate(membership.member.role)) {
      response.status(403).json({ ok: false, reason: "Moderator access is required to remove another player's message." });
      return;
    }

    membership.guild.messages = membership.guild.messages.filter((candidate) => candidate.id !== message.id);
    membership.guild.updatedAt = Date.now();
    await saveStore();
    response.json({ ok: true });
  });

  app.post("/guilds/:guildId/rooms", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    if (!canCreateRoom(membership.member.role, membership.guild.roomCreationPolicy)) {
      response.status(403).json({ ok: false, reason: "Your guild role cannot create rooms." });
      return;
    }

    const requestedGame = typeof request.body?.game === "string" ? request.body.game : "";
    const game = Object.prototype.hasOwnProperty.call(GAME_TITLES, requestedGame)
      ? requestedGame as HalieusGameStatLine["game"]
      : null;
    if (!game) {
      response.status(400).json({ ok: false, reason: "Choose a supported HGR game." });
      return;
    }

    const now = Date.now();
    const room: HalieusGuildRoom = {
      id: id("guild-room"),
      guildId: membership.guild.id,
      game,
      gameTitle: GAME_TITLES[game],
      roomCode: makeRoomCode(),
      createdByAccountId: account.id,
      createdByDisplayName: account.displayName,
      status: "setup",
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      winner: null,
      winnerAccountId: null,
      participants: [],
      participantAccountIds: [],
      membershipSnapshot: membershipSnapshotFor(membership.guild),
      allHumanParticipantsWereGuildMembers: null,
    };
    membership.guild.rooms.push(room);
    membership.guild.rooms = membership.guild.rooms.slice(-MAX_ROOMS_PER_GUILD);
    membership.guild.updatedAt = now;
    membership.guild.messages.push({
      id: id("guild-message"),
      guildId: membership.guild.id,
      senderAccountId: account.id,
      senderDisplayName: account.displayName,
      body: `${account.displayName} opened ${room.gameTitle} room ${room.roomCode}.`,
      createdAt: now,
    });
    membership.guild.messages = membership.guild.messages.slice(-MAX_MESSAGES_PER_GUILD);
    await saveStore();
    response.status(201).json({ ok: true, room, guild: detailFor(membership.guild, account.id) });
  });

  app.patch("/guilds/:guildId", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    if (!canManage(membership.member.role)) {
      response.status(403).json({ ok: false, reason: "Guild admin access is required." });
      return;
    }

    if (request.body?.name !== undefined) {
      const name = normaliseName(request.body.name);
      if (name.length < 3) {
        response.status(400).json({ ok: false, reason: "Guild names need at least 3 characters." });
        return;
      }
      membership.guild.name = name;
    }
    if (request.body?.description !== undefined) {
      membership.guild.description = normaliseDescription(request.body.description);
    }
    if (request.body?.picture !== undefined) {
      if (request.body.picture === null) {
        membership.guild.picture = null;
      } else if (typeof request.body.picture === "string" && validGuildPicture(request.body.picture.trim())) {
        membership.guild.picture = request.body.picture.trim();
      } else {
        response.status(400).json({ ok: false, reason: "Guild picture must be a PNG, JPEG or WebP under 1 MB." });
        return;
      }
    }
    if (request.body?.roomCreationPolicy !== undefined) {
      const policy = request.body.roomCreationPolicy;
      if (policy !== "members" && policy !== "moderators" && policy !== "admins") {
        response.status(400).json({ ok: false, reason: "Unknown room creation policy." });
        return;
      }
      membership.guild.roomCreationPolicy = policy;
    }
    membership.guild.updatedAt = Date.now();
    await saveStore();
    response.json({ ok: true, guild: detailFor(membership.guild, account.id) });
  });

  app.post("/guilds/:guildId/invitations", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    if (!canManage(membership.member.role)) {
      response.status(403).json({ ok: false, reason: "Guild admin access is required to invite players." });
      return;
    }
    const targetAccountId = typeof request.body?.accountId === "string" ? request.body.accountId : "";
    const target = lookupAccountById(targetAccountId);
    if (!target || target.id === account.id) {
      response.status(400).json({ ok: false, reason: "Choose another active Halieus player." });
      return;
    }
    if (memberFor(membership.guild, target.id)) {
      response.status(409).json({ ok: false, reason: "That player is already in this guild." });
      return;
    }
    const existing = membership.guild.invitations.find((invitation) => invitation.recipientAccountId === target.id && invitation.status === "pending");
    if (existing) {
      response.status(409).json({ ok: false, reason: "That player already has a pending guild invitation." });
      return;
    }
    const invitation: HalieusGuildInvitation = {
      id: id("guild-invite"),
      guildId: membership.guild.id,
      guildName: membership.guild.name,
      guildPicture: membership.guild.picture,
      senderAccountId: account.id,
      senderDisplayName: account.displayName,
      recipientAccountId: target.id,
      recipientDisplayName: target.displayName,
      status: "pending",
      createdAt: Date.now(),
      respondedAt: null,
    };
    membership.guild.invitations.push(invitation);
    membership.guild.invitations = membership.guild.invitations.slice(-200);
    membership.guild.updatedAt = Date.now();
    await saveStore();
    void sendHgrPush([target.id], {
      topic:"invites", title:"HGR guild invitation",
      body:`${account.displayName} invited you to join ${membership.guild.name}.`,
      url:"/?inbox=1",tag:"hgr-guild-"+invitation.id,
    });
    response.status(201).json({ ok: true, invitation, guild: detailFor(membership.guild, account.id) });
  });

  app.post("/guilds/:guildId/invite/regenerate", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    if (!canManage(membership.member.role)) {
      response.status(403).json({ ok: false, reason: "Guild admin access is required." });
      return;
    }
    const code = makeInviteCode();
    membership.guild.inviteCodeHash = inviteHash(code);
    membership.guild.inviteCodeReveal = code;
    membership.guild.updatedAt = Date.now();
    await saveStore();
    response.json({ ok: true, guild: detailFor(membership.guild, account.id) });
  });

  app.post("/guilds/:guildId/members/:accountId/role", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    if (!canManage(membership.member.role)) {
      response.status(403).json({ ok: false, reason: "Guild admin access is required." });
      return;
    }

    const target = memberFor(membership.guild, request.params.accountId);
    const nextRole = request.body?.role as HalieusGuildRole | undefined;
    if (!target || target.role === "owner" || target.accountId === account.id) {
      response.status(400).json({ ok: false, reason: "That guild role cannot be changed here." });
      return;
    }
    if (nextRole !== "admin" && nextRole !== "moderator" && nextRole !== "member") {
      response.status(400).json({ ok: false, reason: "Choose a valid guild role." });
      return;
    }
    if (membership.member.role === "admin" && (target.role === "admin" || nextRole === "admin")) {
      response.status(403).json({ ok: false, reason: "Only the guild owner can manage admins." });
      return;
    }
    target.role = nextRole;
    membership.guild.updatedAt = Date.now();
    await saveStore();
    response.json({ ok: true, guild: detailFor(membership.guild, account.id) });
  });

  app.delete("/guilds/:guildId/members/:accountId", async (request, response) => {
    const account = requireAccount(resolveAccount, request, response);
    if (!account) return;
    const membership = requireGuildMember(request.params.guildId, account, response);
    if (!membership) return;
    const target = memberFor(membership.guild, request.params.accountId);
    if (!target) {
      response.status(404).json({ ok: false, reason: "Guild member not found." });
      return;
    }
    if (target.role === "owner") {
      response.status(400).json({ ok: false, reason: "The guild owner cannot leave or be removed yet." });
      return;
    }

    const selfLeave = target.accountId === account.id;
    const managerRemoval = canManage(membership.member.role);
    const moderatorRemoval = membership.member.role === "moderator" && target.role === "member";
    if (!selfLeave && !managerRemoval && !moderatorRemoval) {
      response.status(403).json({ ok: false, reason: "Your guild role cannot remove that member." });
      return;
    }
    if (membership.member.role === "admin" && target.role === "admin" && !selfLeave) {
      response.status(403).json({ ok: false, reason: "Only the guild owner can remove another admin." });
      return;
    }

    membership.guild.members = membership.guild.members.filter((member) => member.accountId !== target.accountId);
    membership.guild.updatedAt = Date.now();
    await saveStore();
    response.json({ ok: true });
  });
}

/**
 * SessionArchive calls this after any HGR game finalises. A guild room is only
 * social metadata around a normal HGR room, so result association is by the
 * reserved game + room code pair rather than by a second game-state system.
 */
export async function recordGuildSessionResult(
  game: HalieusGameStatLine["game"],
  roomCode: string,
  archiveStatus: string,
  payload: unknown,
  summary: Record<string, unknown>,
): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  const matches = store.guilds.flatMap((guild) =>
    guild.rooms
      .filter((room) => room.game === game && room.roomCode === code && room.status === "setup")
      .map((room) => ({ guild, room })),
  );
  if (!matches.length) return;

  const object = payload && typeof payload === "object" ? payload as Record<string, any> : {};
  const playerList: unknown[] = Array.isArray(object.players)
    ? object.players
    : Array.isArray(object.gameState?.players)
      ? object.gameState.players
      : [];
  const participants: string[] = [...new Set(
    playerList
      .map((player): string => {
        if (!player || typeof player !== "object") return "";
        const candidate = player as { name?: unknown; isAi?: unknown };
        return typeof candidate.name === "string" && !candidate.isAi ? candidate.name.trim() : "";
      })
      .filter((name) => name.length > 0),
  )];
  const winner = typeof summary.winner === "string" && summary.winner.trim() ? summary.winner.trim() : null;
  const completed = archiveStatus === "completed" || archiveStatus === "forfeit-completed";
  const now = Date.now();

  for (const { guild, room } of matches) {
    const matchedParticipantIds = [...new Set(
      participants
        .map((name) => accountIdFromSnapshot(room, guild, name))
        .filter((accountId): accountId is string => Boolean(accountId)),
    )];
    const winnerAccountId = winner ? accountIdFromSnapshot(room, guild, winner) : null;
    const allHumanParticipantsWereGuildMembers = participants.length > 0
      && matchedParticipantIds.length === participants.length;

    room.status = completed ? "completed" : "ended";
    room.updatedAt = now;
    room.completedAt = now;
    room.winner = winner;
    room.winnerAccountId = winnerAccountId;
    room.participants = participants;
    room.participantAccountIds = matchedParticipantIds;
    room.allHumanParticipantsWereGuildMembers = allHumanParticipantsWereGuildMembers;
    guild.updatedAt = now;
    guild.messages.push({
      id: id("guild-message"),
      guildId: guild.id,
      senderAccountId: "system",
      senderDisplayName: "Halieus",
      body: completed
        ? `${room.gameTitle} · ${room.roomCode} finished${winner ? ` — ${winner} won.` : "."}`
        : `${room.gameTitle} · ${room.roomCode} ended.`,
      createdAt: now,
    });
    guild.messages = guild.messages.slice(-MAX_MESSAGES_PER_GUILD);
  }
  await saveStore();
}
