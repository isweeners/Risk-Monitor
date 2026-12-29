/* DOM smoke test, accepts real canonical JSON paths (read-only). */
const fs=require("fs"),path=require("path"),vm=require("vm"),assert=require("assert");
const html=fs.readFileSync(path.join(__dirname,"..","site/index.html"),"utf8");
const js=fs.readFileSync(path.join(__dirname,"..","site/monitor.js"),"utf8");
const datasets=process.argv.slice(2).map(p=>JSON.parse(fs.readFileSync(p,"utf8")));
if(datasets.length!==2)throw Error("Usage: node tests/test-monitor.js worldwar.json ai.json");
const snapshot=JSON.stringify(datasets),nodes=new Map();
class N{
 constructor(tag="div"){this.tag=tag;this.children=[];this.attributes={};this.dataset={};this.style={};this.events={};this.textContent="";this.clientWidth=750;this.clientHeight=275;}
 append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}
 setAttribute(k,v){this.attributes[k]=String(v)}addEventListener(k,fn){this.events[k]=fn}
}
for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],new N());
const ranges=["30","90","all"].map(r=>{const n=new N("button");n.dataset.range=r;return n});
const document={getElementById:id=>nodes.get(id),createElement:t=>new N(t),createElementNS:(_,t)=>new N(t),createTextNode:s=>s,documentElement:new N("html"),querySelectorAll:()=>ranges,addEventListener(){}};
let fail=false;
const ctx={document,window:{},setInterval(){},localStorage:{getItem(){return null},setItem(){}},fetch:async url=>{const i=url.startsWith("/worldwar/")?0:1;if(i===1&&fail)throw Error("simulated failure");return {ok:true,json:async()=>datasets[i]}},console,Date,Intl};
const find=(n,fn)=>{if(!(n instanceof N))return null;if(fn(n))return n;for(const child of n.children){const ret=find(child,fn);if(ret)return ret;}return null};
vm.runInNewContext(js,ctx);
setImmediate(async()=>{
 const cards=nodes.get("cards").children;
 assert.equal(cards.length,2);
 cards.forEach((c,i)=>{const score=find(c,n=>n.className?.startsWith("score "));assert.equal(score.textContent,(10-datasets[i].observations.at(-1).score).toFixed(2));const link=find(c,n=>n.className==="open");assert.equal(link.href,i===0?"/worldwar/":"/ai/")});
 const count=datasets.reduce((sum,d)=>sum+d.observations.length,0);
 assert.equal(nodes.get("chart").children.filter(n=>n.attributes["data-point"]).length,count);
 assert.equal(JSON.stringify(datasets),snapshot);
 assert.equal(nodes.get("refresh-dot").className,"dot ok");
 nodes.get("theme").events.click();assert.equal(document.documentElement.dataset.theme,"dark");
 fail=true;await nodes.get("refresh").events.click();assert.equal(nodes.get("refresh-dot").className,"dot warn");
 assert.ok(find(nodes.get("cards").children[1],n=>n.textContent==="Stale · retrying"));
 assert.ok(find(nodes.get("cards").children[1],n=>n.className?.startsWith("score ")));
 console.log("Summary smoke test passed: both current risk scores, history points, deep links, theme, retained stale state, and source immutability.");
});
