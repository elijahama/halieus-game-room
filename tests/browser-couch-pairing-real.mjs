import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const root=resolve(import.meta.dirname,".."),data=await mkdtemp(join(tmpdir(),"hgr-couch-browser-"));
const port=await new Promise((ok,fail)=>{const s=createServer();s.once("error",fail);s.listen(0,"127.0.0.1",()=>{const n=s.address().port;s.close(()=>ok(n));});});
const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,["--import","tsx",resolve(root,"server/src/index.ts")],{cwd:resolve(root,"server"),env:{...process.env,PORT:String(port),HALIEUS_DATA_DIR:data,HALIEUS_ACCOUNT_DATA_DIR:resolve(data,"accounts"),MEGA_MONOPOLY_DATA_DIR:resolve(data,"mega-board"),ROOM_SAVE_PATH:resolve(data,"rooms.json"),HALIEUS_OWNER_BOOTSTRAP_FILE:join(data,"bootstrap.txt"),HGR_COUCH_COOP_PILOT:"1",HGR_TIC_TAC_TOE_COUCH_DEV:"1"},windowsHide:true,stdio:"pipe"});
let output="",browser;child.stdout.on("data",d=>output+=d);child.stderr.on("data",d=>output+=d);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function post(path,body,cookie){
 const response=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json",...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 const result=await response.json();assert.ok(response.ok,JSON.stringify(result));
 return {result,cookie:response.headers.get("set-cookie")?.split(";")[0]};
}
try{
 let ready=false;for(let i=0;i<150;i++){if(child.exitCode!==null)assert.fail(output);try{if((await fetch(base+"/health")).ok){ready=true;break;}}catch{}await wait(100);}
 assert.ok(ready,output);
 const bootstrap=(await readFile(join(data,"bootstrap.txt"),"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
 const host=await post("/auth/setup-owner",{bootstrapCode:bootstrap,username:"browserhost",displayName:"Browser Host",password:"isolated-browser-test-password"});
 const invite=await post("/admin/invites",{label:"Browser guest"},host.cookie);
 const guest=await post("/auth/redeem-invite",{inviteCode:invite.result.code,username:"browserguest",displayName:"Browser Guest",password:"isolated-browser-test-password"});
 const bundled=await build({entryPoints:[resolve(root,"tests/fixtures/couch-pairing-real.tsx")],bundle:true,jsx:"automatic",platform:"browser",format:"iife",write:false,loader:{".svg":"dataurl",".png":"dataurl"},define:{"import.meta.env":"{}","process.env.NODE_ENV":'"production"'},logLevel:"silent"});
 const main=await readFile(resolve(root,"client/src/main.tsx"),"utf8");
 const css=(await Promise.all(["index.css",...Array.from(main.matchAll(/import "\.\/styles\/([^"]+\.css)";/g),m=>"styles/"+m[1])].map(p=>readFile(resolve(root,"client/src",p),"utf8")))).join("\n");
 browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
 const errors=[];
 async function pageFor(account,viewport){
  const context=await browser.newContext({viewport});
  const sep=account.cookie.indexOf("=");
  await context.addCookies([{name:account.cookie.slice(0,sep),value:account.cookie.slice(sep+1),url:base,httpOnly:true}]);
  const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
  await page.route(base+"/__couch_fixture**",route=>route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/__couch_css"><div id="fixture"></div><script src="/__couch_bundle"></script>'}));
  await page.route(base+"/__couch_bundle",route=>route.fulfill({contentType:"text/javascript",body:bundled.outputFiles[0].text}));
  await page.route(base+"/__couch_css",route=>route.fulfill({contentType:"text/css",body:css}));
  return {context,page,url:base+"/__couch_fixture?account="+encodeURIComponent(account.result.account.id)};
 }
 const primary=await pageFor(host,{width:1440,height:900}),mobile=await pageFor(guest,{width:390,height:844});
 const preview=primary.page,phone=mobile.page;
 await preview.setViewportSize({width:320,height:568});
 await preview.goto(primary.url+"&game=tic-tac-toe");
 const sizeButton=n=>preview.getByRole("button",{name:n+"×"+n});
 await sizeButton(5).click();
 await preview.getByRole("button",{name:"Generate pairing code"}).click();
 const pairingLabel=preview.locator("strong").filter({hasText:/^[A-F0-9]{5}-[A-F0-9]{5}$/});
 const invitation=(await pairingLabel.innerText()).trim();
 await preview.getByRole("img",{name:/Scan to open/}).waitFor();
 assert.ok(await sizeButton(3).isDisabled(),"Cannot change the board after generating an invitation");
 await preview.reload();
 await pairingLabel.waitFor();
 assert.equal(await sizeButton(5).getAttribute("aria-pressed"),"true","Saved invitation keeps the actual board size");
 await phone.goto(mobile.url+"&game=tic-tac-toe#couch-ttt="+invitation.replace("-",""));
 assert.equal(await phone.getByLabel("Pairing code").inputValue(),invitation);
 await phone.getByRole("button",{name:"Request account link"}).click();
 await phone.getByText("Awaiting host approval",{exact:true}).waitFor();
 await preview.getByRole("button",{name:"Check for player"}).click();
 await preview.getByText("Browser Guest",{exact:true}).waitFor({timeout:15000});
 await preview.getByRole("button",{name:"Approve and enter lobby"}).click();
 await preview.getByRole("button",{name:"Start match"}).click();
 const tttBoard=preview.getByRole("grid",{name:"Tic-Tac-Toe board"});
 await tttBoard.waitFor();
 assert.equal(await tttBoard.getByRole("button").count(),25);
 const square=(row,col,mark="empty")=>tttBoard.getByRole("button",{name:"Row "+row+", column "+col+", "+mark,exact:true});
 await square(1,1).click();await square(1,1,"X").waitFor();
 await preview.reload();
 await square(1,1,"X").waitFor();
 assert.ok(await square(1,1,"X").isDisabled());
 for(const [width,height] of [[320,568],[844,390],[820,1180]]){
  await preview.setViewportSize({width,height});
  if(width===820)await preview.evaluate(()=>{
   document.documentElement.dataset.theme="dark";
   document.documentElement.style.fontSize="125%";
  });
  const geometry=await tttBoard.evaluate(grid=>{
    const buttons=[...grid.querySelectorAll("button")].map(b=>b.getBoundingClientRect());
    const dialog=grid.closest('[role="dialog"]');
    const surface=getComputedStyle(dialog).backgroundColor,rect=grid.getBoundingClientRect();
    return {surface,fullyVisible:rect.top>=0&&rect.bottom<=innerHeight+1,min:Math.min(...buttons.map(b=>Math.min(b.width,b.height))),overflow:dialog.scrollWidth-dialog.clientWidth,
      outside:buttons.some(b=>b.left<0||b.right>innerWidth+1),scrollable:dialog.scrollHeight<=dialog.clientHeight+1||getComputedStyle(dialog).overflowY==="auto"};
  });
  assert.notEqual(geometry.surface,"rgba(0, 0, 0, 0)","Board must have its own readable surface");
  assert.ok(geometry.fullyVisible,width+"px board cropped");
  assert.ok(geometry.min>=44&&geometry.overflow<=1&&!geometry.outside&&geometry.scrollable,width+" "+JSON.stringify(geometry));
  if(process.env.HGR_COUCH_SCREENSHOTS)await preview.screenshot({path:join(process.env.HGR_COUCH_SCREENSHOTS,"ttt-"+width+"x"+height+".png")});
 }
 for(let i=1;i<=4;i++){await square(2,i).click();await square(1,i+1).click();}
 await preview.getByText("Browser Host wins",{exact:true}).waitFor();
 await preview.getByRole("button",{name:"Play again"}).click();
 await preview.getByText("Browser Guest's turn · O",{exact:true}).waitFor();
 await phone.getByRole("button",{name:"Withdraw account consent"}).click();
 await preview.getByText("Pairing ended",{exact:true}).waitFor();
 assert.equal(await tttBoard.getByRole("button",{disabled:false}).count(),0);
 assert.equal(await preview.getByRole("button",{name:"Play again"}).count(),0);
 console.log("PASS authenticated Tic-Tac-Toe 5×5 invitation, host reload, screen fit, win, alternating rematch and withdrawal");
 await preview.setViewportSize({width:1440,height:900});
 await primary.page.goto(primary.url);
 await primary.page.getByRole("button",{name:"Generate pairing code"}).click({timeout:15000});
 const codeLabel=primary.page.locator("strong").filter({hasText:/^[A-F0-9]{5}-[A-F0-9]{5}$/});
 await codeLabel.waitFor();
 const formatted=(await codeLabel.innerText()).trim(),code=formatted.replace("-","");
 await primary.page.getByRole("img",{name:"Scan to open the Couch Co-op account-link screen"}).waitFor();
 await mobile.page.goto(mobile.url+"#couch="+code);
 const input=mobile.page.getByLabel("Pairing code");await input.waitFor({timeout:15000});assert.equal(await input.inputValue(),formatted);
 await mobile.page.getByRole("button",{name:"Request account link"}).click();
 await mobile.page.getByText("Awaiting host approval",{exact:true}).waitFor();
 await primary.page.getByText("Browser Guest",{exact:true}).waitFor({timeout:15000});
 await primary.page.getByRole("button",{name:"Approve and enter lobby"}).click();
 await primary.page.getByRole("button",{name:"Start match"}).waitFor();
 await primary.page.getByText("Browser Host",{exact:true}).waitFor();
 await primary.page.getByText("Browser Guest",{exact:true}).waitFor();
 await mobile.page.getByText("Account linked",{exact:true}).waitFor({timeout:15000});
 for(const p of [primary.page,mobile.page]){
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"no horizontal viewport overflow");
 }
 await primary.page.getByRole("button",{name:"Start match"}).click();
 const board=primary.page.getByRole("grid",{name:"Connect Four board"});
 await board.waitFor();
 for(const [index,column] of [1,2,1,2,1,2,1].entries()){
  await board.getByRole("button",{name:"Column "+column,exact:true}).first().click();
  if(index<6)await primary.page.waitForFunction(n=>document.querySelectorAll(".connect-four-cell span.is-red,.connect-four-cell span.is-yellow").length===n,index+1);
 }
 await primary.page.getByText("Browser Host wins the series",{exact:true}).waitFor();
 await primary.page.getByRole("button",{name:/Play another series/}).waitFor();
 await mobile.page.reload();
 await mobile.page.getByText("Account linked",{exact:true}).waitFor({timeout:15000});
 await mobile.page.getByRole("button",{name:"Withdraw account consent"}).click();
 await mobile.page.getByText("Consent withdrawn",{exact:true}).waitFor();
 await primary.page.getByText(/Pairing ended/).waitFor();
 assert.equal(await primary.page.getByRole("button",{name:/Play another series/}).count(),0);
 await primary.page.getByText("Browser Host wins the series",{exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log("PASS actual Couch pairing panel: desktop + phone viewport, real accounts/socket, QR generation, link prefill, approval, actual game, completed result, reload and withdrawal");
}finally{
 await browser?.close();
 if(child.exitCode===null){child.kill();await Promise.race([new Promise(r=>child.once("exit",r)),wait(2000)]);}
 await rm(data,{recursive:true,force:true,maxRetries:4,retryDelay:100});
}
