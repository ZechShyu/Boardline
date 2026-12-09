"use strict";
const $=id=>document.getElementById(id);
const say=(id,value)=>{$(id).textContent=value;};
const {price,index,round,fmt,analyze,projectIndex,firstUpper,sliderLimits}=Lab;
let dataset=null, assumption=0n, selection=1, request=0;
const displayIndex=n=>fmt(round(n,10000n));
const signed=n=>(n>0n?"+":"")+fmt(n)+"%";
const FORECAST_DAYS=10;
const label=(v,j)=>v.date??"T+"+j;
function el(tag,s){const node=document.createElement(tag);if(s!==undefined)node.textContent=s;return node;}

async function api(path, key,value){
  const res=await fetch("/api/"+path+"?"+new URLSearchParams({[key]:value}));
  const body=await res.json();
  if(!res.ok) throw Error(body.error??"行情获取失败。");
  return body;
}
async function lookupHistory(code, current=++request){
  $("search").disabled=true;
  say("status","正在读取个股和对应指数的收盘数据…");
  try {
    const result=await api("history","code",code);
    if(current!==request)return;
    load(result);
  } catch(e){if(current===request)say("status",e.message);}
  finally{if(current===request)$("search").disabled=false;}
}
const themeToggle=$("theme-toggle");
function applyTheme(theme){
  document.documentElement.dataset.theme=theme;
  themeToggle.setAttribute("aria-pressed",String(theme==="dark"));
}
applyTheme(document.documentElement.dataset.theme==="dark"?"dark":"light");
themeToggle.addEventListener("click",async ()=>{
  const previous=document.documentElement.dataset.theme;
  const theme=previous==="dark"?"light":"dark";
  const offline=document.documentElement.hasAttribute("data-offline");
  say("theme-status","");
  applyTheme(theme);
  if(offline)return;
  themeToggle.disabled=true;
  try{
    const res=await fetch("/api/theme",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({theme})});
    if(!res.ok)throw Error();
  }catch{
    applyTheme(previous);
    say("theme-status","未能保存外观设置，请重试。");
  }finally{themeToggle.disabled=false;}
});
$("lookup").addEventListener("submit",async event=>{
  event.preventDefault();
  if(document.documentElement.hasAttribute("data-offline"))return;
  const seq=++request, q=$("query").value.trim();
  $("matches").replaceChildren();
  if(!q)return;
  $("search").disabled=true;
  say("status","正在查找股票…");
  try{
    const matches=await api("search","q",q);
    if(seq!==request)return;
    if(!matches.length){say("status","没找到沪深主板标的。试试 6 位代码。");return;}
    if(matches.length===1){await lookupHistory(matches[0].code,seq);return;}
    say("status","请选择准确的股票。");
    for(const m of matches){
      const button=el("button",m.name+" "+m.code.slice(2));
      button.className="ghost";
      button.addEventListener("click",()=>{$("matches").replaceChildren();lookupHistory(m.code);});
      $("matches").append(button);
    }
  }catch(e){if(seq===request)say("status",e.message);}
  finally{if(seq===request)$("search").disabled=false;}
});

