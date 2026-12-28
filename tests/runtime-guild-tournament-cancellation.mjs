import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "hgr-bracket-cancel-"));
process.env.HALIEUS_DATA_DIR = root;
process.env.ROOM_SAVE_PATH = join(root, "rooms.json");
const { rooms } = await import("../server/src/games/mega-board/state/rooms.ts");
const { createGuildFixtureCoordinator } = await import("../server/src/platform/guildFixtures.ts");
const { createGuildTournamentCoordinator } = await import("../server/src/platform/guildTournaments.ts");
const guild = id => ({ id, memberIds:[id+"1",id+"2"], managerIds:[id+"1"] });
try {
  for (const format of ["four-guild-knockout","four-guild-double-elimination"]) {
    const path = join(root, format+".json");
    let brackets = createGuildTournamentCoordinator(path);
    const fixtures = createGuildFixtureCoordinator(path+".fixtures");
    await brackets.load();
    await fixtures.load();
    const {id} = await brackets.create("A1", "A", "Regional Cup", guild, format);
    for (const g of ["B","C","D"]) await brackets.register(g+"1", id, g, guild);
    await brackets.start("A1", id, guild);
    const match = () => brackets.visible("A1", guild)[0].matches[0];
    const codes = ["GAME01","GAME02"];
    codes.forEach((code,i) => rooms.set(code,{ code, createdAt:Date.now(), started:false,
      players:["A","D"].map(g=>({id:code+g,replayAccountId:g+(i+1),isConnected:true})) }));
    async function bind() {
      const f = await fixtures.propose("A1","A","D",[["A1"],["A2"]],guild);
      await fixtures.accept("D1",f.id,[["D1"],["D2"]],guild);
      await fixtures.bindRooms("A1",f.id,codes,guild);
      await brackets.link("D1",id,"semi-1",f.id,guild,fixtures.getForTournament);
      return f.id;
    }
    const first = await bind();
    await assert.rejects(fixtures.cancel("B1",first,guild),/manager/);
    const cancelled = await fixtures.cancel("D1",first,guild);
    brackets = createGuildTournamentCoordinator(path);
    await brackets.load();
    for (const bad of [null, {...cancelled,id:"other"}, {...cancelled,homeGuildId:"C"},
        {...cancelled,cancelledAt:null}, {...cancelled,boards:[cancelled.boards[0],cancelled.boards[0]]},
        {...cancelled,boardResults:[{}]}, {...cancelled,createdAt:1},
        {...cancelled,status:"completed",boardResults:[]}]) {
      await brackets.reconcile(()=>bad);
      assert.equal(match().status,"playing");
      assert.equal(match().fixtureId,first);
    }
    await brackets.reconcile(fixtures.getForTournament);
    assert.equal(match().status,"ready");
    assert.equal(match().fixtureId,null);
    assert.equal(match().winnerGuildId,null);
    assert.equal(brackets.tournamentForFixture(first),null);
    assert.equal(await brackets.reconcile(fixtures.getForTournament),false);
    brackets = createGuildTournamentCoordinator(path);
    await brackets.load();
    const replacement = await bind();
    rooms.get(codes[0]).started = true;
    await assert.rejects(fixtures.cancel("A1",replacement,guild),/neither has started/);
    await brackets.reconcile(()=>cancelled);
    assert.equal(match().fixtureId,replacement);
    assert.equal(match().status,"playing");
    rooms.clear();
    console.log("PASS genuine pre-start cancellation, restart, replacement and stale evidence",format);
  }
} finally {
  rooms.clear();
  await rm(root,{recursive:true,force:true});
}
