// Exercise the compiled handlers. A successful source-mode match can hide a missing asset.
import "./fixtures/temporary-game-store.mjs";
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";
import { registerWordBoardHandlers } from "../server/dist/server/src/games/word-board/handlers.js";
import { flushFinalSessionWrites } from "../server/dist/server/src/platform/sessionArchive.js";

delete process.env.HALIEUS_WORD_BOARD_DICTIONARY;
const http = createServer();
const io = new Server(http);
io.on("connection", socket => registerWordBoardHandlers(io, socket));
await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + http.address().port;
const clients = [0,1].map(() => connect(url, { transports: ["websocket"], forceNew: true, reconnection: false }));
const [a,b] = clients;
const emit = (client, verb, data = {}) => client.timeout(5000).emitWithAck("word-board:" + verb, {code:"LEX495", ...data});
try {
  assert.ok((await emit(a,"create",{playerName:"North", dictionaryMode:"standard"})).ok);
  assert.ok((await emit(b,"join",{playerName:"South"})).ok);
  const state = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Word Board did not start")), 5000);
    function receive(next) {
      if (next.phase !== "playing") return;
      clearTimeout(timer);
      a.off("word-board:state", receive);
      resolve(next);
    }
    a.on("word-board:state", receive);
  });
  // Seed just the shuffle in this standalone test process for a known playable rack.
  const random = Math.random;
  let seed = 1;
  try {
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    assert.ok((await emit(a,"start")).ok);
  } finally { Math.random = random; }
  const {rack} = await state;
  function play(word) {
    const available = [...rack];
    const placements = Array.from(word, (letter,i) => {
      const index = available.findIndex(tile => tile.letter === letter);
      assert.ok(index >= 0, "The test deal must contain " + word);
      return { tileId:available.splice(index,1)[0].id, letter, row:7, col:5+i };
    });
    return emit(a,"play",{placements});
  }
  const invalid = await play("DRMIAA");
  assert.equal(invalid.ok,false);
  assert.match(invalid.reason,/not in the Word Board dictionary/);
  const result = await play("ADMIRE");
  assert.equal(result.ok,true,"The compiled server rejected ADMIRE. " + (result.reason??""));
  const output = new URL("../server/dist/server/data/word-board/", import.meta.url);
  const files = ["SCOWL-COPYRIGHT.txt", "scowl-en-us.dic"];
  assert.deepEqual((await readdir(output)).sort(),files);
  for (const name of files) {
    const original = await readFile(new URL("../server/data/word-board/"+name,import.meta.url));
    assert.ok(original.equals(await readFile(new URL(name,output))),name+" must match the source");
  }
  console.log("PASS compiled Word Board accepts ADMIRE, rejects DRMIAA and ships only the dictionary and notice");
} finally {
  clients.forEach(client => client.disconnect());
  await new Promise(resolve => io.close(resolve));
  await flushFinalSessionWrites();
}
