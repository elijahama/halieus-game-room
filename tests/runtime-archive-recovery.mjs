import "./fixtures/temporary-game-store.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { accessGames } from "../shared/platform/playerAccess.ts";
import { join } from "node:path";
import { mkdir, readFile, readdir, rmdir, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { finalizeSession, recordWorkingSession, flushFinalSessionWrites, recoverPendingSessions } from "../server/src/platform/sessionArchive.ts";

const root = join(process.env.HALIEUS_DATA_DIR, "sessions");
const index = join(root, "sessions-index.ndjson");
const queue = join(root, "upload-queue");
const path = (key, directory) => join(directory, key + ".json");
const archive = key => path(key, join(root, "finalized"));
const finish = (code, winner, status = "completed") =>
  finalizeSession("ayo", code, 101, status, { startedAt: 202, reconnectToken: "private", players: [] }, {winner});
const rows = async () => (await readFile(index, "utf8")).trim().split("\n").map(line => JSON.parse(line));

// The canonical match is durable before the index is appended. A retry must
// use the actual winner even if another caller submits a conflicting result.
await mkdir(index, {recursive:true});
await assert.rejects(finish("INDEX1", "First"));
const key = "ayo-INDEX1-202";
const original = await readFile(archive(key), "utf8");
assert.ok(!original.includes("private"));
const task = JSON.parse(await readFile(path(key, queue), "utf8"));
await writeFile(path(key, queue), JSON.stringify({...task, status: "uploaded"}));
await rmdir(index);
await Promise.all([finish("INDEX1", "Second", "incomplete"), finish("INDEX1", "Third")]);
assert.equal(await readFile(archive(key), "utf8"), original);
assert.equal(JSON.parse(await readFile(path(key, queue), "utf8")).status, "uploaded");
const [row] = await rows();
assert.equal(row.winner, "First");
assert.equal(row.status, "completed");
assert.equal(row.finalisedAt, JSON.parse(original).finalisedAt);

const second = "ayo-QUEUE2-202";
const blocked = path(second, queue);
await mkdir(blocked);
await assert.rejects(finish("QUEUE2", "Original"));
await assert.rejects(finish("QUEUE2", "Blocked again"));
await rmdir(blocked);
await finish("QUEUE2", "Late");
await finish("QUEUE2", "Later");
await flushFinalSessionWrites();
assert.equal(JSON.parse(await readFile(blocked, "utf8")).sessionId, second);
assert.deepEqual((await rows()).map(r => r.winner), ["First","Original"]);
assert.ok(!(await readdir(queue)).some(f=>f.endsWith(".tmp")));

// Simulate a restart where the final survived but the in-memory cache did not.
const third = "ayo-EXIST3-202";
const stored = {...JSON.parse(original), sessionId:third, roomCode:"EXIST3"};
await writeFile(archive(third), JSON.stringify(stored));
await writeFile(index, JSON.stringify({...row,sessionId:third,roomCode:"EXIST3"})+"\n", {flag:"a"});
recordWorkingSession("ayo","EXIST3",101,{startedAt:202,players:[]});
await wait(450);
assert.ok(!(await readdir(join(root, "working"))).includes(third+".json"));
await finish("EXIST3","Conflicting");
assert.equal((await rows()).length,3);
assert.equal((await readdir(queue)).filter(f=>f.endsWith(".json")).length,3);
const mismatch = "ayo-OTHER4-202";
await writeFile(archive(mismatch),original);
await assert.rejects(finish("OTHER4","Mismatch"),/identity/);
assert.equal((await rows()).length,3);
assert.ok(!(await readdir(queue)).includes(mismatch+".json"));
console.log("PASS archive retries repair missing receipts, preserve the result and upload status, and suppress stale working copies");

// Boot repair without a caller retrying finalizeSession. Keep the truncated
// bytes in place and make the recovered row independently readable.
const bootKey = "ayo-BOOT05-202";
await mkdir(path(bootKey,queue));
await assert.rejects(finish("BOOT05","Boot winner"));
await rmdir(path(bootKey,queue));
const pending=join(root,"pending-receipts");
await writeFile(join(pending,mismatch+".pending"),"");
await writeFile(join(pending,"unrelated.notes"),"unrelated");
await writeFile(index,'{"sessionId":"unfinished', {flag:"a"});
assert.deepEqual(await recoverPendingSessions(),{repaired:1,pending:1});
const journal=await readFile(index,"utf8");
assert.ok(journal.includes('{"sessionId":"unfinished\n{'));
assert.equal(JSON.parse(journal.trim().split("\n").at(-1)).winner,"Boot winner");
assert.equal(JSON.parse(await readFile(path(bootKey,queue),"utf8")).sessionId,bootKey);
await writeFile(join(pending,bootKey+".pending"),"");
assert.deepEqual(await recoverPendingSessions(),{repaired:1,pending:1});
assert.deepEqual(await recoverPendingSessions(),{repaired:0,pending:1});
assert.equal(await readFile(index,"utf8"),journal);
assert.equal(await readFile(join(pending,"unrelated.notes"),"utf8"),"unrelated");
console.log("PASS boot repair isolates torn rows, preserves unrelated files and leaves mismatched archives pending");

// Independent process, actual disk layout. The failed write leaves only
// a canonical result and its recovery marker for each game.
const games=Object.keys(accessGames);
for(const game of games){
  const key=game+"-SAVE01-808";
  await mkdir(path(key,queue));
  await assert.rejects(finalizeSession(game,"SAVE01",101,"completed",{startedAt:808,players:[]},{winner:game}));
  await rmdir(path(key,queue));
}
const moduleUrl = new URL("../server/src/platform/sessionArchive.ts",import.meta.url).href;
const repair = () => JSON.parse(execFileSync(process.execPath,["--import","tsx","--input-type=module","-e",
  "import {recoverPendingSessions} from "+JSON.stringify(moduleUrl)+";console.log(JSON.stringify(await recoverPendingSessions()));"
],{windowsHide:true,encoding:"utf8"}));
assert.deepEqual(repair(),{repaired:games.length,pending:1});
assert.deepEqual(repair(),{repaired:0,pending:1});
const records=(await readFile(index,"utf8")).trim().split("\n").slice(-games.length).map(line=>JSON.parse(line));
for(const game of games){
  const key=game+"-SAVE01-808";
  assert.equal(records.filter(row=>row.sessionId===key && row.winner===game).length,1);
  assert.equal(JSON.parse(await readFile(path(key,queue),"utf8")).sessionId,key);
}
console.log("PASS", games.length, "game archives recovered after a fresh process with zero duplicates on the second restart");