function paintStockIdentity(data,quote){
  const [previous,latest]=data.rows.slice(-2);
  const p=quote?price(quote.price):price(latest.p);
  const ref=quote?price(quote.prev):price(previous.p);
  const date=quote?quote.asOf.slice(0,10):latest.date;
  const kind=quote?.state==="live"?"盘中 "+quote.asOf.slice(11,19):quote?.state==="lunch"?"午间 "+quote.asOf.slice(11,19):"收盘";
  for(const id of ["company","wide-id","live-id"]){
    const box=$(id);
    box.textContent=data.name+" · "+data.code.slice(2);
    const badge=el("span");badge.className="spot-reading";
    const move=el("strong",(p>ref?"+":"")+Lab.pct(p-ref,ref));
    move.dataset.direction=p>ref?"up":p<ref?"down":"flat";
    badge.append(fmt(p)+" 元 ",move," · "+date.slice(5)+" "+kind);
    badge.title=date+"（北京时间）；涨跌幅较该行情对应的前收";
    box.append(badge);
    if(id!=="company")box.append(" | "+data.index.name+" "+data.index.code);
  }
}
async function getStockIdentityQuote(data){
  try{
    const q=await api("stock-quote","code",data.code);
    if(dataset!==data||q.code!==data.code||!["live","lunch","settled"].includes(q.state))return;
    const last=data.rows.at(-1).date, stamp=q.asOf.slice(0,10);
    // Use confirmed daily close when available, never overwrite it with a quote.
    if(stamp>last)paintStockIdentity(data,q);
  }catch{/* Keep the dated daily close if the quote source cannot be reached. */}
}
function load(data){
  dataset=data;assumption=0n;selection=1;
  $("results").hidden=false;
  $("empty").hidden=true;
  say("dataset-kind",data.demo?"虚构演示":data.imported?"本地导入":"实际收盘");
  say("status",data.demo?"正在用虚构演示数据，不代表实际行情。":data.imported?"正在使用本地导入的数据。":"");
  paintStockIdentity(data);
  if(!data.demo&&!data.imported)getStockIdentityQuote(data);
  say("source","T 日 "+data.rows.at(-1).date+" | "+data.source);
  refresh();
  syncMode(true);
}
function observed(){
  return dataset.rows.map(x=>({date:x.date,p:price(x.p),i:index(x.i)}));
}
function dateNote(entry){
  if(!entry){const note=el("small","日期待定");note.className="forecast-date soft";return note;}
  const note=el("time",(entry.estimated?"预计 ":"")+entry.date);
  note.dateTime=entry.date;note.className="forecast-date soft";
  return note;
}
function renderWindow(data,future){
  const path=[...data,...future.map(x=>x.point)];
  const tape=$("window-tape"), fragment=document.createDocumentFragment();
  for(const [j,v] of path.slice(selection,selection+11).entries()){
    const date=label(v,selection+j-10), chip=el("li",v.date?date.slice(5):date);
    chip.dataset.close=date;
    chip.title=date+" | 个股 "+fmt(v.p)+" 元 | 指数 "+displayIndex(v.i)+" 点";
    if(j===0)chip.dataset.marker="base";
    if(j===10)chip.dataset.marker="selected";
    chip.append(el("span",j===0?"基期":j===10?"选中日":v.sim?"情景":"历史"));
    fragment.append(chip);
  }
  tape.replaceChildren(fragment);
  say("window-day","T+"+selection);
}
function renderChart(current,future){
  const ns="http://www.w3.org/2000/svg", svg=$("curve");
  const rows=[current,...future], vals=rows.map(x=>Number(x.fixed.n)/Number(x.fixed.d)*100);
  const lo=Math.min(-60,Math.floor((Math.min(...vals)-6)/25)*25);
  const hi=Math.max(110,Math.ceil((Math.max(...vals)+6)/25)*25);
  const x=j=>54+j*565/future.length, y=v=>16+(hi-v)*165/(hi-lo);
  const part=(tag,attrs,s,parent=svg)=>{
    const e=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));
    if(s!==undefined)e.textContent=s;
    parent.append(e);return e;
  };
  svg.replaceChildren();
  svg.setAttribute("aria-label","滚动偏离趋势：T 日 "+current.fixed.shown+"，选中 T+"+selection+" 为 "+future[selection-1].fixed.shown);
  for(const guide of [100,0,-50]){
    part("line",{x1:54,x2:624,y1:y(guide),y2:y(guide),class:guide?"threshold":"grid-line"});
    part("text",{x:48,y:y(guide)+4,"text-anchor":"end",class:guide?"axis-label threshold-label":"axis-label"},(guide>0?"+":"")+guide+"%");
  }
  part("line",{x1:x(selection),x2:x(selection),y1:16,y2:181,class:"marker-line"});
  part("polyline",{points:vals.map((v,j)=>x(j)+","+y(v)).join(" "),class:"curve-line"});
  for(const [j,v] of vals.entries()){
    const dot=part("circle",{cx:x(j),cy:y(v),r:j===selection?5:2.6,"data-day":j,class:"chart-dot"});
    if(j===selection)dot.setAttribute("data-selected","true");
    if(j===0||j===future.length||j%Math.ceil(future.length/5)===0)
      part("text",{x:x(j),y:204,"text-anchor":"middle",class:"axis-label"},j?"T+"+j:"T");
  }

  const guide=part("line",{y1:8,y2:215,class:"chart-hover-line",visibility:"hidden","aria-hidden":"true"});
  const active=part("circle",{r:4.5,class:"chart-hover-dot",visibility:"hidden","aria-hidden":"true"});
  const columns=part("g",{class:"chart-columns"});
  const tip=part("g",{id:"chart-tooltip",class:"chart-tooltip",visibility:"hidden","aria-hidden":"true"});
  const width=160, height=44;
  part("rect",{width,height,rx:5},undefined,tip);
  const tipDay=part("text",{x:10,y:16,class:"tip-day"},undefined,tip);
  const tipValue=part("text",{x:10,y:34,class:"tip-value"},undefined,tip);
  const setVisible=on=>[guide,active,tip].forEach(e=>e.setAttribute("visibility",on?"visible":"hidden"));
  const show=j=>{
    const cx=x(j), cy=y(vals[j]);
    const left=cx+12+width<=632?cx+12:cx-12-width;
    const top=Math.max(3,Math.min(165,cy-height-8));
    guide.setAttribute("x1",cx);guide.setAttribute("x2",cx);
    active.setAttribute("cx",cx);active.setAttribute("cy",cy);
    tip.setAttribute("transform",`translate(${left} ${top})`);
    tipDay.textContent=(j?"T+"+j+" · 推演":"T 日 · 当前");
    tipValue.textContent="10 日偏离 "+rows[j].fixed.shown;
    setVisible(true);
  };
  let hovered=null, focused=null;
  const sync=()=>{const j=hovered??focused;if(j===null)setVisible(false);else show(j);};
  for(const [j,row] of rows.entries()){
    const left=j?(x(j-1)+x(j))/2:28;
    const right=j<rows.length-1?(x(j)+x(j+1))/2:638;
    const hit=part("rect",{x:left,y:5,width:right-left,height:210,class:"chart-hit",
      tabindex:0,role:"img","aria-label":(j?"T+"+j:"T 日")+"，10 日涨幅偏离值 "+row.fixed.shown},undefined,columns);
    hit.addEventListener("pointerenter",()=>{hovered=j;sync();});
    hit.addEventListener("pointerleave",()=>{hovered=null;sync();});
    hit.addEventListener("focus",()=>{focused=j;sync();});
    hit.addEventListener("blur",()=>{focused=null;sync();});
    hit.addEventListener("keydown",e=>{
      if(e.key==="Escape"){hovered=null;focused=null;sync();}
    });
  }
}
function renderThresholds(rows,data){
  const signal=firstUpper(rows), show=Boolean(signal&&!signal.already);
  $("thresholds").hidden=!show;
  $("threshold-note").hidden=!show;
  if(!show){
    const down=rows.findIndex((r,j)=>j>0&&r.signal?.hit==="down");
    say("headline",signal?.already?"T 日已满足上涨异动阈值；后续仅作续算":
      down>0?"T+"+down+" 测算下跌异动；未触发上涨异动":"推演范围内未触发上涨异动");
    return signal;
  }
  const date=j=>j===0?"T 日":"T+"+j;
  const {day,days,avoid,early}=signal;
  const slider=sliderLimits(data,rows.length-1,assumption,day);
  const unavailable="当前滑块范围内不可实现";
  say("headline",date(day)+" 首次触发异动（"+days+" 日窗口）");
  say("avoid-title",date(day)+"：怎样避开上涨异动？");
  say("avoid-point",avoid===null?"无可用点位":"指数 ≥ "+fmt(avoid)+" 点");
  say("avoid-detail",avoid===null?"只改当天：避开上涨阈值的点位已碰到下跌阈值。":"只改当天：达到此点位可避开上涨异动。");
  say("avoid-slider","滑块填值："+(slider.avoid===null?unavailable:signed(slider.avoid)));
  say("early-title",date(day-1)+"：怎样在这天触线？");
  say("early-point",early===null?"指数跌到正点位也不触发":"指数 ≤ "+fmt(early)+" 点");
  say("early-detail",day===1?"只改当天：T 日是已收盘数据，此处仅作假设。":"只改当天：个股价格和其他日期的指数均不变。");
  const prior=date(day-1), {early:exact,earlyBy,priorTouch}=slider;
  const touch=$("early-touch");
  touch.hidden=true;
  if(day===1)say("early-slider","滑块不能修改已收盘的 T 日。");
  else if(exact!==null)say("early-slider","滑块填 "+signed(exact)+"：首次在 "+prior+" 触发。");
  else if(earlyBy)say("early-slider","滑块填 "+signed(earlyBy.input)+"：首次提前到 "+date(earlyBy.day)+"。");
  else say("early-slider","滑块在 ±10% 内不能把首次触发提前。");
  if(priorTouch&&priorTouch.input!==exact){
    touch.hidden=false;
    say("early-touch","滑块填 "+signed(priorTouch.input)+"："+prior+" 也触线，但首次仍在 "+date(priorTouch.day)+"。");
  }else if(earlyBy&&exact===null){
    touch.hidden=false;
    say("early-touch","滑块在 ±10% 内不能让 "+prior+" 本身触线。");
  }
  return signal;
}
function refresh(){
  if(!dataset)return;
  const data=observed(), ref=data.at(-1).i, paths=projectIndex(ref,FORECAST_DAYS,assumption);
  const rows=analyze(data,paths),[current,...future]=rows;
  const today=current.fixed;
  say("deviation",today.shown);
  say("signal",current.signal?current.signal.days+"日触发异动（"+(current.signal.hit==="up"?"上涨":"下跌")+"）":"未触发异动");
  say("stock-return",today.stock);
  say("span",data[0].date+" 至 "+data.at(-1).date);
  say("index-return",today.market);
  say("basis",dataset.index.name+" "+dataset.index.code);
  say("upper-distance",today.n>=today.d?"已触发":today.above);
  $("shock").value=String(Number(assumption)/100);
  $("cumulative").value=(Number(assumption)/100).toFixed(2);
  say("context",dataset.index.name+" "+dataset.index.code+"：T+1 跳至 ");
  const scenarioPoint=el("strong",displayIndex(paths[0].i));scenarioPoint.id="scenario-point";
  $("context").append(scenarioPoint, " 点，之后持平。");
  const first=renderThresholds(rows,data);
  renderChart(current,future);
  renderWindow(data,future);
  const body=$("forecast"), dates=Lab.tradingDates(data.at(-1).date,future.length);
  body.replaceChildren();
  for(const [j,x] of future.entries()){
    const tr=el("tr");
    if(j+1===selection)tr.classList.add("selected");
    if(first?.day===j+1)tr.classList.add("first-trigger");
    const td=el("td"), btn=el("button","T+"+(j+1));
    btn.className="ghost";btn.type="button";
    btn.setAttribute("aria-label","查看 T+"+(j+1)+" 滚动窗口");
    btn.addEventListener("click",()=>{selection=j+1;refresh();$("window-details").open=true;
      $("forecast").rows[j].querySelector("button").focus({preventScroll:true});});
    td.append(btn,dateNote(dates[j]));tr.append(td);
    for(const v of [fmt(x.point.p),x.daily,displayIndex(x.point.i),label(x.base,j-9),x.fixed.shown])
      tr.append(el("td",v));
    const sig=el("td",x.upSignal?x.upSignal+"日触发异动":
      x.signal?x.signal.days+"日触发异动（下跌）":"—");
    if(x.signal)sig.className="hot";
    if(first?.day===j+1)sig.append(el("small"," 首次"));
    tr.append(sig);body.append(tr);
  }
}
$("reset").addEventListener("click",()=>{assumption=0n;$("cumulative").setCustomValidity("");refresh();});
$("shock").addEventListener("input",()=>{
  assumption=BigInt(Math.round(Number($("shock").value)*100));
  $("cumulative").setCustomValidity("");
  refresh();
});
$("cumulative").addEventListener("change",()=>{
  const input=$("cumulative"), raw=input.value.trim(), value=Number(raw);
  if(!/^[+-]?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)||value< -10||value>10){
    input.setCustomValidity("请输入 −10 到 10 之间、最多两位小数的涨跌幅。");input.reportValidity();return;
  }
  input.setCustomValidity("");assumption=BigInt(Math.round(value*100));refresh();
});
$("cumulative").addEventListener("input",()=>$("cumulative").setCustomValidity(""));
// Used only by the separate offline developer preview and test fixtures.
function loadPreviewExample(){
  const sample=[5.68,5.76,5.29,5.31,5.66,5.75,6.03,6.63,7.29,6.92,7.61];
  const dates=["11-16","11-17","11-18","11-19","11-20","11-23","11-24","11-25","11-26","11-27","11-30"];
  load({demo:true,code:"sh000000",name:"演示标的",source:"虚构示例",index:{code:"000002",name:"上证A股指数"},
    proxy:{code:"000001",name:"上证综指"},rows:sample.map((p,j)=>({date:"2026-"+dates[j],p,i:3800+j*4,proxy:3600+j*4}))});
}

