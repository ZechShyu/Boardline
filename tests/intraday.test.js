const test=require('node:test'), a=require('node:assert/strict'), c=require('../static/calc');
const flat=(p,i)=>({p:c.price(p),i:c.index(i)});
const old=[flat(1,1000),...Array.from({length:10},(_,j)=>flat(j===9?10:5,1000))];
test('today replaces oldest close; exact limit-up equality triggers and previous fen does not',()=>{
 const q=c.intraday(old,flat('10.99',1200),c.price('11.00'),c.price('9.00'));
 a.equal(q.fixed.shown,'99.80%'); a.equal(q.up.price,1100n);
 a.equal(q.fixed.hit,''); a.equal(q.up.gap,'0.20'); a.equal(q.up.today,'10.00%');
 a.equal(q.up.remaining,'0.09%');a.equal(q.up.reachable,true);
 a.equal(c.intraday(old,flat('11.00',1200),1100n,900n).fixed.hit,'up');
});
test('stock trigger rounds up to next tradable fen and flags impossible at limit',()=>{
 const q=c.intraday(old,flat('10.50','1200.01'),1100n,900n);
 a.equal(q.up.price,1101n);a.equal(q.up.reachable,false);
});
test('shorter qualifying window can set a different price; downside rounds down',()=>{
 const rows=Array.from({length:10},(_,j)=>flat(j===7?4:10,1000));
 const q=c.intraday(rows,flat(9,1000),1100n,900n);
 a.equal(q.up.days,3);a.equal(q.up.price,800n);a.equal(q.up.hit,true);
 const d=c.intraday(Array.from({length:10},()=>flat(10,1000)),flat(10,'1499.99'),1100n,900n);
 a.equal(d.down.price,999n);a.equal(d.down.reachable,true);a.equal(d.down.hit,false);
});
