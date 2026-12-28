// Exercise the real combined destination, including the two independent fixture forms.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const source = `
  import {createRoot} from "react-dom/client";
  import {TournamentHub} from "./client/src/platform/components/TournamentHub";
  const rooms = ["RETURN", "WATCH", "PRIVATE", "RECYCLED", "WAIT"].map(code => ({
    code, game:"mega-board", createdAt:code==="RECYCLED"?2:1, started:code!=="WAIT",
    spectatable:code==="WATCH", joinable:code==="WAIT"
  }));
  window.actions=[];
  const root = createRoot(document.querySelector("main"));
  window.permissions = disabledFeatures => root.render(
    <TournamentHub account={{id:"p1",displayName:"One",disabledFeatures}} soloAvailable liveRooms={rooms}
      onOpenLiveRoom={(room,action)=>window.actions.push([room.code,action])}/>
  );
  window.permissions([]);
`;
const built = await build({stdin:{contents:source, loader:"tsx", resolveDir:root}, bundle:true,
  write:false, format:"iife", jsx:"automatic", loader:{".css":"empty"},
  define:{"import.meta.env.VITE_SERVER_URL":'""'}, logLevel:"silent"});
const css = (await Promise.all(["index.css","platform/components/TournamentStandings.css","styles/hgr-design-v1.css","styles/hgr-part17.css",
  "styles/hgr-4.5.1.css","platform/components/SoloTournamentPanel.css","platform/components/TournamentHub.css"]
  .map(file=>readFile(resolve(root,"client/src",file),"utf8")))).join("\n");
const guild = {id:"A",name:"LongGuildName".repeat(5),canManage:true,
  members:[{accountId:"p1",displayName:"One"},{accountId:"p2",displayName:"Two"}]};
function fixture(id,status,codes=[]) {
  return {id,status,homeGuildId:"B",awayGuildId:"A",homeLineups:[["b1"],["b2"]],createdAt:10,
    boards:codes.map(code=>({roomCode:code,roomCreatedAt:1,boardMatchId:id+code,
      seatAccountIds:[["RETURN","RECYCLED"].includes(code)?"p1":"p2"]}))};
}
const fixtures = [fixture("first","proposed"),fixture("second","proposed"),
  fixture("third","lineups-locked"),fixture("fourth","lineups-locked"),
  fixture("active","rooms-bound",["RETURN","WATCH"]),fixture("other","rooms-bound",["PRIVATE","RECYCLED"]),
  fixture("lobby","rooms-bound",["WAIT","MISSING"])];
const browser = await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
try {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  page.setDefaultTimeout(6000);
  const errors=[],posts=[];
  let membership="joined",details=0;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    if(req.isNavigationRequest()) return route.fulfill({contentType:"text/html",body:
      '<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><body><main></main></body></html>'});
    if(req.method()==="POST") {
      posts.push([path,req.postDataJSON()]);
      return route.fulfill({status:409,json:{reason:"Fixture changed. Refresh the list."}});
    }
    if(path==="/guilds"&&membership==="error") return route.fulfill({status:503,json:{reason:"Membership unavailable"}});
    if(path==="/guilds/A") details++;
    const responses={"/guilds":{guilds:membership==="joined"?[guild]:[]},"/guilds/A":{guild},
      "/tournaments/solo":{tournament:[]},"/guild-fixtures":{fixtures},"/guild-tournaments":{tournaments:[]}};
    if(!responses[path]) return route.abort();
    await route.fulfill({json:{ok:true,...responses[path]}});
  });
  await page.goto("http://hgr.test/");
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:built.outputFiles[0].text});
  const button=(name,el=page)=>el.getByRole("button",{name,exact:true});
  const guildChoice=page.getByRole("group",{name:"Tournament format"}).getByRole("button",{name:/Guild/});
  await button("Guild tournaments →").press("Enter");
  const card=id=>page.locator(".halieus-guild-fixture-card").filter({hasText:"Fixture "+id});
  await card("first").waitFor();
  await card("first").getByLabel("Your Board 1 player").selectOption("p1");
  await card("first").getByLabel("Your Board 2 player").selectOption("p1");
  assert.ok(await button("Approve lineups",card("first")).isDisabled());
  await card("first").getByLabel("Your Board 2 player").selectOption("p2");
  assert.equal(await card("second").getByLabel("Your Board 1 player").inputValue(),"","Lineups leaked between fixtures");
  assert.ok(await button("Approve lineups",card("second")).isDisabled());
  await card("third").getByLabel("Board 1 room code").fill("aaaa");
  await card("third").getByLabel("Board 2 room code").fill("AAAA");
  assert.ok(await button("Bind boards",card("third")).isDisabled());
  await card("third").getByLabel("Board 2 room code").fill("bbbb");
  assert.equal(await card("fourth").getByLabel("Board 1 room code").inputValue(),"","Codes leaked between fixtures");
  assert.ok(await button("Bind boards",card("fourth")).isDisabled());
  fixtures.reverse();
  await button("Refresh fixtures").click();
  await page.locator(".halieus-guild-fixture-card").first().filter({hasText:"Fixture lobby"}).waitFor();
  assert.equal(await card("first").getByLabel("Your Board 2 player").inputValue(),"p2");
  assert.equal(await card("fourth").getByLabel("Board 2 room code").inputValue(),"");
  await button("Bind boards",card("third")).press("Enter");
  await page.getByText("Fixture changed. Refresh the list.").waitFor();
  assert.deepEqual(posts,[["/guild-fixtures/third/bind-rooms",{roomCodes:["AAAA","BBBB"]}]]);
  assert.equal(await card("third").getByLabel("Board 1 room code").inputValue(),"AAAA");
  await Promise.all([
    page.waitForResponse(r=>r.url().endsWith("/first/accept") && r.status()===409),
    button("Approve lineups",card("first")).click(),
  ]);
  assert.deepEqual(posts[1],["/guild-fixtures/first/accept",{awayLineups:[["p1"],["p2"]]}]);
  await button("Return to board",card("active")).tap();
  await button("Watch board",card("active")).press("Enter");
  assert.deepEqual(await page.evaluate(()=>window.actions),[["RETURN","join"],["WATCH","watch"]]);
  for(const id of ["other","lobby"]) assert.equal(await card(id).locator(".halieus-guild-fixture-board button").count(),0);
  for(const [width,height] of [[320,568],[360,780],[780,360],[800,1280],[1280,800],[1440,900]]) {
    await page.setViewportSize({width,height});
    for(const scale of [100,200]) {
      const bad=await page.evaluate(scale=>{
        document.documentElement.style.fontSize=scale+"%";
        return [...document.querySelectorAll(".hgr-tournament-hub :is(button,input,select)")].filter(el=>{
          const b=el.getBoundingClientRect();
          return b.width && (b.left < -1 || b.right > innerWidth+1 || b.height < 43.9);
        }).map(el=>el.textContent.trim().slice(0,38));
      },scale);
      assert.deepEqual(bad,[],width+"px "+scale+"% controls");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+"px "+scale+"% scroll");
    }
  }
  const refresh=button("Refresh Guilds");
  membership="empty";
  await refresh.click();
  await button("Open Guilds").waitFor();
  assert.equal(details,1,"Membership must be confirmed before fetching fixtures again");
  assert.ok(await refresh.isEnabled());
  membership="error";
  await refresh.click();
  await page.getByText("Membership unavailable").waitFor();
  assert.ok(await refresh.isEnabled());
  membership="joined";
  await refresh.click();
  await card("first").waitFor();
  assert.equal(await card("first").getByLabel("Your Board 1 player").inputValue(),"");
  await guildChoice.press("ArrowLeft");
  await page.locator(".hgr-solo").waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("aria-pressed")),"true");
  await page.keyboard.press("End");
  await card("first").waitFor();
  assert.ok(await guildChoice.evaluate(el=>el===document.activeElement));
  const priorDetails=details;
  await page.evaluate(()=>window.permissions(["guilds"]));
  await page.locator(".hgr-solo").waitFor();
  assert.ok(await guildChoice.isDisabled());
  assert.equal(await card("first").count(),0);
  assert.equal(await button("Guild tournaments →").count(),0);
  await page.evaluate(()=>window.permissions([]));
  await button("Guild tournaments →").waitFor();
  await guildChoice.click();
  await card("first").waitFor();
  assert.equal(details,priorDetails+1,"Restored permission must recheck membership");
  assert.equal(posts.length,2);
  assert.deepEqual(errors,[]);
  console.log("PASS Tournament Mode: separate fixture drafts, verified room actions, keyboard, membership recovery and 12 size/text combinations");
} finally {await browser.close();}
