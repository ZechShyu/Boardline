const test=require("node:test"),a=require("node:assert/strict"),c=require("../static/calc");
test("shared calendar skips exchange holidays and weekend workdays",()=>{
 const list=(close,n)=>c.tradingDates(close,n).map(x=>x?.date??null);
 a.deepEqual(list("2026-12-04",5),["2026-12-07","2026-12-08","2026-12-09","2026-12-10","2026-12-11"]);
 a.deepEqual(list("2026-09-24",5),["2026-09-28","2026-09-29","2026-09-30","2026-10-08","2026-10-09"]);
 a.deepEqual(list("2026-10-09",1),["2026-10-12"]);
 a.deepEqual(c.tradingDates("2026-12-30",2),[{date:"2026-12-31",estimated:false},{date:"2027-01-04",estimated:true}]);
 a.deepEqual(list("2027-12-31",2),[null,null]);
 a.deepEqual(list("2026-02-30",1),[null]);
});
function closes(fn, fnIndex=()=>1000){
 return Array.from({length:31},(_,j)=>({p:c.price(fn(j)),i:c.index(fnIndex(j)),date:String(j)}));
}
test("30-day rows roll base daily; each row measures prior 29 and since T independently",()=>{
 const obs=closes(j=>j+10), rows=c.forecast30(obs,[1000n,1000n,0n,-1000n,0n]);
 a.deepEqual(rows.map(x=>x.base.date),["1","2","3","4","5"]);
 a.deepEqual(rows.map(x=>x.sinceT.shown),["10.00%","21.00%","21.00%","8.90%","8.90%"]);
 a.equal(rows[0].prior29.shown,"263.64%");a.equal(rows[1].prior29.shown,"266.67%");
});
test("signed benchmark changes move the index once and widen or tighten the upper safe limit",()=>{
 const obs=closes(j=>j>=29?29:10);
 const flat=Array(5).fill(0n);
 const up=c.forecast30(obs,flat,500n),down=c.forecast30(obs,flat,-500n);
 a.deepEqual(up.map(r=>r.current.i),Array(5).fill(c.index(1050)));
 a.deepEqual(down.map(r=>r.current.i),Array(5).fill(c.index(950)));
 a.deepEqual(up.map(r=>r.current.p),Array(5).fill(c.price(29)));
 a.equal(up[0].safe[1],3049n);a.equal(down[0].safe[1],2949n);
});
test("theoretical price uses unrounded X and the last day's benchmark move, independent of the price limit",()=>{
 const flat=Array(5).fill(0n), obs=closes(j=>j>=29?29:10);
 const [base]=c.forecast30(obs,flat);
 a.equal(base.remaining,"10.00%");a.equal(base.theoreticalMax,2999n);a.equal(base.safety,"partial");
 a.equal(c.forecast30(obs,flat,500n)[0].theoreticalMax,3049n);
 const [all]=c.forecast30(closes(j=>j<29?10:20),flat);
 a.equal(all.theoreticalMax,2999n);a.equal(all.safety,"all");a.deepEqual(all.safe,[1800n,2200n]);
 const [none]=c.forecast30(closes(j=>j<29?10:40),flat);
 a.equal(none.theoreticalMax,2999n);a.equal(none.safety,"none");a.equal(none.safe,null);
 const hypo=closes(j=>j>=29?9.06:3.06,j=>j>=29?9669.20:10000);
 const [fen]=c.forecast30(hypo,flat);
 a.equal(fen.theoreticalMax,907n);a.equal(fen.up.price,908n);
});
test("price band excludes exact equality and is clipped to each day's limits",()=>{
 const obs=closes(j=>j>=29?29:10);
 const [row]=c.forecast30(obs,[0n,0n,0n,0n,0n]);
 a.equal(row.up.price,3000n);a.deepEqual(row.safe,[2610n,2999n]);
 a.equal(c.intraday(obs,{p:3000n,i:c.index(1000)},3190n,2610n,30).fixed.hit,"up");
 a.equal(c.intraday(obs,{p:2999n,i:c.index(1000)},3190n,2610n,30).fixed.hit,"");
 const down=closes(j=>j>=29?3.2:10);
 const [d]=c.forecast30(down,[0n,0n,0n,0n,0n]);
 a.deepEqual(d.safe,[301n,352n]);a.equal(d.down.price,300n);
 const limit=closes(j=>j>=29?40:10);
 a.equal(c.forecast30(limit,[0n,0n,0n,0n,0n])[0].safe,null);
});
