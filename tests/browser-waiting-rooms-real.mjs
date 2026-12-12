import assert from "node:assert/strict";
import {existsSync,mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {build} from "esbuild";
import {chromium} from "playwright";

const root = resolve(import.meta.dirname,".."), temp = mkdtempSync(join(tmpdir(),"hgr-waiting-"));
const rooms = [
  ["ayo","Ayo",2], ["word-board","Word Board",4], ["cheat","Cheat",6], ["dominoes","Dominoes",4],
  ["word-game","Word Game",1], ["password","Password",8], ["anagrams-race","Anagrams Race",8],
  ["tic-tac-toe","Tic-Tac-Toe",2]
];
const viewports = [[320,568],[390,844],[780,360],[800,1280],[1024,640],[1440,900],[1024,640,1.5]];
let browser;
try {
  const bundle = join(temp,"waiting.js");
  await build({entryPoints:[join(root,"tests/fixtures/waiting-rooms-real.tsx")],bundle:true,platform:"browser",format:"iife",jsx:"automatic",outfile:bundle,
    define:{"import.meta.env":"{}","process.env.NODE_ENV":'"production"'},
    loader:{".svg":"dataurl",".png":"dataurl",".webp":"dataurl",".woff2":"dataurl"},logLevel:"silent"});
  const main = readFileSync(join(root,"client/src/main.tsx"),"utf8");
  const css = [...main.matchAll(/import "\.\/([^"]+\.css)";/g)]
    .map(m=>resolve(root,"client/src",m[1])).filter(existsSync).map(p=>readFileSync(p,"utf8")).join("\n");
  browser = await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
  for (const [width,height,scale=1] of viewports) {
    const page = await browser.newPage({viewport:{width,height}, hasTouch:true, reducedMotion:"reduce"});
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
    try {
      await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:'<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>'}));
      await page.route("**/accounts/word-game/leaderboard",route=>route.fulfill({json:{ok:true,leaderboard:{stats:{},today:[],friends:[]}}}));
      await page.goto("http://localhost/fixture");
      await page.addStyleTag({path:join(temp,"waiting.css")});
      await page.addStyleTag({content:css});
      // A viewport-locked shell must leave the waiting room itself scrollable.
      await page.addStyleTag({content:`html,body,#root{height:100%;overflow:hidden!important}html{font-size:${scale*100}%!important}`});
      await page.addScriptTag({path:bundle});
      for (const [game,title,count] of rooms) {
        const preview = game==="tic-tac-toe";
        await page.evaluate(args=>window.showLobby(...args),[game,title,count]);
        const shell = preview ? page.getByRole("dialog") : page.locator("main");
        await shell.waitFor();
        await page.waitForFunction(title=>document.querySelector("main h1, [role=dialog] h2")?.textContent===title,title);
        const action = preview ? page.getByRole("button",{name:"Back to games"}) : shell.getByRole("button",{name:/^Start /});
        await action.waitFor();
        const info = await shell.evaluate(el=>({
          overflow:getComputedStyle(el).overflowY, clientHeight:el.clientHeight, scrollHeight:el.scrollHeight,
          width:el.clientWidth,scrollWidth:el.scrollWidth,
          position:getComputedStyle(el).position
        }));
        const detail = JSON.stringify({game,width,height,scale,info});
        assert.equal(info.overflow,"auto",detail);
        assert.ok(info.clientHeight<=height+1 && info.scrollWidth<=info.width+1,detail);
        if (height<=360 && !preview && count>1) assert.ok(info.scrollHeight>info.clientHeight,detail);
        if(process.env.HGR_SCREENSHOTS && width===320) await page.screenshot({path:join(process.env.HGR_SCREENSHOTS,`waiting-${game}-${width}.png`)});
        await shell.evaluate(el=>el.scrollTop=el.scrollHeight);
        if (preview) {
          const generate = page.getByRole("button",{name:"Generate pairing code"});
          await generate.scrollIntoViewIfNeeded();
          const buttonBox = await generate.boundingBox();
          assert.ok(buttonBox && buttonBox.y>=-1 && buttonBox.y+buttonBox.height<=height+1,detail);
          for (const size of [3,4,5]) {
            const button = page.getByRole("button",{name:`${size}×${size}`});
            await button.tap();
            assert.equal(await button.getAttribute("aria-pressed"),"true",detail);
          }
        } else if (count>1) {
          const last = shell.getByText("Longname Player "+count,{exact:true});
          await last.scrollIntoViewIfNeeded();
          const bounds = await last.boundingBox();
          assert.ok(bounds && bounds.x>=-1 && bounds.x+bounds.width<=width+1 && bounds.y>=-1 && bounds.y+bounds.height<=height+1,detail+JSON.stringify(bounds));
        }
        await action.tap();
        assert.equal(await page.evaluate(()=>window.started.at(-1)),game,detail);
        assert.equal(await page.evaluate(()=>document.querySelector("#root").scrollTop),0,detail);
      }
      assert.deepEqual(errors,[]);
      console.log(`PASS ${rooms.length} waiting rooms and preview controls at ${width}×${height}, text ${scale*100}%`);
    } finally {await page.close();}
  }
} finally {
  await browser?.close();
  rmSync(temp,{recursive:true,force:true});
}
