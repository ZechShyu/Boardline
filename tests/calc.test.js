const test=require("node:test");
const a=require("node:assert/strict");
const {price,index,pct,fmt,limit,analyze,compare}=require("../static/calc");
const base=(p,i=100)=>({p:price(p),i:index(i)});
test("parse prices in fen and index with extra published precision",()=>{
  a.equal(price("7.610"),761n);a.equal(index("3846.023"),3846023000n);
  for(const s of ["7.615","0",".5","NaN","1e2"]) a.throws(()=>price(s));
});
test("price limits round half up and enforce one tick",()=>{
  a.equal(limit(price("1.05")),116n);a.equal(limit(price("1.05"),-1),95n);
  a.equal(limit(price("0.03")),4n);a.equal(limit(price("0.03"),-1),2n);
  a.equal(limit(1n,-1),1n);
});
test("each board uses the prior rounded close",()=>{
  let p=price("7.61");const actual=[];
  for(let k=0;k<7;k++){p=limit(p);actual.push(fmt(p));}
  a.deepEqual(actual,["8.37","9.21","10.13","11.14","12.25","13.48","14.83"]);
  a.equal(pct(76n,761n),"9.99%");
});
test("rolling T+1 drops the oldest stock AND index close",()=>{
  const past=Array.from({length:11},(_,k)=>base(10+k,k===0?90:100+k));
  const futures=[{i:index("110")},{i:index("109")}];
  const [t,one,two]=analyze(past,futures);
  a.strictEqual(t.base,past[0]);a.strictEqual(one.base,past[1]);a.strictEqual(two.base,past[2]);
  a.equal(one.fixed.shown,"91.09%");a.equal(two.fixed.shown,"94.80%");
  const changed=analyze([base(18,100),...past.slice(1)],futures);
  a.notEqual(changed[0].fixed.shown,t.fixed.shown);
  a.equal(changed[1].fixed.shown,one.fixed.shown);
  a.equal(changed[2].fixed.shown,two.fixed.shown);
});
test("after ten projected days, the rolling base is itself a projection",()=>{
  const past=Array.from({length:11},()=>base(10));
  const rows=analyze(past,Array.from({length:12},()=>({i:index(100)})));
  a.equal(rows[10].base.p,1000n);a.strictEqual(rows[11].base,rows[1].point);
});
test("thresholds are inclusive and not inferred from formatted percentage",()=>{
  const p=base(10,100);
  a.equal(compare(base(20,100),p).hit,"up");
  a.equal(compare(base(20,"100.000001"),p).shown,"100.00%");
  a.equal(compare(base(20,"100.000001"),p).hit,"");
  a.equal(compare(base(5,100),p).hit,"down");
  a.equal(compare(base(5,"99.999999"),p).hit,"");
});
test("critical index is rounded conservatively to the tradable display grid",()=>{
  const h=[base(9,"89.12"),...Array.from({length:9},()=>base(12,100)),base(23,100)];
  const row=analyze(h,[])[0];
  a.equal(fmt(row.upper),"138.63"); a.equal(compare(base(23,fmt(row.upper)),h[0]).hit,"up");
  a.equal(compare(base(23,fmt(row.upper+1n)),h[0]).hit,"");
  a.equal(compare(base(23,fmt(row.lower)),h[0]).hit,"down");
  a.equal(compare(base(23,fmt(row.lower-1n)),h[0]).hit,"");
});
test("a shorter qualifying candidate can differ from full-ten-day deviation",()=>{
  const history=[base(20),base(6),...Array.from({length:8},()=>base(7)),base(13)];
  const t=analyze(history,[])[0];a.equal(t.fixed.hit,"");a.deepEqual(t.signal,{days:9,hit:"up"});
});
test("7.61 case shifts the rolling base and reaches the upper line at board five in the flat scenario",()=>{
  const ps=["5.68","5.76","5.29","5.31","5.66","5.75","6.03","6.63","7.29","6.92","7.61"];
  const is=["3761.98","3751.29","3705.32","3710.79","3720.80","3645.33","3645.68","3781.55","3853.00","3830.74","3846.02"];
  const h=ps.map((p,j)=>base(p,is[j]));
  const rows=analyze(h,Array.from({length:7},()=>({i:index("3846.02")})));
  a.equal(rows[0].fixed.shown,"31.74%");
  a.equal(rows[4].fixed.shown,"93.45%");
  a.equal(rows[5].fixed.shown,"107.54%");
  a.equal(rows.findIndex(x=>x.signal?.hit==="up"),5);
});
test("all-window threshold catches a shorter qualifying window and requires an extra cent to avoid it",()=>{
  const h=[base(10,100),base(8,100),...Array.from({length:8},()=>base(10,100)),base(20,"150.01")];
  const [t,f]=analyze(h,[{i:index(150)}]);
  a.equal(t.fixed.hit,"");
  a.equal(t.signal,null);
  a.equal(t.upAll,15000n);
  a.equal(f.upAll,17500n);
  const scenario=require("../static/calc").firstUpper([t,f]);
  a.equal(scenario.day,1);
  a.equal(scenario.avoid,17501n);
  a.equal(scenario.early,15000n);
  // A baseline tick equal to the threshold triggers; +0.01 no longer does.
  const entered=analyze(h,[{i:index("175.00")}])[1];
  const avoided=analyze(h,[{i:index("175.01")}])[1];
  a.equal(entered.signal.hit,"up");
  a.equal(avoided.signal,null);
});
test("one cumulative assumption jumps on T+1 and stays flat, including precision at zero",()=>{
  const p=require("../static/calc").projectIndex(index("4000.00"),2,1000n);
  a.deepEqual(p.map(x=>x.i),[index("4400.00"),index("4400.00")]);
  a.deepEqual(require("../static/calc").projectIndex(index("4000.001"),2,0n).map(x=>x.i),[index("4000.001"),index("4000.001")]);
});
