const {test}=require('node:test');
const {strict:a}=require('node:assert');
const c=require('../static/calc');
const stock=[5.68,5.76,5.29,5.31,5.66,5.75,6.03,6.63,7.29,6.92,7.61];
const idx=[3761.98,3751.29,3705.32,3710.79,3720.80,3645.33,3645.68,3781.55,3853,3830.74,3846.02];
const fixture=stock.map((p,j)=>({p:c.price(p),i:c.index(idx[j])}));
const compute=(b,days=10)=>c.analyze(fixture,c.projectIndex(fixture.at(-1).i,days,b));
test('Changhong: show executable slider steps and keep exact single-day point limits',()=>{
  const signal=c.firstUpper(compute(0n));
  a.deepEqual([signal.day,signal.avoid,signal.early],[5,412081n,360247n]);
  const {avoid,early}=c.sliderLimits(fixture,10,0n,signal.day);
  a.deepEqual({avoid,early},{avoid:715n,early:-634n});
  a.deepEqual([714n,715n,-633n,-634n].map(v=>c.firstUpper(compute(v))?.day),[5,6,5,4]);
  for(const [day,lo,hi] of [[5,'4120.80','4120.81'],[4,'3602.47','3602.48']]){
    for(const [value,flag] of [[lo,true],[hi,false]]){
      const path=c.projectIndex(fixture.at(-1).i,10,0n);
      path[day-1]={i:c.index(value)};
      const row=c.analyze(fixture,path)[day];
      a.equal(row.fixed.shown,'100.00%');
      a.equal(Boolean(row.upSignal),flag);
    }
  }
});
test('No adjustable date when prior day is historical, and no value beyond slider range',()=>{
  a.equal(c.sliderLimits(fixture,10,0n,1).early,null);
  a.equal(c.sliderLimits(fixture,10,1000n,6).avoid,null);
  a.equal(c.sliderLimits(fixture,10,-1000n,4).early,null);
});
test('Avoidance may remove an upward trigger from the forecast entirely',()=>{
  const {avoid,early}=c.sliderLimits(fixture,5,0n,5);
  a.deepEqual({avoid,early},{avoid:715n,early:-634n});
  a.equal(c.firstUpper(compute(715n,5)),null);
});
