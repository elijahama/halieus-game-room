import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import { createInitialGameState } from "../shared/games/mega-board/game-state.ts";

const state = createInitialGameState("BAL001", ["Ada","Ben","Cy"].map(name => ({name,id:name})));
Object.assign(state,{phase:"playing",turnPhase:"roll",currentPlayerIndex:0});
state.players.forEach(p=>{p.cash=100;});
const css=await readFile(new URL("../client/src/index.css",import.meta.url),"utf8");
const bundle=await build({bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"',"import.meta.env":"{}"},
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {useState} from "react";
    import {TradePanel} from "./client/src/games/mega-board/components/TradePanel";
    import {emptyTradeDraft} from "./client/src/games/mega-board/types/trade";
    function Test(){
      const [draft,setDraft]=useState(emptyTradeDraft(["Ben","Cy"]));
      return <TradePanel playerId="Ada" theme={{}} gameState={window.match} tradeDraft={draft}
        onDraftChange={setDraft} onPropose={()=>window.proposal=draft}/>;
    }
    createRoot(document.getElementById("root")).render(<Test/>);
  `}});
const browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
try {
  for(const width of [320,820,1440]){
    const page=await browser.newPage({viewport:{width,height:850}});
    page.setDefaultTimeout(4000);
    await page.setContent('<main id="root"></main>');
    await page.addStyleTag({content:css});
    await page.evaluate(value=>window.match=value,state);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const editors=page.locator(".mega-trade-party-editor");
    const cash=(i,j)=>editors.nth(i).locator('input[type="number"]').nth(j);
    const submit=page.locator(".mega-trade-submit button");
    await cash(0,0).fill("60");
    await cash(0,1).fill("50");
    await cash(1,0).fill("40");
    assert.ok(await submit.isDisabled());
    assert.match(await editors.first().locator("output").textContent(),/Reduce payments by £10/);
    assert.equal(await page.evaluate(()=>window.proposal),undefined);
    await cash(0,1).fill("40");
    assert.ok(await submit.isEnabled());
    assert.deepEqual(await page.locator(".trade-balance strong").allTextContents(),["After deal £40","After deal £120","After deal £140"]);
    assert.ok(await page.locator(".trade-balance").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)));
    await submit.click();
    assert.deepEqual(await page.evaluate(()=>window.proposal.cashTransfers),{"Ada->Ben":60,"Ada->Cy":40,"Ben->Ada":40});
    console.log("PASS",width,"three-way preview, shortfall, correction and original payment directions");
    await page.close();
  }
} finally {await browser.close();}