let ruleMode=10, liveMode=false, priceMode10=false, modeEpoch=0, timerLive, liveController;
let wideCache=null;
const benchmarkScenario={10:0n,30:0n};
const PRICE_HORIZON={10:5,30:10};
const flatStock=Object.freeze(Array(FORECAST_DAYS).fill(0n));
const asPoints=rows=>rows.map(r=>({date:r.date,p:price(r.p),i:index(r.i)}));
function stopLive(){
  clearTimeout(timerLive);
  if(liveController){liveController.abort();liveController=null;}
}
function syncMode(reset=false){
  stopLive();
  const epoch=++modeEpoch;
  if(reset){wideCache=null;benchmarkScenario[10]=0n;benchmarkScenario[30]=0n;$("wide-shock").value="0.00";}
  $("wide-shock").setCustomValidity("");
  const close10=ruleMode===10&&!liveMode&&!priceMode10, status=liveMode?"live-status":"wide-status";
  $("mode10").setAttribute("aria-pressed",String(ruleMode===10));
  $("mode30").setAttribute("aria-pressed",String(ruleMode===30));
  say("modeclose",ruleMode===10?"连板推演":"收盘推演");
  $("modeclose").setAttribute("aria-pressed",String(close10||(ruleMode===30&&!liveMode)));
  $("modeprice").hidden=ruleMode!==10;
  $("modeprice").setAttribute("aria-pressed",String(ruleMode===10&&priceMode10&&!liveMode));
  $("modelive").setAttribute("aria-pressed",String(liveMode));
  $("results").hidden=!dataset||!close10;
  $("empty").hidden=Boolean(dataset)||!close10;
  $("wide30").hidden=close10||liveMode;
  $("live-section").hidden=!liveMode;
  $("wide-results").hidden=true;$("live-results").hidden=true;
  $("live-refresh").disabled=!liveMode||!dataset;
  if(close10)return;
  say("live-title",ruleMode+" 日异动 · 盘中测算");
  say("wide-title",ruleMode+" 日异动 · 价格推演");
  say("wide-horizon","未来 "+PRICE_HORIZON[ruleMode]+" 个交易日");
  say("wide-gates",ruleMode===30?"上涨 +200% · 下跌 −70%":"上涨 +100% · 下跌 −50%");
  if(!dataset){say("live-id","");say("wide-id","");}
  if(!dataset){say(status,"请先查询沪深主板个股。");return;}
  if(ruleMode===30&&!wideCache){
    if(dataset.demo)wideCache=makeWideDemo(dataset);
    else if(dataset.imported){
      if(dataset.rows.length>=31)wideCache=dataset;
      else{say(status,"导入的数据不足 31 个交易日，无法进行 30 日推演。");return;}
    }
    else{
      say(status,"正在读取 30 日窗口所需的收盘数据…");
      const code=dataset.code;
      api("history30","code",code).then(data=>{
        if(epoch!==modeEpoch)return;
        if(data.code!==code)throw Error("返回的个股和当前查询不一致。");
        wideCache=data;syncMode();
      }).catch(e=>{if(epoch===modeEpoch)say(status,e.message);});
      return;
    }
  }
  if(liveMode){say(status,"正在获取盘中报价…");updateLive(epoch);}
  else renderWide();
}
function makeWideDemo(data){
  const before=[], date=new Date(data.rows[0].date+"T00:00:00Z");
  for(let j=0;j<20;){
    date.setUTCDate(date.getUTCDate()-1);
    if(![0,6].includes(date.getUTCDay())){
      before.unshift({date:date.toISOString().slice(0,10),p:(5.56-j*0.155).toFixed(2),i:3800});
      j++;
    }
  }
  return {...data,rows:[...before,...data.rows]};
}
function readChange(node){
  const raw=node.value.trim().replace("−","-");
  if(!/^[+-]?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)||Math.abs(Number(raw))>10){
    node.setCustomValidity("请输入 −10 至 +10 之间、最多两位小数的百分比。");node.reportValidity();return null;
  }
  node.setCustomValidity("");return BigInt(Math.round(Number(raw)*100));
}
const ppText=x=>x.startsWith("<")?"不足 0.01 个百分点":x+" 个百分点";
const asPct=(v,base)=>Lab.pct(v-base,base);
const minMovePct=(move,base)=>fmt((move*10000n+base-1n)/base)+"%";
function safeText(r){
  if(r.safety==="all")return ["当日安全","涨停、跌停均不触线"];
  if(r.safety==="none")return ["无安全收盘价","涨跌停区间内无法规避"];
  const [lo,hi]=r.safe;
  const band=lo===hi?fmt(lo)+" 元":fmt(lo)+"–"+fmt(hi)+" 元";
  let hint="约较前收 "+asPct(lo,r.prev.p)+" 至 "+asPct(hi,r.prev.p);
  if(r.current.p>hi)hint="相对情景价需下调至少 "+minMovePct(r.current.p-hi,r.current.p);
  else if(r.current.p<lo)hint="相对情景价需上调至少 "+minMovePct(lo-r.current.p,r.current.p);
  return [band,hint];
}
function renderWide(){
  const data=ruleMode===30?wideCache:dataset;
  if(!data)return;
  const observed=asPoints(data.rows), shock=benchmarkScenario[ruleMode];
  const rows=Lab.forecastPrice(observed,flatStock.slice(0,PRICE_HORIZON[ruleMode]),shock,ruleMode);
  say("wide-prior","前 "+(ruleMode-1)+" 日偏离");
  say("wide-explanation",ruleMode===10?
    "前 9 日偏离按固定窗口展示；理论价和安全区间另检查 1–10 日，取最严格的边界。":
    "前 29 日从该行 30 日窗口的基期算到前一交易日；理论上限用 200% 减前 29 日偏离，并计入当天基准变动折算。");
  say("wide-status",(dataset.demo?"虚构演示 · ":dataset.imported?"本地导入 · ":"")+"T 日 "+observed.at(-1).date+" · "+data.source);
  $("wide-results").hidden=false;
  $("wide-shock").value=(shock>0n?"+":"")+fmt(shock).replace("−","-");
  const start=observed.at(-1),body=$("wide-table"),dates=Lab.tradingDates(start.date,rows.length);
  body.replaceChildren();
  for(const [j,r] of rows.entries()){
    const line=el("tr"), hit=r.up.hit?"up":r.down.hit?"down":"";
    if(hit)line.className="first-trigger";
    const day=el("td","T+"+(j+1));day.append(dateNote(dates[j]));line.append(day);
    const td=(main,note)=>{const c=el("td",main);if(note)c.append(el("small",note));return c;};
    const highest=td(r.theoreticalMax>0n?fmt(r.theoreticalMax)+" 元":"无正价上限","基准 "+displayIndex(r.current.i)+" 点");
    highest.className="wide-max";
    highest.title="由 "+r.up.days+" 日上涨窗口决定；理论价不受涨停限制";

    const maxRise=r.theoreticalMax>0n?(r.theoreticalMax>start.p?"+":"")+asPct(r.theoreticalMax,start.p):"—";
    const maxRiseCell=td(maxRise,hit==="up"?r.up.days+" 日窗口触及上涨线":hit==="down"?r.down.days+" 日窗口触及下跌线":"");
    maxRiseCell.title="以 T 日收盘为起点，按当前基准情景折算该日理论上限；不受涨停限制。";
    line.append(highest,
      td(r.prior.shown,"基期 "+r.base.date),td(r.sinceT.shown),maxRiseCell,
      td(r.up.hit?"已触线":r.up.gap+" pp",ruleMode===10?r.up.days+" 日窗口":""));
    const [band,hint]=safeText(r),bandCell=td(band,hint);
    bandCell.className="wide-safe";bandCell.dataset.safety=r.safety;line.append(bandCell);body.append(line);
  }
}
function demoQuote(data){
  const prev=data.rows.at(-1), p=price(prev.p);
  return {state:"live",code:data.code,benchmark:data.index.code,asOf:"2026-12-01T10:00:00+08:00",
    index:{price:prev.i,prev:prev.i},stock:{price:prev.p,prev:prev.p,high:fmt(Lab.limit(p)),low:fmt(Lab.limit(p,-1))}};
}
function renderLive(q,data){
  const {stock,index:market}=q, history=asPoints(data.rows), previous=history.at(-1);
  const p=price(stock.price), i=index(market.price), diff=index(market.prev)-previous.i;
  if(q.code!==data.code||q.benchmark!==data.index.code||(!data.demo&&q.asOf.slice(0,10)<=previous.date)
    ||price(stock.prev)!==previous.p||diff>5000n||diff< -5000n)
    throw Error("昨收与收盘历史不一致，请重新查询个股；未对齐前不试算。");
  const result=Lab.intraday(history,{p,i},price(stock.high),price(stock.low),ruleMode);
  const noon=q.state==="lunch";
  const quoteTime=q.asOf.slice(0,19).replace("T"," ");
  say("live-status",data.demo?"虚构演示｜并非实时行情":q.source+" · "+(noon?"午休 · 采用午盘价 · ":"")+"北京时间 "+quoteTime+(noon?"":" · 约每 15 秒刷新"));
  say("live-stock-label",noon?"个股午盘价":"个股现价");
  say("live-index-label",noon?"基准午盘点位":"基准现值");
  say("live-deviation-hint",noon?"按午盘价试算":"按当前报价试算");
  if(!data.demo&&dataset?.code===data.code)paintStockIdentity(dataset,{...stock,state:q.state,asOf:stock.stamp??q.asOf});
  say("live-stock",fmt(p)+" 元");say("live-stock-day","今日 "+asPct(p,previous.p));
  say("live-index",displayIndex(i)+" 点");say("live-index-day","今日 "+asPct(i,index(market.prev)));
  say("live-metric-label",ruleMode+" 日滚动偏离");say("live-deviation",result.fixed.shown);
  for(const [side,direction,sign] of [["up","涨","≥"],["down","跌","≤"]]){
    const v=result[side], change=v.price>p?v.price-p:p-v.price;
    const detail=v.reachable?"触发价约较昨收 "+v.today+"；"+(v.hit?"若照现价收盘已触线":"相对现价还需"+direction+"至少 "+minMovePct(change,p))
      :(side==="up"?"以当前基准计算，触发价高于今日涨停价。":"以当前基准计算，触发价低于今日跌停价。");
    say("live-"+side,v.price>0n?"收盘价 "+sign+" "+fmt(v.price)+" 元":"今日无可触发价");
    say("live-"+side+"-gap",v.days+" 日窗口"+(side==="up"?" · "+(v.hit?"按所示价格已触线":"距上涨线 "+ppText(v.gap)):v.hit?" · 按所示价格已触线":""));
    say("live-"+side+"-detail",detail);
  }
  $("live-results").hidden=false;
}
async function updateLive(epoch){
  if(epoch!==modeEpoch||!liveMode||!dataset)return;
  clearTimeout(timerLive);
  const data=ruleMode===30?wideCache:dataset;
  if(!data)return;
  if(data.demo){renderLive(demoQuote(data),data);return;}
  if(document.hidden)return;
  if(liveController)liveController.abort();
  const controller=new AbortController();liveController=controller;
  $("live-refresh").disabled=true;
  let delay=15000;
  try{
    const response=await fetch("/api/intraday?"+new URLSearchParams({code:data.code}),{signal:controller.signal});
    const q=await response.json();
    if(controller.signal.aborted||epoch!==modeEpoch)return;
    if(!response.ok)throw Error(q.error??"行情暂不可用。");
    if(q.state==="live"||q.state==="lunch"){renderLive(q,data);if(q.state==="lunch")delay=30000;}
    else{$("live-results").hidden=true;say("live-status",q.reason??"暂无有效盘中报价。");if(q.state==="closed")delay=30000;}
  }catch(e){
    if(controller.signal.aborted||epoch!==modeEpoch)return;
    $("live-results").hidden=true;say("live-status",e.message);
  }finally{
    if(liveController===controller&&epoch===modeEpoch){
      liveController=null;$("live-refresh").disabled=false;
      if(!document.hidden)timerLive=setTimeout(()=>updateLive(epoch),delay);
    }
  }
}
$("mode10").addEventListener("click",()=>{ruleMode=10;syncMode();});
$("mode30").addEventListener("click",()=>{ruleMode=30;syncMode();});
$("modeclose").addEventListener("click",()=>{liveMode=false;if(ruleMode===10)priceMode10=false;syncMode();});
$("modeprice").addEventListener("click",()=>{liveMode=false;priceMode10=true;syncMode();});
$("modelive").addEventListener("click",()=>{liveMode=true;syncMode();});
$("live-refresh").addEventListener("click",()=>{if(ruleMode===30&&!wideCache)syncMode();else updateLive(modeEpoch);});
$("wide-shock").addEventListener("input",e=>e.target.setCustomValidity(""));
$("wide-shock").addEventListener("change",e=>{const v=readChange(e.target);if(v!==null){benchmarkScenario[ruleMode]=v;renderWide();}});
$("wide-shock").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();e.target.dispatchEvent(new Event("change"));}});
$("wide-reset").addEventListener("click",()=>{benchmarkScenario[ruleMode]=0n;$("wide-shock").setCustomValidity("");renderWide();});
document.addEventListener("visibilitychange",()=>{if(liveMode&&!dataset?.demo){if(document.hidden)stopLive();else if(dataset)syncMode();}});

$("import-submit").addEventListener("click",async ()=>{
  const code=$("import-code").value.trim(), name=$("import-name").value.trim(), csv=$("import-csv").value;
  if(!code){say("import-status","请填写股票代码，例如 600839。");return;}
  if(!csv.trim()){say("import-status","请粘贴至少 11 行收盘数据。");return;}
  $("import-submit").disabled=true;
  say("import-status","正在载入…");
  try{
    const res=await fetch("/api/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,name,csv})});
    const body=await res.json();
    if(!res.ok)throw Error(body.error??"导入失败。");
    body.imported=true;
    say("import-status","已载入 "+body.rows.length+" 个交易日"+(body.window===30?"，可用于 30 日窗口。":"。"));
    load(body);
  }catch(e){say("import-status",e.message);}
  finally{$("import-submit").disabled=false;}
});
if(typeof fetch==="function")fetch("/api/status").then(r=>r.json()).then(s=>{
  if(s.online)return;
  $("import-panel").open=true;
  if(!$("status").textContent)say("status","当前离线模式：联网查询不可用，请用上方「离线导入」粘贴收盘数据。");
}).catch(()=>{});
if(new URLSearchParams(location.search).has("demo"))loadPreviewExample();
