const {test}=require('node:test');
const a=require('node:assert/strict');
const c=require('../static/calc');
const close=[["19.900","2056.250","2026-11-24"],["19.050","1985.210","2026-11-25"],["20.960","1981.390","2026-11-26"],["23.060","2123.720","2026-11-27"],["25.370","2197.000","2026-11-30"],["27.910","2169.310","2026-12-01"],["30.700","2187.040","2026-12-02"],["30.880","2186.660","2026-12-03"],["32.360","2113.420","2026-12-04"],["33.000","2091.520","2026-12-07"],["35.560","2139.440","2026-12-08"]].map(([p,i,date])=>({p:c.price(p),i:c.index(i),date}));
const replay=input=>c.analyze(close,c.projectIndex(close.at(-1).i,10,input));
test('screenshot: closest earlier first trigger differs from a T+2 touch',()=>{
 const original=c.firstUpper(replay(0n));
 a.equal(original.day,3);a.equal(original.early,208632n);
 const {early,earlyBy,priorTouch}=c.sliderLimits(close,10,0n,original.day);
 a.equal(early,null);
 a.deepEqual(earlyBy,{input:-225n,day:1});
 a.deepEqual(priorTouch,{input:-249n,day:1});
 a.equal(c.firstUpper(replay(-224n)).day,3);
 a.equal(c.firstUpper(replay(-225n)).day,1);
 a.equal(replay(-248n)[2].upSignal,null);
 a.ok(replay(-249n)[2].upSignal);
});
