// Run separately with npm run test:tournaments:regular or npm run test:tournaments:regular-double
import { bracketRecords } from "../shared/platform/fourEntrantBracket.ts";
// Real dice and unseeded draws make duration and decider coverage variable.
// Two distinct authenticated accounts
// opt into ordinary Autopilot on each board after real turn-order and dice rolls.
// Only the coordinator's action delay is skipped. No dice, seat, cash,
// ownership, winner, receipt or score is injected into the game.
import { fork } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import express from "express";
import { Server } from "socket.io";
import { io } from "socket.io-client";

const double = process.argv.includes("--double");
const started = Date.now();
const restored = process.send && process.argv.includes("--verify-restart")
  ? (await once(process, "message"))[0] : null;
const data = restored?.data ?? await mkdtemp(join(tmpdir(), "hgr-tournament-play-"));
const codeFile = join(data, "owner-setup.txt");
process.env.HALIEUS_DATA_DIR = data;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(data, "accounts");
process.env.MEGA_MONOPOLY_DATA_DIR = join(data, "mega-board");
process.env.ROOM_SAVE_PATH = join(data, "rooms.json");
process.env.HALIEUS_OWNER_BOOTSTRAP_FILE = codeFile;

const { registerAccountRoutes, registerPlayerAccess, getAuthenticatedAccount, getAccountSummaryById, loadAccountStore } = await import("../server/src/platform/accounts.ts");
const { registerGameHistoryRoutes } = await import("../server/src/platform/game-history.ts");
const { registerGuildRoutes, loadGuildStore } = await import("../server/src/platform/guilds.ts");
const { registerSoloTournamentRegistrationRoutes, loadSoloTournamentRegistration } = await import("../server/src/platform/soloTournamentRegistration.ts");
const { registerLobbyHandlers } = await import("../server/src/games/mega-board/handlers/lobbyHandlers.ts");
const { registerSessionHandlers } = await import("../server/src/games/mega-board/handlers/sessionHandlers.ts");
const { registerOrderHandlers } = await import("../server/src/games/mega-board/handlers/orderHandlers.ts");
const { registerGameplayHandlers } = await import("../server/src/games/mega-board/handlers/gameplayHandlers.ts");
const { registerAutopilotHandlers } = await import("../server/src/games/mega-board/handlers/autopilotHandlers.ts");
const { runAiTickOnce } = await import("../server/src/games/mega-board/ai/ai-engine.ts");
const { rooms } = await import("../server/src/games/mega-board/state/rooms.ts");
const { flushRoomSaveStrict } = await import("../server/src/games/mega-board/utils/persistence.ts");
const { flushFinalSessionWrites } = await import("../server/src/platform/sessionArchive.ts");
const { cancelAuctionTimer } = await import("../server/src/games/mega-board/utils/auction-timer.ts");

const app = express();
app.use(express.json());
registerAccountRoutes(app);
registerGameHistoryRoutes(app, getAuthenticatedAccount);
registerGuildRoutes(app, getAuthenticatedAccount, getAccountSummaryById);
registerSoloTournamentRegistrationRoutes(app, getAuthenticatedAccount, getAccountSummaryById);
const http = createServer(app);
const transport = new Server(http);
transport.on("connection", socket => {
  registerPlayerAccess(socket);
  registerLobbyHandlers(transport, socket);
  registerSessionHandlers(transport, socket);
  registerOrderHandlers(transport, socket);
  registerGameplayHandlers(transport, socket);
  registerAutopilotHandlers(transport, socket);
});
await loadAccountStore();
await loadGuildStore();
await loadSoloTournamentRegistration();
await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + http.address().port;
const sockets = new Set();
const archived = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let roomSequence = 0;

