import assert from "node:assert/strict";
import {existsSync, mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve, join} from "node:path";
import {build} from "esbuild";
import {chromium} from "playwright";

const root = resolve(import.meta.dirname,"..");
const temp = mkdtempSync(join(tmpdir(),"hgr-ayo-browser-"));
const players = ["Alexandria Longname","Benjamin Smith"].map((name,seat)=>({
  id:"p"+seat, seat, name, isHost:seat===0, isAi:false, isConnected:true,
  aiDifficulty:null, captured:0, result:null
}));
const first = {
  game:"ayo",gameTitle:"Ayo",code:"AYO112",createdAt:1,startedAt:2,updatedAt:3,phase:"playing",
  matchMode:"ranked",players,viewerPlayerId:"p0",isSpectator:false,spectatorCount:0,pits:Array(12).fill(4),
  currentPlayerId:"p0",winnerPlayerId:null,status:players[0].name+" to sow.",
  actionLog:[{sequence:1,at:2,action:"start",playerId:null,playerName:null,pit:null,detail:"Ayo started."}]
};
const after = {...first, updatedAt:4, currentPlayerId:"p1", status:players[1].name+" to sow.",
  pits:[0,5,5,0,6,6,0,1,6,6,6,0], players:[{...players[0],captured:7},players[1]],
  actionLog:[...first.actionLog,
    {sequence:2,at:4,action:"sow",playerId:"p0",playerName:players[0].name,pit:3,detail:"Sowed from house 4."},
    {sequence:3,at:4,action:"capture",playerId:"p0",playerName:players[0].name,pit:0,detail:"Captured 7 seeds."}]
};
const viewports = [[320,568],[390,844],[780,360],[800,1280],[1024,640],[1440,900]];
let browser;
try {
  const bundle = join(temp,"ayo.js");
  await build({entryPoints:[join(root,"tests/fixtures/ayo-real.tsx")],bundle:true,platform:"browser",format:"iife",jsx:"automatic",outfile:bundle,
    define:{"import.meta.env":"{}","process.env.NODE_ENV":'"production"'},
    loader:{".svg":"dataurl",".png":"dataurl",".webp":"dataurl",".woff2":"dataurl"},logLevel:"silent"});
  const main = readFileSync(join(root,"client/src/main.tsx"),"utf8");
  const css = [...main.matchAll(/import "\.\/([^"]+\.css)";/g)]
    .map(m=>resolve(root,"client/src",m[1])).filter(existsSync).map(p=>readFileSync(p,"utf8")).join("\n");
  browser = await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
  for (const [width,height] of viewports) {
    const page = await browser.newPage({viewport:{width,height}, hasTouch:true, reducedMotion:width===390?"no-preference":"reduce"});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    try {
      await page.setContent('<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>');
      await page.addStyleTag({content:css});
      if (existsSync(join(temp,"ayo.css"))) await page.addStyleTag({path:join(temp,"ayo.css")});
      await page.addScriptTag({path:bundle});
      const render = (state,connected=true)=>page.evaluate(([s,c])=>window.renderAyo(s,c),[state,connected]);
      await render(first);
      await page.locator(".ayo-board").waitFor();
      const dimensions = await page.evaluate(()=>{
        const board = document.querySelector(".ayo-board").getBoundingClientRect();
        const boxes = [...document.querySelectorAll(".ayo-row button")].map(b=>b.getBoundingClientRect());
        return {
          board:[board.left,board.right,board.top,board.bottom],
          left:Math.min(...boxes.map(b=>b.left)), right:Math.max(...boxes.map(b=>b.right)),
          width:Math.min(...boxes.map(b=>b.width)), height:Math.min(...boxes.map(b=>b.height)),
          pageWidth:document.documentElement.scrollWidth
        };
      });
      if (process.env.HGR_SCREENSHOTS) await page.screenshot({path:join(process.env.HGR_SCREENSHOTS,`ayo-${width}x${height}.png`)});
      const context = JSON.stringify({viewport:[width,height],...dimensions});
      console.log(context);
      assert.ok(dimensions.board[0]>=0 && dimensions.board[1]<=width,context);
      assert.ok(dimensions.left>=dimensions.board[0] && dimensions.right<=dimensions.board[1],context);
      assert.ok(dimensions.pageWidth<=width && dimensions.width>=44 && dimensions.height>=44,context);
      assert.ok(dimensions.board[3]<=height,context);
      for (const marker of await page.locator(".ayo-player-marker").all()) {
        const box = await marker.boundingBox();
        assert.ok(box.x>=0 && box.x+box.width<=width && box.y+box.height<=height,JSON.stringify({context,box}));
      }
      const pits = page.locator(".ayo-row button");
      const enabled = page.locator(".ayo-row button:enabled");
      assert.equal(await pits.count(),12);
      assert.equal(await enabled.count(),6);
      const numbers = () => page.locator(".ayo-row button b").evaluateAll(nodes=>nodes.map(n=>Number(n.textContent)));
      await page.getByRole("button",{name:"Seat 1, house 4, 4 seeds",exact:true}).tap();
      assert.deepEqual(await page.evaluate(()=>window.actions),[3]);
      // An unacknowledged or rejected tap must never displace a seed.
      assert.deepEqual(await numbers(),first.pits);
      if (width===390) await page.evaluate(()=>{
        new MutationObserver(()=>{
          if (document.querySelector(".ayo-row .is-active")) window.sawReplay = true;
        }).observe(document.querySelector(".ayo-board"),{subtree:true,attributes:true,attributeFilter:["class"]});
      });
      await render(after);
      await page.locator(".ayo-player-marker.is-turn .ayo-player-name-line strong").filter({hasText:players[1].name}).waitFor();
      if (width===390) await page.waitForFunction(()=>window.sawReplay);
      await page.locator(".ayo-row .is-active").waitFor({state:"detached"});
      assert.deepEqual(await numbers(),[...after.pits.slice(6).reverse(), ...after.pits.slice(0,6)]);
      assert.equal(await enabled.count(),0);
      await render({...after,viewerPlayerId:"p1"});
      await enabled.first().waitFor();
      assert.equal(await enabled.count(),4);
      await page.getByRole("button",{name:"Seat 2, house 2, 1 seed",exact:true}).tap();
      assert.deepEqual(await page.evaluate(()=>window.actions),[3,7]);
      await render({...first,isSpectator:true,viewerPlayerId:null});
      await page.getByText("Spectating",{exact:true}).waitFor();
      assert.equal(await enabled.count(),0);
      await render(first,false);
      await page.getByText("Disconnected",{exact:true}).waitFor();
      assert.equal(await enabled.count(),0);
      if (width===320) {
        await render({...first,pits:[0,1,0,7,0,4,0,1,0,1,0,3]});
        await enabled.first().waitFor();
        assert.equal(await enabled.count(),2);
        assert.ok(await page.getByRole("button",{name:"Seat 1, house 6, 4 seeds"}).isDisabled());
      }
      const lobby = {...first,phase:"lobby",currentPlayerId:null,startedAt:null,actionLog:[]};
      await render(lobby);
      const start = page.getByRole("button",{name:"Start Ayo"});
      await start.waitFor();
      assert.equal(await page.getByRole("button",{name:"Add AI"}).count(),0);
      assert.ok(await start.isEnabled());
      await render({...lobby,players:[players[0],{...players[1],isConnected:false}]});
      await page.locator(".ayo-lobby .button-primary:disabled").waitFor();
      if (width===390) {
        const finished = {...first,phase:"finished",currentPlayerId:null,pits:Array(12).fill(0),
          players:players.map(p=>({...p,captured:24,result:"Draw"})),status:"Ayo ends level 24-24."};
        await render(finished);
        await page.locator(".halieus-results-podium").waitFor();
        assert.doesNotMatch(await page.locator(".halieus-results-card").innerText(),/winner|👑|1st|2nd/i);
        await render({...finished,winnerPlayerId:"p1",players:[{...players[0],captured:7,result:"Runner-up"},
          {...players[1],captured:0,result:"Winner"}],status:"Forfeit."});
        await page.locator(".halieus-results-podium .is-winner").waitFor();
        assert.equal(await page.locator(".halieus-results-podium article strong").first().textContent(),players[1].name);
      }
      assert.deepEqual(errors,[]);
      console.log("PASS Ayo real screen",width,height);
    } finally {await page.close();}
  }
} finally {
  await browser?.close();
  rmSync(temp,{recursive:true,force:true});
}
