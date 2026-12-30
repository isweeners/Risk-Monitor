"use strict";
(() => {
  const detail=document.body.dataset.page==="imp";
  if(!detail && location.hash==="#impeachment"){ location.replace("/impeachment/"); return; }
  const sources = [
    {id:"war",title:"World War Risk",path:"/worldwar/",horizon:"12-month horizon",data:"/worldwar/data/index.json"},
    {id:"ai",title:"AI Bubble Risk",path:"/ai/",horizon:"12–24-month horizon",data:"/ai/data/index.json"},
    {id:"imp",title:"Impeachment Risk",path:"/impeachment/",horizon:"U.S. House · 12 months",data:"/impeachment.json"}
  ].filter(s=>!detail||s.id==="imp");
  const $ = id => document.getElementById(id);
  const node = (tag,text,cls) => { const n=document.createElement(tag); if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n; };
  const fixed = n => Number(n).toFixed(2);
  const sign = n => n===null?"—":(n>0?"+":n<0?"−":"")+Math.abs(n).toFixed(2);
  const risk = n => Number((10-n).toFixed(2));
  const delta = n => n===null?null:n===0?0:-n;
  const dateNum = s => Date.parse(s+"T00:00:00Z");
  const fmt = (s,short=false) => new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",...(short?{}:{year:"numeric"}),timeZone:"UTC"}).format(dateNum(s));
  const cls = v => v>0?"risk-up":v<0?"risk-down":"neutral";
  const cache = new Map(), errors=new Map();
  let busy=false, range="all", lastChecked=null, selected=null;
  function validate(d){
    if(!d||d.schemaVersion!==1||!Array.isArray(d.observations)||!d.observations.length||!d.assessment||d.assessment.date!==d.asOf)throw Error("Invalid dataset");
    const obs=d.observations, last=obs.at(-1);
    if(last.date!==d.asOf||typeof d.assessment.summary!=="string"||obs[0].score!==5||obs[0].date!=="2026-11-21")throw Error("Invalid assessment");
    if(obs.some((o,i)=>typeof o.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(o.date)||!Number.isFinite(dateNum(o.date))||typeof o.score!=="number"||!Number.isFinite(o.score)||o.score<0||o.score>10||(i>0&&o.date<=obs[i-1].date)||typeof o.status!=="string"||typeof o.summary!=="string"||typeof o.confidence!=="string"||(i>0&&(!Number.isFinite(o.change)||Math.round((o.score-obs[i-1].score)*100)!==Math.round(o.change*100)))))throw Error("Invalid score history");
    return {watchlist:d.watchlist,asOf:d.asOf,assessment:d.assessment,observations:obs.map(o=>({...o,score:risk(o.score),change:delta(o.change)})),dailyLog:Array.isArray(d.dailyLog)?d.dailyLog:[]};
  }
  function metric(label,value,info,style){
    const m=node("div");m.append(node("div",label,"metric-label"),node("div",value,"metric-value "+(style||"")),node("div",info,"metric-info"));return m;
  }
  // Compare with the last published score in the preceding Monday–Sunday week.
  function weeklyTrend(obs){
    const last=obs.at(-1),day=86400000,end=dateNum(last.date);
    const monday=end-((new Date(end).getUTCDay()+6)%7)*day;
    const prior=obs.filter(o=>dateNum(o.date)<monday).at(-1);
    const weekly=prior && dateNum(prior.date)>=monday-7*day;
    const ref=weekly?prior:obs.at(-2);
    if(!ref)return {change:null,label:"Reference baseline",title:fmt(last.date)};
    const change=(Math.round(last.score*100)-Math.round(ref.score*100))/100;
    const direction=change>0?"Risk increased":change<0?"Risk decreased":"No material change";
    const period=weekly?"Since last week":"Since "+fmt(ref.date,true);
    return {change,label:direction+" · "+sign(change)+" · "+period,title:fmt(ref.date)+" – "+fmt(last.date)};
  }
  function card(spec){
    const d=cache.get(spec.id),error=errors.get(spec.id),c=node("article",undefined,"index-card "+spec.id);
    const head=node("div",undefined,"card-header"),title=node("div");title.append(node("h2",spec.title),node("div",spec.horizon,"sub"));head.append(title);
    if(!d){head.append(node("span",error?"Unavailable":"Loading","pill warning"));c.append(head,node("p",error?"Live dataset unavailable. Open the detailed page or retry.":"Loading live assessment…","load-error"));}
    else{
      const obs=d.observations,last=obs.at(-1),total=Number((last.score-5).toFixed(2));
      const provisional=(last.status+" "+(d.assessment.status||"")).toLowerCase().includes("provisional");
      head.append(node("span",error?"Stale · retrying":provisional?"Provisional":last.status,error||provisional?"pill warning":"pill"));c.append(head);
      const score=node("div",undefined,"score-row");score.append(node("span",fixed(last.score),"score "+cls(total)),node("span","/ 10","score-out"));c.append(score);
      const {change,label,title:period}=weeklyTrend(obs);
      const trend=node("div",undefined,"trend "+cls(change));
      trend.title=period;
      trend.append(node("span",change>0?"↗":change<0?"↘":"→"),node("span",label));
      c.append(trend);
      const sc=node("div",undefined,"scale");sc.setAttribute("role","img");sc.setAttribute("aria-label",fixed(last.score)+" relative risk out of 10");const marker=node("i",undefined,"marker");marker.style.left=(last.score*10)+"%";sc.append(node("i",undefined,"mid"),marker);c.append(sc);
      const sl=node("div",undefined,"scale-label");sl.append(node("span","0 · Lower risk"),node("span","5 · Baseline"),node("span","10 · Higher risk"));c.append(sl);
      const m=node("div",undefined,"metrics");m.append(metric("Since baseline",sign(total),"From 5.00 on Nov 21",cls(total)),metric("Confidence",last.confidence,"Evidence quality, not probability",""));c.append(m);
      c.append(node("p",d.assessment.summary,"summary"));
      if(spec.id==="ai"&&d.dailyLog.length){
        const daily=d.dailyLog.at(-1);if(typeof daily.date==="string"&&/^d{4}-d{2}-d{2}$/.test(daily.date)&&Number.isFinite(dateNum(daily.date))){
          const box=node("div",undefined,"daily");box.append(node("b","Daily watch · "+fmt(daily.date,true)),node("span",String(daily.direction||"No direction reported")+" — weekly score unchanged"));c.append(box);
        }
      }
      if(error)c.append(node("p","Refresh failed; showing the last valid assessment.","load-error"));
    }
    const a=node("div",undefined,"actions"),link=node("a",undefined,"open");link.href=detail?"#watchlist":spec.path;link.append(node("span",detail?"Official watchlist":"Full assessment"),node("span","→"));a.append(link,node("span",d?"As of "+fmt(d.asOf):"","updated"));c.append(a);return c;
  }
  function table(id,headers,rows){
    const t=node("table"),head=t.createTHead().insertRow();
    for(const title of headers){const th=node("th",title);th.scope="col";head.append(th)}
    const body=t.createTBody();
    for(const {values,source} of rows){
      const row=body.insertRow();
      for(const value of values)row.insertCell().textContent=value;
      if(source&&/^https:\/\//.test(source)){
        const a=node("a"," Source ↗");a.href=source;row.lastChild.append(a);
      }
    }
    $(id).replaceChildren(t);
  }
  function officialScore(o,asOf){
    let cents=500;
    const events=[];
    for(const e of Array.isArray(o.adjustments)?o.adjustments:[]){
      if(!e||!Number.isFinite(e.delta)||Math.abs(e.delta)>10||!e.reason||!/^https:\/\//.test(e.source)||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||e.date>asOf||!Number.isFinite(dateNum(e.date))||new Date(dateNum(e.date)).toISOString().slice(0,10)!==e.date)continue;
      events.push(e);
    }
    events.sort((a,b)=>a.date.localeCompare(b.date));
    for(const e of events)cents=Math.max(0,Math.min(1000,cents+Math.round(e.delta*100)));
    return {...o,events,points:cents/100,confidence:events.length&&["Moderate","High"].includes(o.confidence)?o.confidence:"Low"};
  }
  function renderCards(){
    const data=detail && cache.get("imp");
    if(data){
      table("ledger",["Review","Risk","Change","Evidence"],data.observations.map(o=>({values:[fmt(o.date),fixed(o.score),sign(o.change),o.summary],source:o.source})));
      const ranked=data.watchlist.map(o=>officialScore(o,data.asOf)).sort((a,b)=>b.points-a.points);
      $("review-date").textContent="Provisional · "+fmt(data.asOf)+" · "+ranked.filter(o=>o.events.length).length+" of "+ranked.length+" with scored evidence";
      table("officials",["Official","Office","Sub-score","Confidence","Evidence and adjustments"],ranked.map(o=>({
        values:[o.name,o.office,fixed(o.points)+" / 10",o.confidence,o.events.length?"":"Neutral baseline · Insufficient evidence"]
      })));
      $("officials").querySelectorAll("tbody tr").forEach((row,i)=>{
        const {points,events}=ranked[i];
        for(const e of events){
          const line=node("div"),a=node("a"," Source ↗");
          a.href=e.source;
          line.append(node("strong",sign(e.delta)+" · "),fmt(e.date)+" — "+e.reason,a);
          row.cells[4].append(line);
        }
        const meter=node("span",undefined,"activity-bar");
        meter.setAttribute("aria-hidden","true");
        const fill=node("i");fill.style.width=(10*points)+"%";meter.append(fill);
        row.cells[2].append(meter);
      });
    }else if(detail && errors.has("imp"))$("ledger").textContent="Assessment unavailable. Refresh to retry.";
     $("cards").replaceChildren(...sources.map(card)); }
  function chart(){
    const svg=$("chart"),w=Math.floor($("chart-wrap").clientWidth),h=Math.floor(svg.clientHeight);
    if(w<100||h<100)return;svg.replaceChildren();svg.setAttribute("viewBox","0 0 "+w+" "+h);
    const series=sources.filter(s=>cache.has(s.id)).map(s=>({...s,obs:cache.get(s.id).observations}));if(!series.length)return;
    const all=series.flatMap(s=>s.obs),max=Math.max(...all.map(o=>dateNum(o.date)));
    series.forEach(s=>{s.obs=s.obs.filter(o=>range==="all"||dateNum(o.date)>=max-(Number(range)-1)*86400000)});
    const points=series.flatMap(s=>s.obs);if(!points.length)return;
    const lo=Math.min(...points.map(o=>dateNum(o.date))),hi=Math.max(...points.map(o=>dateNum(o.date)));
    const L=32,R=w<500?18:45,T=17,B=29,W=w-L-R,H=h-T-B;
    const x=d=>L+6+(W-12)*(hi===lo?.5:(dateNum(d)-lo)/(hi-lo));
    const y=v=>T+(10-v)/10*H;
    const ns="http://www.w3.org/2000/svg";const add=(tag,attrs,text)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;svg.append(n);return n};
    svg.setAttribute("aria-label","Risk index history. "+series.map(s=>s.title+": "+s.obs.map(o=>fmt(o.date,true)+" "+fixed(o.score)).join(", ")).join(". "));
    for(let i=0;i<=10;i+=2){add("line",{x1:L,x2:w-R,y1:y(i),y2:y(i),class:"gridline"});add("text",{x:L-7,y:y(i)+4,"text-anchor":"end"},i);}
    add("line",{x1:L,x2:w-R,y1:y(5),y2:y(5),class:"baseline"});
    let prev=-Infinity;const dates=[...new Set(points.map(o=>o.date))].sort();
    dates.forEach((d,i)=>{const px=x(d),first=i===0,last=i===dates.length-1;if(first||last||(px-prev>65&&x(dates.at(-1))-px>65)){add("text",{x:first?L:last?w-R:px,y:h-7,"text-anchor":first?"start":last?"end":"middle"},fmt(d,true));prev=px;}});
    for(const s of series){if(s.obs.length>1)add("polyline",{points:s.obs.map(o=>x(o.date)+","+y(o.score)).join(" "),class:"chart-line "+s.id});}
    for(const s of series)for(const [i,o] of s.obs.entries()){
      const px=x(o.date),py=y(o.score),prov=o.status.toLowerCase().includes("provisional");
      add("circle",{cx:px,cy:py,r:4.6,class:"chart-point "+s.id+(prov?" provisional":"")});
      const hit=add("circle",{cx:px,cy:py,r:8,tabindex:0,role:"button","aria-label":s.title+" "+fmt(o.date)+" risk "+fixed(o.score),"data-point":s.id+"-"+o.date,class:"chart-hit"});
      const choose=()=>{selected={id:s.id,date:o.date};$("point-detail").replaceChildren(node("strong",s.title+" · "+fmt(o.date)+" · "+fixed(o.score)+" / 10"),document.createTextNode(" · "+o.status+" — "+o.summary));};
      for(const ev of ["mouseenter","click","focus"])hit.addEventListener(ev,choose);hit.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}});
      if(i===s.obs.length-1){const dy=s.id==="war"?-10:s.id==="imp"?-28:19;add("text",{x:px-(w<500?4:0),y:py+dy,"text-anchor":"end",class:"chart-label "+s.id},fixed(o.score));}
    }
    if(selected){const s=series.find(s=>s.id===selected.id),o=s?.obs.find(o=>o.date===selected.date);if(o)$("point-detail").replaceChildren(node("strong",s.title+" · "+fmt(o.date)+" · "+fixed(o.score)+" / 10"),document.createTextNode(" · "+o.status+" — "+o.summary));}
  }
  async function refresh(){
    if(busy)return;busy=true;$("refresh").disabled=true;
    try {
    const result=await Promise.allSettled(sources.map(async s=>{const r=await fetch(s.data,{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);const data=validate(await r.json());
      if(s.id==="imp"&&(!Array.isArray(data.watchlist)||data.watchlist.length!==17||data.watchlist.some(o=>!o?.name||!o.office||!o.signal)))throw Error("Invalid watchlist");
      return data;}));
    result.forEach((r,i)=>{const id=sources[i].id;if(r.status==="fulfilled"){cache.set(id,r.value);errors.delete(id)}else errors.set(id,r.reason);});
    lastChecked=new Date();$("refresh-status").textContent=errors.size?errors.size+" source"+(errors.size===1?"":"s")+" unavailable · retrying":"Checked "+lastChecked.toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});
    $("refresh-dot").className="dot "+(errors.size?"warn":"ok");
    renderCards();chart();
    }catch(err){
      console.error(err);
      $("refresh-status").textContent="Display error · refresh to retry";
      if(detail)$("ledger").textContent="Could not display history. Use the source data link below.";
    }finally{busy=false;$("refresh").disabled=false;}
  }
  function applyTheme(t){document.documentElement.dataset.theme=t;$("theme").setAttribute("aria-pressed",String(t==="dark"));$("theme").setAttribute("aria-label",t==="dark"?"Switch to light theme":"Switch to dark theme");$("theme").textContent=t==="dark"?"☀":"◐";}
  let pref="light";try{pref=localStorage.getItem("risk-monitor-theme")||"light";}catch{}applyTheme(pref==="dark"?"dark":"light");
  $("theme").addEventListener("click",()=>{const next=document.documentElement.dataset.theme==="dark"?"light":"dark";applyTheme(next);try{localStorage.setItem("risk-monitor-theme",next);}catch{}});
  $("refresh").addEventListener("click",refresh);
  document.querySelectorAll("[data-range]").forEach(b=>b.addEventListener("click",()=>{range=b.dataset.range;document.querySelectorAll("[data-range]").forEach(n=>n.setAttribute("aria-pressed",String(n===b)));chart()}));
  if("ResizeObserver" in window)new ResizeObserver(chart).observe($("chart-wrap"));
  setInterval(()=>{if(!document.hidden)refresh();},60000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
  renderCards();refresh();
})();
