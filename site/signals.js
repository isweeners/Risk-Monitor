"use strict";
(() => {
  const groups = [["war","World War Risk"],["ai","AI Bubble Risk"]];
  const $ = id => document.getElementById(id);
  const el = (tag, txt, cls) => {const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
  const time = v => Date.parse(v);
  const finite = v => typeof v==="number"&&Number.isFinite(v);
  const probability = p => finite(p)&&p>=0&&p<=100;
  const timestamp = t => typeof t==="string"&&Number.isFinite(time(t));
  const validLink = u => typeof u==="string"&&/^https:\/\/polymarket\.com\/event\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(u);
  const date = t => new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/Los_Angeles"}).format(time(t));
  const checked = t => new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/Los_Angeles",timeZoneName:"short"}).format(time(t));
  const compact = n => new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:1,style:"currency",currency:"USD"}).format(n);
  const age = t => Date.now()-time(t);
  const week = 7*86400;
  let last=null,busy=false;
  function validate(d){
    if(!d||d.schemaVersion!==1||d.source!=="Polymarket"||!timestamp(d.checkedAt)||!d.groups)throw Error("Invalid signal feed");
    for(const [key] of groups){
      const g=d.groups[key];
      if(!g||!["ok","partial","stale","unavailable"].includes(g.status)||!Array.isArray(g.markets)||g.markets.length>4||(!timestamp(g.asOf)&&g.asOf!==null))throw Error("Invalid group");
      if(g.markets.length&&!timestamp(g.asOf))throw Error("Missing market retrieval time");
      for(const m of g.markets){
        if(!m||typeof m.question!=="string"||typeof m.topic!=="string"||!validLink(m.url)||!timestamp(m.endDate)||!probability(m.probability)||
          !finite(m.liquidity)||m.liquidity<0||!finite(m.volume24h)||m.volume24h<0||!probability(m.spread)||!Array.isArray(m.history)||m.history.length>1000||
          !["available","insufficient","unavailable"].includes(m.historyStatus)||!(m.change7d===null||finite(m.change7d)&&Math.abs(m.change7d)<=100))throw Error("Invalid market");
        if(m.history.some((p,i)=>!p||!finite(p.t)||!probability(p.p)||(i>0&&p.t<=m.history[i-1].t)))throw Error("Invalid market history");
      }
    }
    return d;
  }
  function spark(m,asOf){
    const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg");s.setAttribute("viewBox","0 0 120 40");s.setAttribute("class","signal-spark");s.setAttribute("role","img");
    const points=m.history, end=time(asOf)/1000, start=end-week;
    const x=t=>3+114*Math.min(1,Math.max(0,(t-start)/week)),y=p=>37-34*p/100;
    const add=(tag,attrs)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));s.append(n)};
    s.setAttribute("aria-label",points.length?"Recorded seven-day price history, from "+points[0].p.toFixed(1)+"% to "+points.at(-1).p.toFixed(1)+"% (0–100% scale)":"No historical price data");
    for(const p of [0,50,100])add("line",{x1:3,x2:117,y1:y(p),y2:y(p),class:"ref"});
    // Break the line across long gaps rather than inventing observations.
    let segment=[];
    const draw=()=>{if(segment.length>1)add("polyline",{points:segment.map(p=>x(p.t)+","+y(p.p)).join(" "),class:"sparkline"});else if(segment.length)add("circle",{cx:x(segment[0].t),cy:y(segment[0].p),r:2,class:"sparkpoint"});segment=[]};
    for(const p of points){if(segment.length&&p.t-segment.at(-1).t>18*3600)draw();segment.push(p)}draw();
    return s;
  }
  function market(m,asOf){
    const row=el("article",undefined,"signal-row"),left=el("div"),right=el("div");
    const a=el("a",m.question,"signal-question");a.href=m.url;a.target="_blank";a.rel="noopener noreferrer";
    left.append(el("p",m.topic,"signal-topic"),a,el("div","Ends "+date(m.endDate)+" · Rules ↗","signal-deadline"));
    const val=el("div",m.probability.toFixed(1)+"%","signal-value");val.append(el("small","YES"));
    const change=m.change7d===null?"7d change unavailable":(m.change7d>0?"+":m.change7d<0?"−":"")+Math.abs(m.change7d).toFixed(1)+" pp / 7d";
    right.append(val,el("div",change,"signal-change"));
    if(m.history.length)right.append(spark(m,asOf));
    const metrics=el("div",undefined,"signal-metrics");
    for(const [label,value] of [["Liquidity",compact(m.liquidity)],["24h volume",compact(m.volume24h)],["Spread",m.spread.toFixed(1)+" pp"]]){const item=el("span",label+" ");item.append(el("strong",value));metrics.append(item)}
    row.append(left,right,metrics);return row;
  }
  function render(d,failed=false){
    const root=$("signals-groups"),status=$("signals-status");
    if(!d){
      root.replaceChildren(el("p",failed?"Market data is not available yet. The collector will retry; no estimates are substituted.":"Loading prediction market data…","signal-feed-empty"));
      status.textContent=failed?"Feed unavailable":"Loading";status.className=failed?"pill warning":"pill";return;
    }
    let stale=failed||age(d.checkedAt)>75*60000||age(d.checkedAt)<-5*60000;
    const boxes=groups.map(([key,label])=>{
      const g=d.groups[key],box=el("section",undefined,"signal-group "+key),head=el("div",undefined,"signal-group-header");
      const old=stale||g.status==="stale"||(g.asOf&&age(g.asOf)>75*60000);
      const labelText=g.status==="unavailable"?"Unavailable":old?"Stale snapshot":g.status==="partial"?"Partial coverage":"Fetched "+checked(g.asOf);
      head.append(el("h3",label),el("span",labelText,old||g.status!=="ok"?"pill warning":"pill"));box.append(head);
      const active=g.markets.filter(m=>time(m.endDate)>Date.now());
      if(active.length)box.append(...active.map(m=>market(m,g.asOf)));
      else box.append(el("p",g.status==="unavailable"||old?"No current eligible contracts available.":"No active contracts met the topic, liquidity, activity and spread filters.","signal-empty"));
      if(g.status==="partial"||g.status==="stale")box.append(el("p","Some market searches could not be refreshed. Coverage may be incomplete.","signal-note"));
      return box;
    });
    root.replaceChildren(...boxes);
    const partial=groups.some(([key])=>d.groups[key].status!=="ok");
    status.className=stale||partial?"pill warning":"pill";
    status.textContent=stale?"Stale · last fetch "+checked(d.checkedAt):partial?"Partial · "+checked(d.checkedAt):"Updated "+checked(d.checkedAt);
  }
  async function refresh(){
    if(busy)return;busy=true;
    try{const r=await fetch("/data/polymarket.json",{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);last=validate(await r.json());render(last);}
    catch{render(last,true)}finally{busy=false}
  }
  $("refresh").addEventListener("click",refresh);
  setInterval(()=>{if(!document.hidden)refresh()},60000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
  render(null);refresh();
})();
