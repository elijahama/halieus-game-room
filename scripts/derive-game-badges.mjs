// Opt-in asset build. Use only shapes from the shipped game SVGs. The three
// approved launcher-family badges and all colour masters are read-only.
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root=resolve(import.meta.dirname,"../client/public");
const masks={
  // Dark printing on a light card becomes a cut-out in the Android mask.
  poker:["#fffaf2","#f7efe5","#d6c8ba"],
  blackjack:["#f8fafc","#dbeafe","#fff7f7","#bfdbfe","#eff6ff","#60a5fa"],
  whot:["url(#paper)","#e8d4ba","#d9c4aa"],
  spar:["#fff4d6","#d7ac62","#f1b94b"],
  "anagrams-race":["#fffaf0","#fff"],
  ayo:["#bd7b3c","#d79a56","#fff"],
  "hidden-dictator":["#fed7aa","#fff7ed","#ffedd5","#fdba74","#fb923c"],
  "connect-four":["#2563eb","#93c5fd","#60a5fa","#ef4444"],
  ludo:["#f2eadc","#fff","#dc2626","#eab308","#2563eb","#16a34a"],
  "word-game":["white"],
  password:["#6d28d9","#a78bfa"],
  cheat:["#fff"],
  dominoes:["#fff"],
  "word-board":["#f2e6c9"],
};
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage();
  for(const [game,colours] of Object.entries(masks)){
    const svg=await readFile(resolve(root,"game-icons",game+".svg"),"utf8");
    const pixels=await page.evaluate(async ({svg,colours})=>{
      const doc=new DOMParser().parseFromString(svg,"image/svg+xml");
      const master=doc.documentElement;
      // Strip the rounded launcher background, not the game emblem.
      master.querySelector(":scope > rect")?.remove();
      master.querySelectorAll("[filter]").forEach(el=>el.removeAttribute("filter"));
      for(const attr of ["fill","stroke"]){
        for(const el of master.querySelectorAll("["+attr+"]")){
          const paint=el.getAttribute(attr).toLowerCase();
          if(paint!=="none")el.setAttribute(attr,colours.includes(paint)?"white":"black");
        }
      }
      const size=384;
      master.setAttribute("width",String(size));
      master.setAttribute("height",String(size));
      const img=new Image();
      img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(master));
      await img.decode();
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=size;
      const ctx=canvas.getContext("2d");
      ctx.fillStyle="black";
      ctx.fillRect(0,0,size,size);
      ctx.drawImage(img,0,0);
      const rgba=ctx.getImageData(0,0,size,size).data;
      let left=size,top=size,right=0,bottom=0;
      for(let i=0;i<size*size;i++)if(rgba[i*4]>16){
        const x=i%size,y=Math.floor(i/size);
        left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
      }
      const width=right-left+1,height=bottom-top+1;
      if(width<=0||height<=0)throw Error("No silhouette in source");
      const out=document.createElement("canvas");out.width=out.height=96;
      const target=out.getContext("2d"),scale=84/Math.max(width,height);
      target.imageSmoothingQuality="high";
      target.drawImage(canvas,left,top,width,height,(96-width*scale)/2,(96-height*scale)/2,width*scale,height*scale);
      const result=target.getImageData(0,0,96,96).data;
      return Array.from({length:96*96},(_,i)=>Math.round(result[i*4]*result[i*4+3]/255));
    },{svg,colours});
    const image=new PNG({width:96,height:96});
    image.data.fill(255);
    pixels.forEach((alpha,i)=>{image.data[i*4+3]=alpha;});
    await writeFile(resolve(root,"notification-badges",game+".png"),PNG.sync.write(image));
  }
} finally {await browser.close();}
