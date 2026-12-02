import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {chromium} from "playwright";
const root=resolve(import.meta.dirname,"..");
const main=readFileSync(resolve(root,"client/src/main.tsx"),"utf8");
const css=[...main.matchAll(/import "\.\/([^"]+\.css)";/g)].map(m=>resolve(root,"client/src",m[1])).filter(existsSync).map(p=>readFileSync(p,"utf8")).join("\n");
const browser=await chromium.launch({headless:true,executablePath:process.env.HGR_BROWSER_EXECUTABLE||undefined});
try{
 for(const width of [208,230,270,320,380,520]){
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  try{
   await page.setContent('<!doctype html><html data-theme="dark"><body><main class="poker-page"><aside class="poker-control-panel" style="width:'+width+'px;box-sizing:border-box"><div class="poker-side-tab-panel"><div class="poker-actions-workspace"><div class="poker-actions"><div class="poker-action-row"><button>Fold</button><button>Check</button><button>Call 10000</button></div><section class="poker-bet-editor"><div class="poker-raise-step-row"><button>−10</button><button>−5</button><input aria-label="Raise amount" type="number" value="12000"><button>+5</button><button>+10</button></div><div class="poker-pot-shortcuts"><button>½ pot</button><button>¾ pot</button><button>Pot</button></div><div class="poker-bet-commit-row"><button class="poker-raise-submit">Raise to 12,000</button><button class="poker-all-in">All-in</button></div></section></div></div></div></aside></main></body></html>');
   await page.addStyleTag({content:css});
   const geometry=await page.locator(".poker-raise-step-row").evaluate(el=>{
    const a=el.getBoundingClientRect();
    const children=[...el.children].map(c=>c.getBoundingClientRect().toJSON());
    return {row:a.toJSON(),children,overflow:el.scrollWidth>el.clientWidth+1,editorWidth:el.closest(".poker-bet-editor").clientWidth};
   });
   assert.equal(geometry.overflow,false,JSON.stringify({width,geometry}));
   assert.ok(geometry.children.every(b=>b.width>0&&b.left>=geometry.row.left-1&&b.right<=geometry.row.right+1),JSON.stringify({width,geometry}));
   const input=page.getByRole("spinbutton",{name:"Raise amount"});await input.fill("12345");assert.equal(await input.inputValue(),"12345");
   for(const selector of [".poker-action-row",".poker-pot-shortcuts",".poker-bet-commit-row"]){
    assert.equal(await page.locator(selector).evaluate(el=>el.scrollWidth>el.clientWidth+1),false,selector+" overflow at "+width);
   }
   console.log("PASS Poker betting geometry fixture at panel width",width);
  }finally{await page.close();}
 }
}finally{await browser.close();}