async function api(route, account, body) {
  const res = await fetch(base + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(account ? { Cookie: account.cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json", Origin: base })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let json;
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  return { status: res.status, json, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? account?.cookie };
}

async function post(route, account, body = {}) {
  const r = await api(route, account, body);
  assert.ok(r.status === 200 || r.status === 201, route + " " + JSON.stringify(r.json));
  return r.json;
}

async function connect(account) {
  const socket = io(base, { transports: ["websocket"], extraHeaders: { Cookie: account.cookie }, forceNew: true, reconnection: false });
  sockets.add(socket);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("socket connection timeout")), 5000);
    socket.once("connect", () => { clearTimeout(timer); resolve(); });
    socket.once("connect_error", e => { clearTimeout(timer); reject(e); });
  });
  return socket;
}

async function ack(socket, name, payload) {
  const result = await socket.timeout(5000).emitWithAck(name, payload);
  assert.equal(result.ok, true, name + " " + JSON.stringify(result));
  return result;
}

async function room(home, away) {
  const code = "E2E" + String(++roomSequence).padStart(5, "0");
  const a = await connect(home), b = await connect(away);
  await ack(a, "game:create", { code, playerName: home.name, ranked: false });
  const joined = await ack(b, "game:join", { code, playerName: away.name });
  return { code, a, b, home, away, awayToken: joined.reconnectToken };
}

async function begin(board) {
  const { a, b, code } = board;
  let { state } = await ack(a, "game:start", { code });
  const seats = [a, b];
  let rolls = 0;
  while (state.phase === "ordering") {
    const next = state.orderRollEligiblePlayerIds.find(id => !state.orderRollCompletedPlayerIds.includes(id));
    assert.ok(++rolls < 40, "Turn order did not settle");
    ({ state } = await ack(seats.find(s => s.id === next), "game:order-roll", { code }));
  }
  const active = state.players[state.currentPlayerIndex].id;
  const outOfTurn = await seats.find(s => s.id !== active).timeout(5000).emitWithAck("game:roll", { code });
  assert.equal(outOfTurn.ok, false);
  await ack(seats.find(s => s.id === active), "game:roll", { code });
  for (const seat of seats)
    await ack(seat, "game:set-autopilot", { code, enabled: true, difficulty: "hard" });
}

async function play(boards, tournamentId, fixtureId) {
  for (const board of boards)
    await begin(board);
  for (let step = 0; step < 2500; step++) {
    const active = boards.filter(b => rooms.get(b.code).gameState.phase !== "finished");
    if (!active.length)
      break;
    for (const board of active)
      runAiTickOnce(transport, board.code, true);
    if (step % 4 === 0)
      await sleep(0);
  }
  for (const board of boards) {
    const room = rooms.get(board.code), state = room.gameState;
    assert.equal(state.phase, "finished", "No decision in 2500 ticks. Phase " + state.turnPhase + ", turn " + state.turnNumber);
    assert.equal(state.players.filter(p => p.isBankrupt).length, 1);
    assert.ok(state.players.every(p => !p.isAi));
    board.winner = state.winnerId === board.a.id ? board.home : board.away;
    assert.ok([board.a.id, board.b.id].includes(state.winnerId));
    // Observe the normal asynchronous settlement, without invoking archive code.
    for (let attempt = 0; attempt < 100; attempt++) {
      const listing = await api("/game-history?offset=0", board.home);
      assert.equal(listing.status, 200);
      const match = listing.json.matches.find(row => !archived.has(row.id) && row.tournament?.tournamentId === tournamentId && row.tournament.fixtureId === fixtureId);
      if (match) {
        board.archiveId = match.id;
        break;
      }
      await sleep(50);
    }
    assert.ok(board.archiveId, "Missing automatic replay for " + board.code);
  }
}

