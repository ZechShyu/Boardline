"use strict";
const Lab = (() => {
  // The price unit is one fen. The index uses its published decimal precision.
  function scaled(value, decimals) {
    const s = String(value).trim();
    if (!/^\d{1,9}(\.\d{1,6})?$/.test(s)) throw Error("请输入有效的正数");
    const [whole, frac = ""] = s.split(".");
    if (frac.slice(decimals).replace(/0/g, "")) throw Error("输入的小数位数超出允许范围");
    const n = BigInt(whole + frac.slice(0, decimals).padEnd(decimals, "0"));
    if (n <= 0n) throw Error("价格和点位必须大于 0");
    return n;
  }
  const price = v => scaled(v, 2);
  const index = v => scaled(v, 6);
  const round = (n,d) => n < 0n ? -round(-n,d) : (2n*n+d)/(2n*d);
  const floor = (n,d) => n < 0n ? -((-n+d-1n)/d) : n/d;
  const ceil = (n,d) => -floor(-n,d);
  const fmt = (n,dp=2) => {
    const s = (n<0n?-n:n).toString().padStart(dp+1,"0");
    return (n<0n?"−":"") + s.slice(0,-dp) + "." + s.slice(-dp);
  };
  const pct = (n,d) => fmt(round(n*10000n,d))+"%";
  function limit(p, dir=1, rate=10n) {
    const v=round(p*(100n+BigInt(dir)*rate),100n);
    if (dir===1) return v>p?v:p+1n;
    return p===1n?1n:(v<p?(v>0n?v:1n):p-1n);
  }
  const deviation=(point,base)=>point.p*base.i-point.i*base.p;
  function compare(point, base) {
    const n=deviation(point,base),d=base.p*base.i;
    return {n,d,shown:pct(n,d), hit:n>=d?"up":2n*n<=-d?"down":"",
      above:fmt(round((d-n)*10000n,d)),below:fmt(round((2n*n+d)*5000n,d)),
      stock:pct(point.p-base.p,base.p), market:pct(point.i-base.i,base.i)};
  }
  const upAt=(point,base)=>floor(base.i*(point.p-base.p),base.p*10000n);
  const downAt=(point,base)=>ceil(base.i*(2n*point.p+base.p),2n*base.p*10000n);
  const SLIDER_MIN=-1000n, SLIDER_MAX=1000n;
  const scenarioIndex=(ref,change)=>change===0n?ref:round(ref*(10000n+change),100000000n)*10000n;
  function projectIndex(ref,days,change){
    if(!Number.isInteger(days)||days<1||days>20||change<SLIDER_MIN||change>SLIDER_MAX)
      throw Error("推演天数或指数累计涨跌超出范围");
    const i=scenarioIndex(ref,change);
    return Array.from({length:days},()=>({i}));
  }
  function firstUpper(rows){
    if(rows[0].upSignal) return {day:0,already:true};
    const day=rows.findIndex((row,j)=>j>0&&row.upSignal);
    if(day<0)return null;
    const row=rows[day],prev=rows[day-1];
    return {day,days:row.upSignal,
      avoid:row.upAll+1n<row.downAll?row.upAll+1n:null,
      early:prev.upAll>0n?prev.upAll:null};
  }
  function analyze(observed, future) {
    if(observed.length<11) throw Error("近 10 日至少需要 11 个有效收盘点");
    let path=observed.slice(-11);
    for(const assumption of future) {
      const prev=path.at(-1);
      path.push({i:assumption.i,p:limit(prev.p),sim:true});
    }
    return path.slice(10).map((point,j)=>{
      const base=path[j], fixed=compare(point,base);
      // Search shorter windows independently. Before an official reset, older windows
      // must be excluded by upstream history validation; simulated rows never imply an announcement.
      let signal=null,upSignal=null,upAll=0n,downAll=null;
      for(let days=1;days<=10;days++){
        const start=path[j+10-days],c=compare(point,start);
        if(c.hit&&!signal)signal={days,hit:c.hit};
        if(c.hit==="up"&&!upSignal)upSignal=days;
        const u=upAt(point,start), d=downAt(point,start);
        if(u>upAll)upAll=u;
        if(downAll===null||d<downAll)downAll=d;
      }
      return {point,base,fixed,signal,upSignal,upAll,downAll,
        daily:pct(point.p-path[j+9].p,path[j+9].p),
        // Turn exact thresholds into executable inequalities at 0.01 index point.
        upper:upAt(point,base),
        lower:downAt(point,base)};
    });
  }
  function sliderLimits(observed,days,change,targetDay) {
    // All future benchmark closes move together. Replay the same unrounded
    // upper test for each reachable input, without formatting each trial.
    const path=observed.slice(-11);
    const ref=path[10].i;
    for(let day=1;day<=targetDay;day++) path.push({p:limit(path.at(-1).p)});
    const hits=(day,i)=>{
      const j=10+day, point={p:path[j].p,i};
      for(let n=1;n<=10;n++){
        const k=j-n, past=path[k];
        const base=k<=10?past:{p:past.p,i};
        if(deviation(point,base)>=base.p*base.i)return true;
      }
      return false;
    };
    const findFirst=(i,lastDay)=>{
      for(let day=1;day<=lastDay;day++)if(hits(day,i))return day;
      return null;
    };
    let avoid=null,early=null,earlyBy=null,priorTouch=null;
    if(targetDay<1||targetDay>days) return {avoid,early,earlyBy,priorTouch};
    for(let input=change+1n;input<=SLIDER_MAX;input++){
      if(findFirst(scenarioIndex(ref,input),targetDay)===null){avoid=input;break;}
    }
    const prior=targetDay-1;
    if(prior>0){
      for(let input=change-1n;input>=SLIDER_MIN;input--){
        const i=scenarioIndex(ref,input), day=findFirst(i,prior);
        if(day!==null&&earlyBy===null)earlyBy={input,day};
        if(day===prior&&early===null)early=input;
        if(day!==null&&priorTouch===null&&(day===prior||hits(prior,i)))priorTouch={input,day};
        if(early!==null)break;
      }
    }
    return {avoid,early,earlyBy,priorTouch};
  }
  const gates=days=>days===30?[2n,-7n,10n]:[1n,-1n,2n];
  function bounds(current, previous, upper, lower, base, days, rule){
    const [u,neg,l]=gates(rule);
    const {n,d}=compare(current,base);
    const prior=compare(previous,base);
    const remaining=u*prior.d-prior.n;
    const up=ceil(previous.p*base.i+remaining+(current.i-previous.i)*base.p,base.i);
    const down=floor(base.p*(l*current.i+neg*base.i),l*base.i);
    const above=u*d-n, below=l*n-neg*d;
    const distance=(num,den)=>num<=0n?"0.00":round(num*10000n,den)===0n?"<0.01":fmt(round(num*10000n,den));
    const entry=(price,hit,reachable,gap)=>({
      price, hit, reachable, gap, days, today:pct(price-previous.p,previous.p),
      remaining:hit?"0.00%":pct(price>=current.p?price-current.p:current.p-price,current.p),
    });
    return {up:entry(up,above<=0n,up<=upper,distance(above,d)),
      down:entry(down,below<=0n,down>0n&&down>=lower,distance(below,l*d)),
      fixed:{...compare(current,base),hit:above<=0n?"up":below<=0n?"down":""}};
  }
  function intraday(observed,current,upper,lower,rule=10){
    if(![10,30].includes(rule)||observed.length<rule) throw Error("可用历史收盘数据不足。");
    const previous=observed.at(-1);
    const exact=bounds(current,previous,upper,lower,observed.at(-rule),rule,rule);
    if(rule===30)return exact;
    let {up,down}=exact;
    for(let j=1;j<rule;j++){
      const row=bounds(current,previous,upper,lower,observed.at(-j),j,rule);
      if(row.up.price<up.price||(row.up.price===up.price&&row.up.hit&&!up.hit))up=row.up;
      if(row.down.price>down.price||(row.down.price===down.price&&row.down.hit&&!down.hit))down=row.down;
    }
    return {fixed:exact.fixed,up,down};
  }
  function forecastPrice(observed,changes,benchmarkChange=0n,rule=30) {
    if(![10,30].includes(rule)||observed.length<rule+1||changes.length<1||changes.length>10)
      throw Error("历史收盘数据或推演长度不符合要求。");
    const path=observed.slice(-(rule+1)), start=path.at(-1);
    const future=projectIndex(start.i,changes.length,benchmarkChange);
    return future.map(({i},j)=>{
      const prev=path.at(-1), base=path[j+1], change=changes[j];
      if(typeof change!=="bigint"||change<SLIDER_MIN||change>SLIDER_MAX) throw Error("每日涨跌需在 −10% 至 +10% 之间。");
      const hi=limit(prev.p),lo=limit(prev.p,-1),raw=round(prev.p*(10000n+change),10000n);
      const p=change===SLIDER_MAX?hi:change===SLIDER_MIN?lo:raw>hi?hi:raw<lo?lo:raw;
      const current={p,i};
      const result=intraday(path,current,hi,lo,rule);
      const prior=compare(prev,base);
      // The first triggering fen is rounded up; one fen less is strictly safe.
      const theoreticalMax=result.up.price-1n;
      path.push(current);
      const safeLow=result.down.price+1n>lo?result.down.price+1n:lo;
      const safeHigh=theoreticalMax<hi?theoreticalMax:hi;
      const safe=safeLow<=safeHigh?[safeLow,safeHigh]:null;
      const safety=!safe?"none":safeLow===lo&&safeHigh===hi?"all":"partial";
      return {...result,current,prev,base,prior,
        theoreticalMax,safety,sinceT:compare(current,start),safe,daily:pct(p-prev.p,prev.p)};
    });
  }
  function forecast30(observed,changes,benchmarkChange=0n){
    return forecastPrice(observed,changes,benchmarkChange,30).map(row=>({...row,prior29:row.prior,
      remaining:pct(2n*row.prior.d-row.prior.n,row.prior.d)}));
  }
  // SSE/SZSE 2026 calendars agree. For 2027 the State Council holiday
  // dates are provisional until the exchanges publish their own notice.
  const exchangeHolidays={
    2026:{estimated:false,closed:[["01-01","01-03"],["02-15","02-23"],["04-04","04-06"],["05-01","05-05"],["06-19","06-21"],["09-25","09-27"],["10-01","10-07"]]},
    2027:{estimated:true,closed:[["01-01","01-03"],["02-05","02-13"],["04-03","04-05"],["05-01","05-05"],["06-09","06-09"],["09-15","09-15"],["10-01","10-07"]]},
  };
  function tradingDates(close,count){
    if(!Number.isInteger(count)||count<1||count>20)throw Error("Invalid forecast length");
    const result=Array(count).fill(null);
    if(typeof close!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(close))return result;
    const day=new Date(close+"T00:00:00Z");
    if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==close)return result;
    for(let n=0;n<count;){
      day.setUTCDate(day.getUTCDate()+1);
      const calendar=exchangeHolidays[day.getUTCFullYear()];
      if(!calendar)break;
      const date=day.toISOString().slice(0,10), md=date.slice(5);
      if(day.getUTCDay()===0||day.getUTCDay()===6||calendar.closed.some(([from,to])=>from<=md&&md<=to))continue;
      result[n++]={date,estimated:calendar.estimated};
    }
    return result;
  }
  return {price,index,round,fmt,pct,limit,compare,analyze,projectIndex,firstUpper,sliderLimits,intraday,forecastPrice,forecast30,tradingDates};
})();
if(typeof module!=="undefined") module.exports=Lab;
