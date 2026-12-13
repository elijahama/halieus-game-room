import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import { chromium } from "playwright";
const root=resolve(import.meta.dirname,"..");
const dir=mkdtempSync(join(tmpdir(),"hgr-account-workspace-"));
let browser;
try {
  const bundle=join(dir,"account.js");
  await build({ entryPoints:[join(root,"tests/fixtures/account-workspace.tsx")],
    bundle:true,platform:"browser",format:"iife",outfile:bundle,jsx:"automatic",logLevel:"silent",
    loader:{".svg":"dataurl",".png":"dataurl",".webp":"dataurl",".jpg":"dataurl",".jpeg":"dataurl"},
    define:{"process.env.NODE_ENV":'"production"',"import.meta.env.VITE_SERVER_URL":'""'} });
  browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
  for(const [width,role] of [[320,"owner"],[820,"owner"],[320,"admin"],[390,"owner"],[820,"admin"],[1280,"owner"],[390,"player"]]){
    const page=await browser.newPage({viewport:{width,height:850}});
    page.setDefaultTimeout(7000);
    const player={id:"qa-player",role:"player",status:"active",username:"test-user",displayName:"Test User",
      avatar:"TU",playerColor:"#2563eb",createdAt:1793270000000,lastLoginAt:null,disabledFeatures:[]};
    let invite;
    const errors=[];
    page.on("pageerror",x=>errors.push(x.message));
    await page.route("http://account.test/**", route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==="/admin/accounts/qa-player/access"){
        player.disabledFeatures=route.request().postDataJSON().disabledFeatures;
        return route.fulfill({json:{ok:true,disabledFeatures:player.disabledFeatures}});
      }
      if(path==="/admin/invites"){
        invite=route.request().postDataJSON();
        return route.fulfill({json:{ok:true,code:"TEST-ONLY"}});
      }
      if(path==="/admin/snapshot")return route.fulfill({json:{ok:true,accounts:[player],invites:[],onlineAccountIds:[],accessRequests:[],audit:[]}});
      if(path==="/admin/rooms/status")return route.fulfill({json:{ok:true,activeRooms:0}});
      if(path==="/admin/feedback"||path==="/feedback/mine")return route.fulfill({json:{ok:true,feedback:[]}});
      if(path==="/accounts/me/stats")return route.fulfill({json:{ok:true,stats:null}});
      if(path.startsWith("/accounts/push/"))return route.fulfill({json:{ok:true,enabled:false,available:false,topics:[]}});
      if(path!=="/")return route.fulfill({json:{ok:true}});
      return route.fulfill({contentType:"text/html",body:'<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="root"></main></body></html>'});
    });
    await page.goto("http://account.test/?role="+role);
    await page.addStyleTag({path:join(root,"client/src/index.css")});
    await page.addStyleTag({path:join(root,"client/src/styles/hgr-theme.css")});
    await page.addStyleTag({path:join(root,"client/src/styles/hgr-4.5.1.css")});
    await page.addStyleTag({path:bundle.replace(/\.js$/,".css")});
    await page.addStyleTag({path:join(root,"client/src/styles/hgr-account-workspace.css")});
    await page.addScriptTag({path:bundle});
    const dialog=page.getByRole("dialog",{name:"Halieus account"});
    await dialog.waitFor();
    const personal=dialog.getByRole("tablist",{name:"Personal account sections"});
    assert.equal(await personal.getByRole("tab").count(),5,"Exactly five personal sections");
    assert.equal(await personal.getByRole("tab",{name:/Profile/}).getAttribute("aria-selected"),"true");
    assert.equal(await dialog.getByRole("heading",{name:"Your Halieus identity"}).count(),1);
    await personal.getByRole("tab",{name:/Appearance/}).click();
    await dialog.getByRole("heading",{name:"Appearance"}).first().waitFor();
    assert.equal(await dialog.getByRole("heading",{name:"Your Halieus identity"}).count(),0,"Profile form hidden on another section");
    await personal.getByRole("tab",{name:/Notifications/}).click();
    await dialog.getByRole("heading",{name:"Notifications"}).first().waitFor();
    await personal.getByRole("tab",{name:/Feedback/}).click();
    await dialog.getByRole("heading",{name:"Send feedback"}).waitFor();
    assert.equal(await dialog.getByLabel("Game development status").count(),0);
    if(role === "player"){
      assert.equal(await dialog.getByRole("button",{name:"Owner settings"}).count(),0);
      assert.equal(await page.getByText("QA evidence").count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log("PASS normal account has no QA or owner controls");
      continue;
    }
    await dialog.getByRole("button",{name:"Owner settings"}).click();
    await dialog.getByRole("heading",{name:"Administration"}).waitFor();
    const qa=dialog.getByLabel("Game development status");
    await qa.waitFor();
    assert.equal(await qa.getByRole("article").count(),15);
    const ayo=qa.getByRole("article").filter({hasText:"Ayo"});
    assert.match(await ayo.innerText(),/Needs repair/i);
    assert.equal(await ayo.getByText(/#112/).isVisible(),false);
    await ayo.locator("summary").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await ayo.locator("summary").evaluate(el => el.matches(":focus-visible") &&
      getComputedStyle(el).outlineStyle === "solid" && parseFloat(getComputedStyle(el).outlineWidth) >= 2),
      "Keyboard users can see the focused QA control");
    await page.keyboard.press("Enter");
    await ayo.getByText(/#112/).waitFor();
    assert.match(await ayo.innerText(),/Seed conservation/);
    assert.equal(await qa.locator("details[open]").count(),1);
    assert.ok(await qa.evaluate(el=>[...el.querySelectorAll("article"),el].every(node=>
      node.scrollWidth <= node.clientWidth+1 && node.getBoundingClientRect().right <= innerWidth+1)),
      "Expanded QA cards must fit "+width);
    await ayo.locator("summary").click();
    const ownerNav=dialog.getByRole("navigation",{name:"Owner control panel sections"});
    assert.equal(await ownerNav.getByRole("button").count(),7,"Owner routes remain available");
    assert.equal(await ownerNav.evaluate(el=>getComputedStyle(el).overflowX),"auto",
      "Owner navigation must be horizontally swipeable, not seven oversized grid rows");
    await ownerNav.getByRole("button",{name:/Players/}).click();
    const row=dialog.locator(".account-player-admin-row");
    await row.waitFor();
    const access=dialog.locator(".hgr-player-access");
    if(role==="owner"){
      await row.locator("summary").press("Enter");
      const contained=async()=>assert.ok(await access.evaluate(el=>[el,...el.querySelectorAll("button")].every(b=>{
        const rect=b.getBoundingClientRect();
        return rect.left>=-1 && rect.right<=innerWidth+1 && b.scrollWidth<=b.clientWidth+1 && rect.height>=43.9;
      })),"Player access layout at "+width);
      await contained();
      await row.getByRole("button",{name:"Watch only"}).click();
      const control=name=>row.getByRole("switch",{name,exact:true});
      assert.equal(await control("Join rooms").getAttribute("aria-checked"),"false");
      assert.equal(await control("Spectate games").getAttribute("aria-checked"),"true");
      await control("Poker").press("Space");
      await row.getByRole("button",{name:"Save access"}).click();
      await row.getByText("Access saved.").waitFor();
      assert.ok(player.disabledFeatures.includes("poker") && player.disabledFeatures.includes("host"));
      await row.getByRole("button",{name:"Full access"}).click();
      await row.getByRole("button",{name:"Discard changes"}).click();
      assert.equal(await control("Poker").getAttribute("aria-checked"),"false");
      await ownerNav.getByRole("button",{name:/Invites/}).click();
      await access.locator("summary").click();
      await contained();
      await access.getByRole("button",{name:"Play only"}).click();
      await access.getByRole("switch",{name:"WHOT",exact:true}).click();
      await dialog.getByRole("button",{name:"Generate single-use invite"}).click();
      await dialog.getByText("Starting access · Full").waitFor();
      assert.ok(invite.disabledFeatures.includes("whot") && invite.disabledFeatures.includes("friends"));
      assert.ok(!invite.disabledFeatures.includes("join"));
    }else assert.equal(await access.count(),0);
    await ownerNav.getByRole("button",{name:/Rooms/}).click();
    await dialog.getByRole("heading",{name:"Rooms",exact:true}).waitFor();
    await dialog.getByRole("button",{name:"My settings"}).click();
    await personal.getByRole("tab",{name:/Profile/}).click();
    await dialog.getByRole("heading",{name:"Your Halieus identity"}).waitFor();
    const sizes=await page.evaluate(()=>({
      pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
      accountWidth:document.querySelector(".account-panel").getBoundingClientRect().width,
      scroll: getComputedStyle(document.querySelector(".account-panel-scroll")).overflowY,
      focusedTab: document.querySelector(".hgr-account-personal-nav button.is-active")?.textContent,
    }));
    assert.equal(sizes.pageOverflow,false,"No body-level horizontal overflow");
    assert(sizes.accountWidth<=width+1,"Account modal fits viewport");
    assert.equal(sizes.scroll,"auto","One scroll owner remains");
    assert.deepEqual(errors,[],"No React runtime errors");
    console.log("PASS account workspace at "+width+"px: profile, appearance, notifications, feedback, owner tabs, room actions and bounded viewport");
    await page.close();
  }
} finally {await browser?.close();rmSync(dir,{recursive:true,force:true});}
