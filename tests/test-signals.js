/* In-memory DOM fixtures only; no fabricated data in production. */
const fs=require("fs"),vm=require("vm"),assert=require("assert"),path=require("path");
const code=fs.readFileSync(path.join(__dirname,"../site/signals.js"),"utf8");
class N{
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.events={};this.textContent="";}
  append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}
  setAttribute(k,v){this.attributes[k]=String(v)}addEventListener(k,fn){this.events[k]=fn}
}
const nodes=new Map(["signals-groups","signals-status","refresh"].map(id=>[id,new N("div")]));
const doc={getElementById:id=>nodes.get(id),createElement:t=>new N(t),createElementNS:(_,t)=>new N(t),addEventListener(){}};
const now=Date.now(),t=Math.floor(now/1000),date=new Date(now).toISOString(),endDate=new Date(now+86400000).toISOString();
const market={topic:"Fixture topic",question:"Fixture contract?",url:"https://polymarket.com/event/fixture-contract",endDate,probability:42,liquidity:50000,volume24h:12000,spread:2,history:[{t:t-7*86400,p:35},{t:t-3600,p:40}],historyStatus:"available",change7d:5};
const feed={schemaVersion:1,source:"Polymarket",checkedAt:date,groups:{war:{status:"ok",asOf:date,markets:[market]},ai:{status:"ok",asOf:date,markets:[]}}};
let fail=false,invalid=false;
const ctx={document:doc,setInterval(){},fetch:async()=>{if(fail)throw Error("offline");return {ok:true,json:async()=>invalid?{...feed,groups:{...feed.groups,war:{...feed.groups.war,markets:[{...market,url:"javascript:alert(1)"}]}}}:feed}},Date,Intl,console};
const flat=n=>n instanceof N?[n,...n.children.flatMap(flat)]:[];
vm.runInNewContext(code,ctx);
setImmediate(async()=>{
  const root=nodes.get("signals-groups");
  assert.equal(root.children.length,2);
  assert.ok(flat(root).some(x=>x.href===market.url));
  assert.ok(flat(root).some(x=>x.textContent==="42.0%"));
  assert.ok(flat(root).some(x=>x.textContent==="+5.0 pp / 7d"));
  assert.ok(flat(root).some(x=>x.textContent.includes("No active contracts")));
  invalid=true;await nodes.get("refresh").events.click();
  assert.ok(nodes.get("signals-status").textContent.startsWith("Stale"));
  assert.ok(flat(root).some(x=>x.href===market.url));
  fail=true;await nodes.get("refresh").events.click();
  assert.ok(flat(root).some(x=>x.textContent==="42.0%"));
  console.log("Signals DOM test passed (rendering, safe URLs, absent markets and stale retention).");
});