async function check(board, link, owner) {
  const route = "/game-history/" + board.archiveId;
  const exported = await api(route + "?format=json", board.away);
  assert.equal(exported.status, 200);
  const replay = exported.json;
  assert.equal(replay.roomCode, board.code);
  assert.deepEqual(replay.tournament, link);
  assert.deepEqual((await api(route, board.home)).json.archive, replay);
  assert.equal((await api(route, owner)).status, 404);
  const state = rooms.get(board.code).gameState;
  const end = replay.track.frames.at(-1);
  assert.equal(end.phase, "finished");
  assert.equal(end.winnerId, replay.players.find(p => p.result === "winner").id);
  assert.equal(replay.players.find(p => p.id === end.winnerId).name, board.winner.name);
  assert.deepEqual(end.players.map(p => [p.position, p.bankrupt, p.cash, p.owned]), state.players.map(p => [p.position, p.isBankrupt, p.cash, p.properties]));
  assert.ok(replay.events.some(e => e.category === "roll"));
  assert.ok(replay.events.some(e => e.category === "purchase" || e.category === "auction"));
  assert.ok(replay.events.every(e => !/forfeit/i.test(e.description)));
  assert.ok(replay.track.frames.every((f, i) => f.sequence === replay.track.frames[0].sequence + i));
  assert.equal(replay.track.truncated, replay.track.frames[0].sequence > 1);
  const report = await fetch(base + route + "?format=text", { headers: { Cookie: board.home.cookie } });
  assert.equal(report.status, 200);
  const text = await report.text();
  assert.ok(Object.values(link).every(value => text.includes(value)));
  const contents = JSON.stringify(replay) + text;
  for (const privateValue of [board.a.id, board.b.id, board.awayToken, board.home.id, board.away.id]) {
    assert.ok(!contents.includes(privateValue), "Replay exposed a private identifier");
  }
  archived.set(board.archiveId, { route, link, home: board.home, winner: board.winner.name });
  const host = [board.a, board.b].find(s => s.id === rooms.get(board.code).hostId);
  await ack(host, "game:end-room", { code: board.code });
  for (const seat of [board.a, board.b]) {
    seat.disconnect();
    sockets.delete(seat);
  }
  console.log("PASS", board.code, state.turnNumber, "turns", replay.events.length, "events",
    replay.track.frames.length, "retained checkpoints, ordinary bankruptcy and authorised replay");
}

function verifyStandings(entrants, matches, champion) {
  const completed = matches.filter(row => row.status === "completed");
  assert.ok(entrants.includes(champion));
  assert.equal(completed.length, double ? (completed.some(row => row.id === "reset-final") ? 7 : 6) : 3);
  const results = bracketRecords(entrants, matches);
  assert.equal(results.reduce((total, row) => total + row.wins, 0), completed.length);
  for (const row of results) {
    if (row.id === champion) assert.ok(row.losses < (double ? 2 : 1));
    else assert.equal(row.losses, double ? 2 : 1);
  }
  return completed.length;
}

