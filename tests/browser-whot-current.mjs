// The old 3.3.44 selectors target the retired WHOT screen. Test the live adapter
// and the screen imported by App against the same per-viewer server snapshots.
import assert from "node:assert/strict";
import {once} from "node:events";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createServer} from "node:http";
import {Server} from "socket.io";
import {io as connect} from "socket.io-client";
import {chromium} from "playwright";
import {build} from "esbuild";

const temp=await mkdtemp(join(tmpdir(),"hgr-whot-current-"));
process.env.HALIEUS_DATA_DIR=temp;
const {registerWhotHandlers,closeAllWhotRooms}=await import("../server/src/games/whot/rebuild.ts");
const {flushFinalSessionWrites}=await import("../server/src/platform/sessionArchive.ts");
const server=createServer(), io=new Server(server), clients=[];
const root=resolve(import.meta.dirname,".."), code="WHOTQA";
const request=(client,event,data={})=>client.timeout(5000).emitWithAck("whot:"+event,{code,...data});
const ok=async promise=>{const response=await promise;assert.equal(response.ok,true,response.reason);return response;};
const denied=async promise=>assert.equal((await promise).ok,false);
const ownHand=s=>s.players.find(p=>p.id===s.viewerPlayerId)?.hand??[];
const waitFor=(client,event,accept=()=>true)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{
    client.off(event,receive);
    reject(new Error("Timed out waiting for "+event));
  },6000);
  function receive(state) {
    if(!accept(state)) return;
    clearTimeout(timer);
    client.off(event,receive);
    resolve(state);
  }
  client.on(event,receive);
});
let browser;
try {
  io.on("connection",socket=>registerWhotHandlers(io,socket));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  for(const transport of ["websocket","polling","websocket"]) {
    const client=connect("http://127.0.0.1:"+server.address().port,{forceNew:true,transports:[transport],reconnection:false});
    clients.push(client);
    await waitFor(client,"connect");
  }
  const [host,guest,watcher]=clients;
  await ok(request(host,"create",{playerName:"Host"}));
  await ok(request(guest,"join",{playerName:"Guest"}));
  await ok(request(watcher,"spectate",{playerName:"Watcher"}));
  await denied(request(guest,"start"));
  let sequence=0;
  async function move(actor,event,data) {
    // Polling can deliver a queued lobby snapshot after the WebSocket start.
    const expected=++sequence;
    const updates=clients.map(client=>waitFor(client,"whot:state",s=>s.actionLog.at(-1)?.sequence===expected));
    const [{state:reply},...views]=await Promise.all([ok(request(actor,event,data)),...updates]);
    assert.deepEqual(reply,views[clients.indexOf(actor)]);
    const [first,second,observer]=views;
    assert.equal(first.viewerPlayerId,host.id);
    assert.equal(second.viewerPlayerId,guest.id);
    assert.equal(observer.viewerPlayerId,null);
    assert.equal(observer.isSpectator,true);
    for(const view of views) {
      assert.equal(view.currentTurnPlayerId,first.currentTurnPlayerId);
      assert.deepEqual(view.topCard,first.topCard);
      const serialised=JSON.stringify(view);
      assert.doesNotMatch(serialised,/reconnectToken|progressionIdentity|accountId|"drawPile"|"discardPile"/);
      for(const [index,p] of view.players.entries()) {
        const cards=ownHand(views[index]);
        assert.equal(p.cardCount,cards.length);
        if(p.id===view.viewerPlayerId) continue;
        assert.equal(p.hand,null);
        for(const card of cards) assert.ok(!serialised.includes('"'+card.id+'"'),"Private card ID escaped its seat");
      }
      if(view.isSpectator || view.currentTurnPlayerId!==view.viewerPlayerId) assert.deepEqual(view.playableCardIds,[]);
    }
    return views;
  }
  const initial=await move(host,"start");
  assert.equal(initial[0].currentTurnPlayerId,host.id);
  assert.equal(ownHand(initial[0]).length,5);
  assert.equal(ownHand(initial[1]).length,5);
  await denied(request(guest,"draw"));
  await denied(request(watcher,"draw"));
  await denied(request(watcher,"play",{cardId:ownHand(initial[0])[0].id}));
  await denied(request(host,"play",{cardId:ownHand(initial[1])[0].id}));

  const bundle=join(temp,"table.js");
  await build({entryPoints:[join(root,"tests/fixtures/whot-current.tsx")],bundle:true,platform:"browser",format:"iife",
    jsx:"automatic",outfile:bundle,define:{"import.meta.env":"{}","process.env.NODE_ENV":'"production"'},
    loader:{".svg":"dataurl",".png":"dataurl",".webp":"dataurl",".woff2":"dataurl"},logLevel:"silent"});
  const main=await readFile(join(root,"client/src/main.tsx"),"utf8");
  const css=(await Promise.all([...main.matchAll(/import "\.\/([^"]+\.css)";/g)].map(m=>readFile(join(root,"client/src",m[1]),"utf8")))).join("\n");
  browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>route.request().isNavigationRequest()?route.fulfill({contentType:"text/html",body:"<!doctype html>"}):route.abort());
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.setContent('<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>');
  await page.addStyleTag({content:css});
  await page.addScriptTag({path:bundle});
  const render=state=>page.evaluate(s=>window.renderWhot(s),state);
  const market=page.getByRole("button",{name:"Go to market"});
  const hand=page.locator(".rebuild-whot-hand button");
  await render(initial[2]);
  assert.equal(await hand.count(),0);
  assert.equal(await market.count(),0);
  assert.equal(await page.locator(".rebuild-whot-opponents > div").count(),2);
  await render(initial[1]);
  assert.equal(await hand.count(),5);
  assert.ok(await market.isDisabled());
  await render(initial[0]);
  assert.deepEqual(await page.evaluate(()=>[window.accent,getComputedStyle(document.querySelector("main")).getPropertyValue("--game-accent").trim()]),["#8b1e2d","#8b1e2d"]);
  const seats=await page.locator(".rebuild-whot-opponents").boundingBox();
  const header=await page.locator(".rebuild-game-header").boundingBox();
  assert.ok(seats && header && seats.y>=header.y+header.height-1);
  assert.equal(await page.locator(".rebuild-whot-hand button:enabled").count(),initial[0].playableCardIds.length);
  await market.tap();
  assert.deepEqual(await page.evaluate(()=>window.actions),["draw"]);
  let views=await move(host,"draw");
  assert.equal(ownHand(views[0]).length,6);
  assert.equal(views[0].currentTurnPlayerId,guest.id);
  assert.equal(views[2].motion.card,null);
  assert.equal(views[2].actionLog.at(-1).card,null);
  await denied(request(host,"draw"));

  // The shuffled deck always contains wild cards. Draw on alternating turns
  // until the current player can legally act, without manufacturing a hand.
  let index=1;
  while(!views[index].playableCardIds.length) {
    assert.ok(views[index].drawPileCount>0,"No playable card found before exhausting the market");
    views=await move(clients[index],"draw");
    index=1-index;
  }
  const state=views[index], cardId=state.playableCardIds[0];
  const slot=ownHand(state).findIndex(card=>card.id===cardId);
  assert.ok(slot>=0);
  const card=ownHand(state)[slot];
  await render(state);
  await hand.nth(slot).tap();
  if(card.shape==="whot") await page.locator(".rebuild-shape-picker button").filter({hasText:"triangle"}).tap();
  assert.equal(await page.evaluate(()=>window.actions.at(-1)),card.shape==="whot"?cardId+":triangle":cardId);
  const played=await move(clients[index],"play",{cardId,requestedShape:"triangle"});
  assert.equal(played[2].topCard.id,cardId);
  assert.equal(played[2].requestedShape,card.shape==="whot"?"triangle":null);
  assert.equal(ownHand(played[index]).length,ownHand(state).length-1);
  assert.equal(played[0].currentTurnPlayerId,clients[[1,8].includes(card.number)?index:1-index].id);
  await denied(request(clients[index],"play",{cardId}));
  const restart=page.getByRole("button",{name:/Play another round/});
  const results=page.getByRole("navigation",{name:"WHOT final results"});
  const ended=await move(host,"end-game");
  for(const seat of [2,1,0]) {
    await render(ended[seat]);
    assert.ok(await results.isVisible());
    assert.equal(await hand.count(),0);
    assert.equal(await market.count(),0);
    assert.equal(await restart.count(),seat===0?1:0);
    assert.equal(await page.locator(".final-player-row").count(),2);
    assert.equal(await page.locator(".final-player-row.is-winner").count(),0);
    assert.deepEqual(await page.locator(".final-placement").allTextContents(),["Ended","Ended"]);
  }
  await page.locator(".winner-sequence-layer").waitFor({state:"hidden"});
  // Reduced motion must not start a width transition on resize. Even a
  // fractional duration can leave the desktop shell in the phone viewport.
  const stage=page.locator(".halieus-victory-stage");
  const animatesWidth=await stage.evaluate(el=>{
    const style=getComputedStyle(el);
    const durations=style.transitionDuration.split(",").map(value=>parseFloat(value));
    return style.transitionProperty.split(",").some((property,i)=>
      ["all","width","inline-size"].includes(property.trim()) && durations[i%durations.length]>0);
  });
  assert.equal(animatesWidth,false,"Reduced motion must apply the results width immediately");
  for(const [width,height] of [[1366,768],[320,568],[780,360],[1366,768],[390,844]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const button=await restart.boundingBox();
    const shell=await stage.boundingBox();
    assert.ok(shell && Math.abs(shell.width-width)<=1,"Results width at "+width+": "+JSON.stringify(shell));
    assert.ok(button && button.x>=0 && button.x+button.width<=width+1,
      "Restart outside "+width+"px viewport: "+JSON.stringify(button));
    assert.equal(await page.locator(".halieus-game-menu-trigger").count(),0);
  }
  await restart.tap();
  assert.equal(await page.evaluate(()=>window.actions.at(-1)),"start");
  sequence=0;
  const restarted=await move(host,"start");
  assert.equal(restarted[0].roundNumber,2);
  await render(restarted[0]);
  assert.equal(await results.count(),0);
  assert.equal(await hand.count(),5);
  await page.getByRole("button",{name:"Menu",exact:true}).tap();
  await page.getByText("End WHOT game",{exact:true}).waitFor({state:"visible"});
  assert.ok(await page.getByText("Forfeit",{exact:true}).isVisible());
  await page.locator(".game-menu-modal .icon-button").first().tap();
  const finalHost=waitFor(host,"whot:state",s=>s.phase==="finished");
  const finalWatcher=waitFor(watcher,"whot:state",s=>s.phase==="finished");
  const finished=waitFor(watcher,"platform:game-finished");
  await ok(request(guest,"forfeit"));
  const notice=await finished;
  assert.equal(notice.game,"whot");
  assert.equal(notice.winner,"Host");
  for(const view of await Promise.all([finalWatcher,finalHost])) {
    await render(view);
    assert.ok(await page.getByRole("heading",{name:"Host wins WHOT"}).isVisible());
    assert.equal(await page.locator(".final-player-row.is-winner").count(),1);
    assert.equal(await restart.count(),0,"One remaining seat cannot start a new round");
    assert.equal(await hand.count(),0);
  }
  const file=page.waitForEvent("download");
  await page.getByRole("button",{name:"Game report",exact:true}).tap();
  const report=await readFile(await (await file).path(),"utf8");
  assert.match(report,/Winner: Host/);
  for(const player of restarted[0].players) assert.ok(!report.includes(player.id));
  for(const view of restarted.slice(0,2)) {
    for(const card of ownHand(view)) assert.ok(!report.includes(card.id));
  }
  await page.getByRole("button",{name:/Back to Game Room/}).tap();
  assert.equal(await page.evaluate(()=>window.actions.at(-1)),"leave");
  assert.deepEqual(errors,[]);
  console.log("PASS real WHOT seat and spectator privacy, draw and play authority, finish notice, results, restart, report, 390×844 touch and burgundy identity");
} finally {
  await browser?.close();
  closeAllWhotRooms();
  for(const client of clients) client.disconnect();
  await io.close();
  await flushFinalSessionWrites();
  await rm(temp,{recursive:true,force:true,maxRetries:3});
}
