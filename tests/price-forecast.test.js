const test=require("node:test"),a=require("node:assert/strict"),c=require("../static/calc");
const closes=(n,quote)=>Array.from({length:n},(_,i)=>({date:String(i),p:c.price(quote(i)),i:c.index(1000)}));
const flat=Array(10).fill(0n);
test("30-day forecasts roll daily through T+10",()=>{
 const rows=c.forecast30(closes(31,j=>(20+j/100).toFixed(2)),flat,500n);
 a.deepEqual(rows.map(r=>r.base.date),["1","2","3","4","5","6","7","8","9","10"]);
 a.ok(rows.every(r=>r.current.i===c.index(1050)&&r.current.p===c.price(20.30)));
});
test("10-day price forecast can trigger without limit-up and uses the tightest candidate window",()=>{
 const obs=closes(11,j=>j===2?10:j===10?19:20);
 const rows=c.forecastPrice(obs,flat,0n,10);
 a.equal(rows.length,10);
 a.equal(rows[0].current.p,1900n);
 a.equal(rows[0].up.days,9);
 a.equal(rows[0].up.price,2000n);
 a.equal(rows[0].theoreticalMax,1999n);
 a.equal(rows[0].safety,"partial");
 a.equal(rows[0].prior.shown,"\u22125.00%");
 a.equal(rows.at(-1).base.date,"10");
 a.equal(rows.at(-1).fixed.shown,"0.00%");
});