async function exercise() {
  const code = (await readFile(codeFile, "utf8")).match(/OWNER-[A-Z0-9-]+/)?.[0];
  assert.ok(code);
  const ownerResult = await api("/auth/setup-owner", null, {
    bootstrapCode: code, username: "releaseowner", displayName: "Release Owner", password: "isolated-release-owner-2026"
  });
  assert.equal(ownerResult.status, 201, JSON.stringify(ownerResult.json));
  const owner = { cookie: ownerResult.cookie };
  const people = [];
  for (let i = 0; i < 8; i++) {
    const username = "releaseplayer" + i;
    const invite = await post("/admin/invites", owner, { label: username, expiryDays: 7 });
    const created = await api("/auth/redeem-invite", null, {
      inviteCode: invite.code, username, displayName: "Release Player " + i, password: "isolated-player-password-2026"
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    people.push({ id: created.json.account.id, name: created.json.account.displayName, cookie: created.cookie });
  }
  const byId = new Map(people.map(p => [p.id, p]));
  const host = people[0];
  let solo = (await post("/tournaments/solo", host, { name: "Regular Solo", format: double ? "four-player-double-elimination" : "four-player-single-elimination" })).tournament;
  for (const p of people.slice(1, 4))
    await post("/tournaments/solo/" + solo.id + "/join", p);
  solo = (await post("/tournaments/solo/" + solo.id + "/seed", host)).tournament;
  for (let round = 0; solo.status !== "completed"; round++) {
    assert.ok(round < (double ? 7 : 3), "Solo bracket failed to finish");
    const match = solo.matches.find(m => m.status === "awaiting-room");
    assert.ok(match, "An official Solo match must be ready");
    const one = await room(byId.get(match.homeAccountId), byId.get(match.awayAccountId));
    await post("/tournaments/solo/" + solo.id + "/matches/" + match.id + "/bind-room", host, { roomCode: one.code });
    await play([one], solo.id, match.id);
    solo = (await api("/tournaments/solo", host)).json.tournament.find(t => t.id === solo.id);
    const recorded = solo.matches.find(m => m.id === match.id);
    assert.equal(recorded.winnerAccountId, one.winner.id);
    await check(one, { tournamentId: solo.id, fixtureId: match.id, boardMatchId: recorded.boardMatchId }, owner);

    if (solo.status === "completed") assert.equal(solo.championAccountId, one.winner.id);
  }
  assert.equal(solo.status, "completed");
  const soloCount = verifyStandings(solo.entrantAccountIds, solo.matches.map(m => ({
    ...m, homeId: m.homeAccountId, awayId: m.awayAccountId, winnerId: m.winnerAccountId,
  })), solo.championAccountId);
  console.log("PASS Solo", solo.format, soloCount, "matches and verified standings");
  const guilds = [];
  for (let i = 0; i < 4; i++) {
    const members = people.slice(i * 2, i * 2 + 2), lead = members[0];
    const guild = (await post("/guilds", lead, { name: "Release Guild " + i })).guild;
    await post("/guilds/join", members[1], { inviteCode: guild.inviteCode });
    guilds.push({ id: guild.id, lead, members });
  }
  const lead = guilds[0].lead;
  let t = (await post("/guild-tournaments", lead, {
    guildId: guilds[0].id, name: "Regular Guild", format: double ? "four-guild-double-elimination" : "four-guild-knockout"
  })).tournament;
  for (const g of guilds.slice(1))
    await post("/guild-tournaments/" + t.id + "/register", g.lead, { guildId: g.id });
  t = (await post("/guild-tournaments/" + t.id + "/start", lead)).tournament;
  let deciders = 0;
  const getBracket = async () => (await api("/guild-tournaments", lead)).json.tournaments.find(x => x.id === t.id);
  for (let round = 0; t.status !== "completed"; round++) {
    assert.ok(round < (double ? 7 : 3), "Guild bracket failed to finish");
    const m = t.matches.find(x => x.status === "ready");
    assert.ok(m, "An official Guild match must be ready");
    const home = guilds.find(g => g.id === m.homeGuildId), away = guilds.find(g => g.id === m.awayGuildId);
    const fixture = (await post("/guild-fixtures", home.lead, { homeGuildId: home.id, awayGuildId: away.id, homeLineups: home.members.map(p => [p.id]) })).fixture;
    await post("/guild-fixtures/" + fixture.id + "/accept", away.lead, { awayLineups: away.members.map(p => [p.id]) });
    const boards = [await room(home.members[0], away.members[0]), await room(home.members[1], away.members[1])];
    await post("/guild-fixtures/" + fixture.id + "/bind-rooms", home.lead, { roomCodes: boards.map(b => b.code) });
    await post("/guild-tournaments/" + t.id + "/matches/" + m.id + "/link", home.lead, { fixtureId: fixture.id });
    await play(boards, t.id, fixture.id);
    const stored = (await api("/guild-fixtures", home.lead)).json.fixtures.find(f => f.id === fixture.id);
    assert.equal(stored.boardResults.length, 2);
    assert.equal(stored.homeBoardWins, boards.filter(board => board.winner === board.home).length);
    assert.equal(stored.awayBoardWins, boards.filter(board => board.winner === board.away).length);
    for (const board of boards) {
      const result = stored.boardResults.find(r => r.roomCode === board.code);
      assert.equal(result.winnerAccountId, board.winner.id);
      await check(board, { tournamentId: t.id, fixtureId: fixture.id, boardMatchId: result.boardMatchId }, owner);
    }
    const bracket = await getBracket();
    const match = bracket.matches.find(x => x.id === m.id);
    assert.equal(match.status, stored.homeBoardWins === 1 ? "tied" : "completed");
    assert.equal(match.winnerGuildId, stored.homeBoardWins === 1 ? null : stored.homeBoardWins === 2 ? home.id : away.id);
    console.log("PASS simultaneous Guild boards, verified score", stored.homeBoardWins, stored.awayBoardWins);
    let winner = match.winnerGuildId;
    if (match.status === "tied") {
      for (const side of [home, away]) {
        await post("/guild-fixtures/" + fixture.id + "/tiebreaker/nominate", side.lead, {
          guildId: side.id, accountId: side.members[0].id
        });
      }
      const third = await room(home.members[0], away.members[0]);
      await post("/guild-fixtures/" + fixture.id + "/tiebreaker/bind-room", home.lead, { roomCode: third.code });
      await play([third], t.id, fixture.id);
      const saved = (await api("/guild-fixtures", home.lead)).json.fixtures.find(f => f.id === fixture.id);
      assert.equal(saved.homeBoardWins, 1);
      assert.equal(saved.awayBoardWins, 1);
      const result = saved.tiebreaker.result;
      assert.equal(result.winnerAccountId, third.winner.id);
      await check(third, { tournamentId: t.id, fixtureId: fixture.id, boardMatchId: result.boardMatchId }, owner);
      winner = third.winner === third.home ? home.id : away.id;
      deciders++;
    }
    t = await getBracket();
    assert.equal(t.matches.find(x => x.id === m.id).winnerGuildId, winner);
    if (t.status === "completed") assert.equal(t.championGuildId, winner);
  }
  assert.equal(t.status, "completed");
  const guildCount = verifyStandings(t.entrants, t.matches.map(m => ({
    ...m, homeId: m.homeGuildId, awayId: m.awayGuildId, winnerId: m.winnerGuildId,
  })), t.championGuildId);
  assert.equal(archived.size, soloCount + 2 * guildCount + deciders);
  console.log("PASS Guild", t.format, guildCount, "fixtures and verified standings. Deciders", deciders);
  return { data, solo, guild: t, host, archives: Array.from(archived.values()) };
}

async function verifyRestart({ solo, guild, host, archives }) {
  const soloReload = (await api("/tournaments/solo", host)).json.tournament.find(t => t.id === solo.id);
  const guildReload = (await api("/guild-tournaments", host)).json.tournaments.find(t => t.id === guild.id);
  assert.equal(soloReload.championAccountId, solo.championAccountId);
  assert.equal(guildReload.championGuildId, guild.championGuildId);
  assert.deepEqual(soloReload.matches, solo.matches);
  assert.deepEqual(guildReload.matches, guild.matches);
  for (const { route, link, home, winner } of archives) {
    const response = await api(route, home);
    assert.equal(response.status, 200);
    assert.deepEqual(response.json.archive.tournament, link);
    assert.equal(response.json.archive.players.find(p => p.result === "winner").name, winner);
  }
  console.log("PASS fresh process reloaded both champions and", archives.length, "participant replays");
}

try {
  let expected;
  try {
    if (restored) await verifyRestart(restored);
    else expected = await exercise();
  } finally {
    for (const socket of sockets) socket.disconnect();
    await new Promise(resolve => transport.close(resolve));
    for (const code of rooms.keys()) cancelAuctionTimer(code);
    if (!restored) {
      await flushRoomSaveStrict();
      await flushFinalSessionWrites();
    }
  }
  if (expected) {
    // Pass local session cookies only through private process IPC. The child
    // loads the stores from disk after this listener has stopped.
    const child = fork(new URL(import.meta.url), ["--verify-restart"], { windowsHide: true });
    const done = once(child, "exit");
    child.send(expected);
    assert.equal((await done)[0], 0, "Fresh-process restart verification failed");
    console.log("PASS regular tournament integration in", (Date.now() - started) / 1000, "seconds");
  }
} finally {
  if (!restored) await rm(data, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
