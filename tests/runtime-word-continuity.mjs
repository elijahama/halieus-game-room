// Run against a built checkout. Keep the archived 3.6 acceptance scripts intact.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { io } from "socket.io-client";

const root = join(import.meta.dirname, "..");
const release = JSON.parse(await readFile(join(root, "RELEASE.json"), "utf8"));
const data = await mkdtemp(join(tmpdir(), "hgr-word-continuity-"));
const setup = join(data, "bootstrap");
const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const url = "http://127.0.0.1:" + port;
let server, cookie;
const sockets = [];
async function start() {
  server = spawn(process.execPath, ["dist/server/src/index.js"], {
    cwd: join(root,"server"), windowsHide:true, stdio:"ignore",
    env:{ ...process.env, PORT:String(port), HALIEUS_BIND_HOST:"127.0.0.1", HALIEUS_DATA_DIR:data,
      HALIEUS_ACCOUNT_DATA_DIR:join(data,"accounts"), MEGA_MONOPOLY_DATA_DIR:join(data,"boards"),
      ROOM_SAVE_PATH:join(data,"rooms.json"), HALIEUS_OWNER_BOOTSTRAP_FILE:setup,
      PUBLIC_APP_URL:url, CLIENT_ORIGINS:url, SERVE_CLIENT:"false" },
  });
  for (let i=0; i<100; i++) {
    assert.equal(server.exitCode,null,"Test server exited");
    const health = await fetch(url+"/health").then(r=>r.json()).catch(()=>null);
    if (health?.status==="online") {
      assert.equal(health.version,release.version);
      assert.equal(health.releaseFingerprint,release.fingerprint);
      return;
    }
    await wait(100);
  }
  assert.fail("Word fixture did not start");
}
async function stop() {
  for (const s of sockets.splice(0)) s.disconnect();
  if (server && server.exitCode===null && !server.signalCode) {
    const exited=once(server,"exit");
    server.kill();
    await exited;
  }
}
async function client(signedIn=false) {
  const s=io(url,{transports:["websocket"],forceNew:true,reconnection:false,
    extraHeaders:signedIn?{Cookie:cookie}:{}});
  sockets.push(s);
  s.onAny((event,state)=>{if(event.endsWith(":state")) s.board=state;});
  await once(s,"connect");
  return s;
}
async function act(s,event,code,extra={},expected=true) {
  const result=await s.timeout(6000).emitWithAck(event,{code,...extra});
  assert.equal(result.ok,expected,event+" "+(result.reason??""));
  return result.state ?? result;
}
async function until(check) {
  for(let i=0;i<70;i++){if(await check())return;await wait(75);}
  assert.fail("No expected state for "+String(check));
}
try {
  await start();
  const bootstrapCode=(await readFile(setup,"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
  const res=await fetch(url+"/auth/setup-owner",{method:"POST",headers:{"Content-Type":"application/json",Origin:url},
    body:JSON.stringify({bootstrapCode,username:"testplayer",displayName:"Word Host",password:randomBytes(24).toString("hex")})});
  assert.equal(res.status,201);
  cookie=res.headers.get("set-cookie").split(";")[0];
  const [a,b,c,d]=await Promise.all([client(),client(),client(),client()]);
  const p=await act(a,"password:create","PWTEST",{playerName:"One",aiCount:3});
  assert.equal(p.aiCount,0);
  await act(b,"password:join","PWTEST",{playerName:"Two"});
  await act(a,"password:start","PWTEST",{},false);
  await act(c,"password:join","PWTEST",{playerName:"Three"});
  await act(d,"password:join","PWTEST",{playerName:"Four"});
  await act(a,"password:start","PWTEST");
  await until(()=>[a,b,c,d].every(s=>s.board?.phase==="playing"));
  assert.ok(a.board.viewerSecret);
  for(const s of [b,c,d])assert.equal(s.board.viewerSecret,null);
  const answer=a.board.viewerSecret;
  await act(a,"password:clue","PWTEST",{value:answer==="CLUE"?"HINT":"CLUE"});
  await act(b,"password:submit","PWTEST",{value:answer},false);
  await act(c,"password:submit","PWTEST",{value:answer});
  await until(()=>c.board.passwordTeamScores?.violet===1);
  console.log("PASS four human Password seats, clue privacy, opposing team rejection and scoring");
  const e=await client(),f=await client();
  const race=await act(e,"anagrams-race:create","ANTEST",{playerName:"Racer",aiCount:3});
  assert.equal(race.aiCount,0);
  await act(f,"anagrams-race:join","ANTEST",{playerName:"Guest"});
  await act(e,"anagrams-race:start","ANTEST");
  await until(()=>e.board?.scramble && f.board?.scramble===e.board.scramble);
  assert.equal(e.board.viewerSecret,null);
  assert.equal(f.board.viewerSecret,null);
  console.log("PASS human-only Anagrams Race with matching scrambles and no answer disclosure");
  const daily=await client(true);
  await act(daily,"word-game:create","WDAILY",{playerName:"Word Host",wordGameMode:"daily"});
  await act(daily,"word-game:start","WDAILY");
  await until(()=>daily.board?.phase==="playing");
  const key=daily.board.wordPuzzleKey;
  assert.ok(key);
  for(const guess of ["AAAAA","BBBBB","DDDDD","EEEEE","FFFFF","GGGGG"]){
    await act(daily,"word-game:submit","WDAILY",{value:guess});
    if(daily.board.phase==="finished")break;
  }
  await until(()=>daily.board.phase==="finished");
  const leaderboard=async()=> (await (await fetch(url+"/accounts/word-game/leaderboard",{headers:{Cookie:cookie}})).json()).leaderboard;
  await until(async()=>(await leaderboard())?.stats.dailyPlayed===1);
  await stop();
  await start();
  const second=await client(true);
  await act(second,"word-game:create","REPEAT",{playerName:"Word Host",wordGameMode:"daily"});
  const refused=await act(second,"word-game:start","REPEAT",{},false);
  assert.match(refused.reason,/already used/i);
  const result=await leaderboard();
  assert.equal(result.puzzleKey,key);
  assert.equal(result.stats.dailyPlayed,1);
  const practice=await act(second,"word-game:create","PRACT1",{playerName:"Word Host",wordGameMode:"practice"});
  assert.equal(practice.wordPuzzleKey,null);
  await act(second,"word-game:start","PRACT1");
  console.log("PASS signed-in daily result, duplicate refusal after restart and practice access");
}finally{
  await stop();
  await rm(data,{recursive:true,force:true,maxRetries:5});
}
