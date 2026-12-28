import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {chromium} from "playwright";

const root=resolve(import.meta.dirname,"..");
const port=39615;
const url="http://127.0.0.1:"+port;
const working=await mkdtemp(join(tmpdir(),"hgr-library-layout-"));
const accountDir=join(working,"accounts");
const ownerFile=join(working,"OWNER SETUP CODE.txt");
const service=spawn(process.execPath,["dist/server/src/index.js"],{
  cwd:resolve(root,"server"),
  env:{...process.env,PORT:String(port),HALIEUS_BIND_HOST:"127.0.0.1",HALIEUS_DATA_DIR:working,ROOM_SAVE_PATH:join(working,"rooms.json"),MEGA_MONOPOLY_DATA_DIR:join(working,"boards"),SERVE_CLIENT:"true",HALIEUS_ACCOUNT_DATA_DIR:accountDir,HALIEUS_OWNER_BOOTSTRAP_FILE:ownerFile},
  windowsHide:true, stdio:["ignore","pipe","pipe"]});
let output="";
service.stdout.on("data",v=>output+=v.toString());
service.stderr.on("data",v=>output+=v.toString());
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
let browser;
async function api(path,{method="GET",body,cookie}={}){
  const response=await fetch(url+path,{method,headers:{
    ...(cookie?{Cookie:cookie}:{}),
    ...(body?{"Content-Type":"application/json"}:{})
  },body:body?JSON.stringify(body):undefined});
  return {status:response.status,json:await response.json(),cookie:response.headers.get("set-cookie")?.split(";")[0]};
}
async function openGames(page) {
  await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Games"&&b.getBoundingClientRect().width>0),{timeout:12000});
  const clicked=await page.evaluate(()=>{
    const visible=b=>{const rect=b.getBoundingClientRect(),computed=getComputedStyle(b);
      return rect.width>0&&rect.height>0&&computed.visibility!=="hidden"&&computed.display!=="none";};
    const button=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Games"&&visible(b));
    if(button){button.click();return true;}return false;
  });
  assert.equal(clicked,true,"Could not open Games via actual navigation");
  await page.locator('.view-games[data-game-layout]').waitFor({state:"visible",timeout:12000});
}
async function snapshot(page) {
  return await page.evaluate(()=>{
    const root=document.querySelector(".view-games");
    const groups=[...root.querySelectorAll(".halieus-game-category")];
    const buttons=[...root.querySelectorAll(".halieus-library-card")];
    const sizes=groups.map(g=>{
      const area=g.querySelector(":scope > div");
      const rect=area.getBoundingClientRect();
      const style=getComputedStyle(area);
      return {xOverflow:Math.max(0,area.scrollWidth-area.clientWidth),
        columns:style.gridTemplateColumns,autoFlow:style.gridAutoFlow,
        items:[...area.querySelectorAll(".halieus-library-card")].map(btn=>{
          const b=btn.getBoundingClientRect();
          const css=getComputedStyle(btn);
          return {height:b.height,width:b.width,left:b.left,top:b.top,right:b.right,overflow:Math.max(0,btn.scrollWidth-btn.clientWidth),minHeight:css.minHeight};
        }),
        right:rect.right};
    });
    return {layout:root.dataset.gameLayout,count:buttons.length,groups:groups.length,
      planned:root.querySelectorAll(".halieus-future-games article").length,
      games:buttons.map(b=>b.querySelector("strong")?.textContent?.trim()||"").sort(),
      controls:[...root.querySelectorAll(".halieus-game-layout-switch button")].map(b=>({
        name:b.textContent.trim(),pressed:b.getAttribute("aria-pressed"),height:b.getBoundingClientRect().height,
      })),
      screenOverflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth),
      sizes};
  });
}
try{
  let ready=false;
  for(let i=0;i<140;i++){
    if(service.exitCode!==null)throw Error("Game server exited: "+output);
    try{if((await fetch(url+"/health")).ok){ready=true;break;}}catch{}
    await sleep(180);
  }
  assert.ok(ready,"Isolated HGR service unavailable: "+output);
  const bootstrap=await readFile(ownerFile,"utf8");
  const code=bootstrap.match(/OWNER-[A-Z0-9-]+/)?.[0];
  assert.ok(code,"Missing owner setup fixture");
  const result=await api("/auth/setup-owner",{method:"POST",body:{
    bootstrapCode:code,username:"owner",displayName:"Game Library QA",password:"OwnerPassword123!"},
  });
  assert.equal(result.status,201,JSON.stringify(result.json));
  const session=result.cookie;
  assert.match(session,/^halieus_session=/);

  browser=await chromium.launch({headless:true});
  // Rotate a single session. A width-only overflow check misses a catalogue
  // entirely below the fold, or a card covered by fixed bottom navigation.
  {
    const ctx=await browser.newContext({viewport:{width:320,height:568},hasTouch:true,reducedMotion:"reduce"});
    await ctx.addCookies([{name:"halieus_session",value:session.slice("halieus_session=".length),
      domain:"127.0.0.1",path:"/",httpOnly:true,sameSite:"Lax"}]);
    await ctx.addInitScript(()=>sessionStorage.setItem("halieus-intro-seen-v4","1"));
    const page=await ctx.newPage();
    await page.goto(url,{waitUntil:"domcontentloaded"});
    await openGames(page);
    const sizes=[[320,568],[568,320],[320,520],[360,640],[640,360],[360,740],[740,360],
      [360,780],[780,360],[375,667],[667,375],[384,854],[854,384],[390,844],[844,390],
      [412,915],[915,412],[430,932],[600,960],[960,600],[768,1024],[1024,768],[1024,600],
      [820,1180],[1180,820],[912,1368],[1368,912],[1280,720],[1366,768],[1440,900],[1920,1080]];
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        // Let the existing header finish its transition after orientation changes.
        const bar=document.querySelector(".halieus-mobile-bar");
        const transitions=bar?.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition) ?? [];
        await Promise.allSettled(transitions.map(a=>a.finished));
      });
      const metrics=await page.evaluate(()=>{
        const toolbar=document.querySelector(".halieus-mobile-bar");
        if(toolbar?.offsetWidth){
          const title=toolbar.querySelector(".halieus-mobile-brand strong");
          const brand=title.closest("button").getBoundingClientRect();
          const actions=toolbar.querySelector(".halieus-mobile-actions").getBoundingClientRect();
          if(brand.right>actions.left || title.scrollWidth>title.clientWidth+1 ||
              title.scrollHeight>title.clientHeight+2 || title.getBoundingClientRect().right>actions.left ||
              actions.right>innerWidth+1) throw Error("Header collision at "+innerWidth);
          for(const button of toolbar.querySelectorAll("button")){
            if(button.offsetWidth && (button.offsetHeight<44 || button.offsetWidth<44))
              throw Error("Small toolbar target at "+innerWidth+" "+button.className);
          }
        }
        const games=document.querySelector(".view-games");
        const card=games.querySelector(".halieus-library-card");
        const label=card.querySelector("strong").getBoundingClientRect();
        const bar=document.querySelector(".halieus-mobile-nav")?.getBoundingClientRect();
        const floor=bar?.height ? bar.top : innerHeight;
        const top=card.getBoundingClientRect().top;
        const hit=document.elementFromPoint(label.x+label.width/2,label.y+label.height/2);
        const controls=document.querySelectorAll(".view-games .halieus-game-layout-switch button, .view-games .hgr-library-search-panel :is(button,input), .view-games > .button-outline, .halieus-mobile-account");
        const small=[...controls].filter(el=>el.offsetWidth&&(el.offsetHeight<44||el.offsetWidth<44));
        return {top:Math.round(top),bottom:Math.ceil(label.bottom),floor:Math.floor(floor),
          hit:card.contains(hit),undersized:small.map(el=>el.textContent.trim()),
          overflow:document.documentElement.scrollWidth-innerWidth};
      });
      const context=width+"x"+height+" "+JSON.stringify(metrics);
      assert.ok(metrics.bottom<=metrics.floor && metrics.floor-metrics.top>=44,context);
      assert.ok(metrics.hit,context);
      assert.deepEqual(metrics.undersized,[],context);
      assert.ok(metrics.overflow<=1,context);
      console.log("PASS game visible and tappable",context);
    }
    await ctx.close();
  }
  for(const width of [320,360,390,430,820,980,981,1440]){
    const ctx=await browser.newContext({viewport:{width,height:width<500?844:900}});
    await ctx.addCookies([{name:"halieus_session",value:session.slice("halieus_session=".length),
      domain:"127.0.0.1",path:"/",httpOnly:true,sameSite:"Lax"}]);
    await ctx.addInitScript(() => sessionStorage.setItem("halieus-intro-seen-v4","1"));
    const page=await ctx.newPage();
    await page.goto(url,{waitUntil:"domcontentloaded"});
    await openGames(page);
    const firstVisit=await snapshot(page);
    assert.equal(firstVisit.layout,width<=980?"gallery":"tiles","Adaptive library default at "+width);
    assert.deepEqual(firstVisit.controls.map(control=>control.pressed),width<=980?["false","false","true"]:["true","false","false"]);
    await page.getByRole("button",{name:"Tiles",exact:true}).click();
    await page.reload({waitUntil:"domcontentloaded"});
    await openGames(page);
    const tiles=await snapshot(page);
    assert.equal(tiles.layout,"tiles","Explicit Tiles preference survives reload");
    assert.equal(tiles.controls.length,3,"All three layouts should be available");
    assert.equal(tiles.controls[0].pressed,"true");
    assert.equal(tiles.controls[1].pressed,"false");
    assert.ok(tiles.count>=10,"Active game catalogue unexpectedly missing");
    assert.equal(tiles.groups,3,"Categories should remain intact");
    const search=page.getByRole("searchbox",{name:"Find a game"});
    await search.fill("mega");
    await page.getByText("1 game found").waitFor();
    const filteredTiles=await snapshot(page);
    assert.equal(filteredTiles.count,1,"Full Games view must apply its actual search query");
    assert.equal(filteredTiles.groups,1,"Search hides empty categories without hiding the catalogue");
    assert.equal(filteredTiles.planned,tiles.planned,"Search cannot change the nonplayable roadmap");
    await page.getByRole("button",{name:"Cards",exact:true}).click();
    await page.getByText("No matching games").waitFor();
    assert.equal((await snapshot(page)).count,0,"Search and category must combine in the real app");
    await page.getByRole("button",{name:"Show all games"}).click();
    await page.getByText(tiles.count+" games found").waitFor();
    assert.deepEqual((await snapshot(page)).games,tiles.games,"Clear search must restore every game");

    await page.locator(".halieus-game-layout-switch button").nth(1).click();
    await page.waitForFunction(()=>document.querySelector('.view-games')?.dataset.gameLayout==="list");
    const list=await snapshot(page);
    assert.equal(list.controls[1].pressed,"true");
    assert.deepEqual(list.games,tiles.games,"The toggle may not change game availability or ordering");
    assert.equal(list.groups,tiles.groups);
    assert.equal(list.planned,tiles.planned,"Roadmap remains unchanged in both views");
    if(width<=720){
      for(const shelf of tiles.sizes){
        assert.equal(shelf.autoFlow,"row","Portrait Tiles must be a two-column vertical grid");
        assert.ok(shelf.xOverflow<=6,"Portrait Tiles must not scroll sideways");
        if(shelf.items.length>=2){
          assert.ok(Math.abs(shelf.items[0].top-shelf.items[1].top)<=6,
            "Two portrait Tiles should share a row at "+width);
          assert.ok(shelf.items[0].height>=155,"Phone Tiles must retain legible full card height");
        }
      }
    }
    assert.ok(list.screenOverflow<=10,"List causes viewport x-overflow "+width+": "+JSON.stringify(list));
    for(const group of list.sizes) {
      assert.equal(group.autoFlow,"row","List must disable horizontal shelf flow at "+width);
      assert.ok(group.xOverflow<=6,"List shelf still scrolls sideways at "+width+": "+JSON.stringify(group));
      for(const card of group.items) {
        assert.ok(card.height>=74,"Game row too small to touch "+width+": "+JSON.stringify(card));
        assert.ok(card.overflow<=5,"Game row clips content at "+width+": "+JSON.stringify(card));
      }
    }
    assert.equal(await page.evaluate(()=>localStorage.getItem("halieus-game-library-layout-v1")),"list");
    await page.locator(".halieus-library-card").first().click();
    await page.locator(".halieus-create-modal").waitFor({state:"visible",timeout:8000});
    await page.reload({waitUntil:"domcontentloaded"});
    await openGames(page);
    assert.equal((await snapshot(page)).layout,"list","List preference must survive reload at "+width);
    await page.locator(".halieus-game-layout-switch button").nth(0).click();
    assert.equal((await snapshot(page)).layout,"tiles","Switching back to Tiles must work");
    assert.equal(await page.evaluate(()=>localStorage.getItem("halieus-game-library-layout-v1")),"tiles");
    await page.locator(".halieus-game-layout-switch button").nth(2).click();
    await page.waitForFunction(()=>document.querySelector(".view-games")?.dataset.gameLayout==="gallery");
    const gallery=await snapshot(page);
    assert.equal(gallery.controls.length,3,"All three display modes remain available");
    await search.fill("poker");
    await page.getByText("1 game found").waitFor();
    const filteredGallery=await snapshot(page);
    assert.equal(filteredGallery.layout,"gallery","Gallery layout persists during filtering");
    assert.equal(filteredGallery.count,1,"Gallery filters actual game cards");
    assert.equal(filteredGallery.screenOverflow<=10,true,"Filtered Gallery must not overflow at "+width);
    await page.getByRole("button",{name:"Clear filters"}).click();
    await page.getByText(tiles.count+" games found").waitFor();
    assert.equal(gallery.controls[2].pressed,"true","Gallery button announces its selected state");
    assert.deepEqual(gallery.games,tiles.games,"Gallery must use precisely the existing game catalogue");
    assert.equal(gallery.groups,tiles.groups,"Gallery preserves game categories");
    assert.equal(gallery.planned,tiles.planned,"Gallery leaves the future-game roadmap untouched");
    assert.equal(await page.locator(".halieus-future-games button").count(),0,"Gallery cannot activate unfinished future games");
    assert.ok(gallery.screenOverflow<=10,"Gallery viewport x-overflow at "+width+": "+gallery.screenOverflow);
    for(const group of gallery.sizes) {
      assert.equal(group.autoFlow,"row","Gallery must use a proper non-scrolling grid at "+width);
      assert.ok(group.xOverflow<=6,"Gallery category must not scroll sideways at "+width);
      for(const card of group.items) {
        assert.ok(card.height>=160,"Gallery card too short or collapsed at "+width);
        assert.ok(card.width>=100,"Gallery card too narrow at "+width);
        assert.ok(card.overflow<=5,"Gallery card clips text at "+width);
      }
      if(width<=520 && group.items.length>=2){
        assert.ok(Math.abs(group.items[0].top-group.items[1].top)<=6,
          "Gallery should show two posters per row on phones at "+width);
      }
    }
    assert.equal(await page.evaluate(()=>localStorage.getItem("halieus-game-library-layout-v1")),"gallery");
    await page.reload({waitUntil:"domcontentloaded"});
    await openGames(page);
    assert.equal((await snapshot(page)).layout,"gallery","Gallery preference survives reload at "+width);
    await page.locator(".halieus-library-card").first().click();
    await page.locator(".halieus-create-modal").waitFor({state:"visible",timeout:8000});
    await page.reload({waitUntil:"domcontentloaded"});
    await openGames(page);
    await page.locator(".halieus-game-layout-switch button").nth(0).click();
    assert.equal((await snapshot(page)).layout,"tiles","Existing Tiles remains restorable from Gallery");
    assert.equal(await page.evaluate(()=>localStorage.getItem("halieus-game-library-layout-v1")),"tiles");
    console.log("PASS HGR Gallery "+width+"px: tiles/list/gallery, 3 categories, "+tiles.count+" games, 2-column phone posters, no overflow, persistent preference, room creation");
    await ctx.close();
  }
}finally{
  await browser?.close();
  service.kill("SIGTERM");
  await sleep(180);
  await rm(working,{recursive:true,force:true});
}
