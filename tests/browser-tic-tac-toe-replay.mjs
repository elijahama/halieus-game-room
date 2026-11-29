import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {build} from "esbuild";
import {chromium} from "playwright";
const root=resolve(import.meta.dirname,"..");
const bundle=await build({entryPoints:[resolve(root,"tests/fixtures/tic-tac-toe-replay.tsx")],bundle:true,jsx:"automatic",platform:"browser",format:"iife",write:false});
const css=await readFile(resolve(root,"client/src/platform/accounts/game-history.css"),"utf8");
const server=createServer((req,res)=>{
 const path=new URL(req.url,"http://localhost").pathname;
 if(path==="/bundle.js"){res.setHeader("Content-Type","application/javascript");return res.end(bundle.outputFiles[0].text);}
 res.setHeader("Content-Type","text/html");res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px}'+css+'</style><div id="fixture"></div><script src="/bundle.js"></script>');
});
await new Promise(done=>server.listen(0,"127.0.0.1",done));
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
 for(const width of [320,390,820,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  for(const size of [3,4,5]){
   await page.goto("http://127.0.0.1:"+server.address().port+"/?size="+size);
   const board=page.getByRole("grid",{name:"Recorded board"});
   await board.waitFor();
   assert.equal(await board.getByRole("gridcell").count(),size*size);
   assert.match(await page.getByRole("status").innerText(),/Move 0 of/);
   await page.getByRole("button",{name:"Next move"}).click();
   assert.equal(await board.getByRole("gridcell",{name:"Row 1, column 1, X"}).count(),1);
   await page.getByRole("button",{name:"Last",exact:true}).click();
   assert.match(await page.getByRole("status").innerText(),/X wins/);
   await page.getByRole("button",{name:"Previous move"}).click();
   assert.doesNotMatch(await page.getByRole("status").innerText(),/wins/);
   await page.getByRole("button",{name:"First",exact:true}).click();
   assert.match(await page.getByRole("status").innerText(),/Move 0 of/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+"px "+size+"x"+size+" overflow");
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log("PASS actual Tic-Tac-Toe replay: 3 formats, 4 viewport widths, previous/next/first/last and winning state");
}finally{await browser?.close();await new Promise(done=>server.close(done));}
