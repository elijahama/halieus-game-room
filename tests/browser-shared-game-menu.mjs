import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
const root=resolve(import.meta.dirname,"..");
const main=readFileSync(resolve(root,"client/src/main.tsx"),"utf8");
const css=["index.css",...Array.from(main.matchAll(/import "\.\/styles\/([^"]+\.css)";/g),m=>"styles/"+m[1])].map(p=>readFileSync(resolve(root,"client/src",p),"utf8")).join("\n");
const bundle=await build({stdin:{contents:`
import React from "react";
import {createRoot} from "react-dom/client";
import {DisplaySettingsPanel} from "./client/src/platform/components/DisplaySettingsPanel";
const noop=()=>{};
createRoot(document.getElementById("root")).render(<div className="modal-backdrop game-menu-top-layer"><section className="game-menu-modal"><header className="modal-heading-row"><h2>Game menu</h2><button className="icon-button">×</button></header><button className="menu-action"><span>▶</span><span>Resume game</span></button><DisplaySettingsPanel darkMode={true} soundEnabled={true} onToggleDarkMode={noop} onToggleSound={()=>{window.soundChanged=true}} onToggleFullscreen={()=>{window.fullChanged=true}}/><button className="menu-action menu-action-danger"><span>■</span><span>End room</span></button></section></div>);
`,loader:"tsx",resolveDir:root},loader:{".svg":"dataurl",".png":"dataurl"},bundle:true,write:false,format:"iife",jsx:"automatic",define:{"import.meta.env.PROD":"false","import.meta.env.DEV":"false","import.meta.env.VITE_SERVER_URL":'""'},logLevel:"silent"});
const browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
try{
 for(const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1280,height:600},{width:1440,height:900}]){
  const page=await browser.newPage({viewport,reducedMotion:"reduce"});
  try{
   await page.route("http://hgr.test/**",r=>r.fulfill({contentType:"text/html",body:'<html data-theme="dark"><body><div id="root"></div></body></html>'}));
   await page.goto("http://hgr.test");await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.outputFiles[0].text});
   const details=page.locator(".halieus-advanced-appearance");await details.waitFor();
   assert.equal(await details.evaluate(e=>e.open),false);
   assert.equal(await page.locator(".halieus-logo-preset-grid button").count(),10);
   assert.equal(await page.locator(".halieus-logo-preset-grid button").first().isVisible(),false);
   await page.getByRole("button",{name:/Sound on/}).click();assert.equal(await page.evaluate(()=>window.soundChanged),true);
   await page.getByRole("button",{name:/Full screen/}).click();assert.equal(await page.evaluate(()=>window.fullChanged),true);
   await details.locator("summary").click();assert.equal(await details.evaluate(e=>e.open),true);
   await page.getByRole("group",{name:"Text size"}).getByRole("button",{name:"Large",exact:true}).click();
   assert.equal(await page.getByRole("group",{name:"Text size"}).getByRole("button",{name:"Large",exact:true}).getAttribute("aria-pressed"),"true");
   await page.getByRole("button",{name:/End room/}).scrollIntoViewIfNeeded();
   const m=await page.locator(".game-menu-modal").evaluate(e=>({rect:e.getBoundingClientRect().toJSON(),overflow:getComputedStyle(e).overflowY,wide:e.scrollWidth>e.clientWidth+2}));
   assert.equal(m.overflow,"auto");assert.equal(m.wide,false);assert.ok(m.rect.height<=viewport.height+1&&m.rect.left>=-1&&m.rect.right<=viewport.width+1);
   await details.locator("summary").click();assert.equal(await details.evaluate(e=>e.open),false);
   assert.ok(await page.getByRole("button",{name:/End room/}).isVisible());
  }finally{await page.close();}
 }
}finally{await browser.close();}
console.log("PASS shared game menu appearance disclosure and viewport geometry");
