const {JSDOM}=require("jsdom");
const fs=require("node:fs");
const path=require("node:path");
const a=require("node:assert/strict");
const test=require("node:test");
const root=path.resolve(__dirname,"../static");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
function setup(t){
  const dom=new JSDOM(read("index.html"),{url:"http://localhost:8765/?demo=1",runScripts:"outside-only"});
  t.after(()=>dom.window.close());
  const w=dom.window;
  w.eval(read("calc.js")+"\n"+read("app.js"));
  const e=id=>w.document.getElementById(id);
  a.equal(e("demo"),null);
  a.equal(e("results").hidden,false);
  const change=(id,val,name="change")=>{
    e(id).value=val;
    e(id).dispatchEvent(new w.Event(name,{bubbles:true,cancelable:true}));
  };
  return {e,change};
}
test("clicking table dates only inspects the rolling window and advances it one close",t=>{
  const {e}=setup(t);
  const tape=()=>Array.from(e("window-tape").querySelectorAll("[data-close]"),x=>x.dataset.close);
  const one=tape();
  a.equal(one.length,11);
  a.deepEqual([one[0],one[10]],["2026-11-17","T+1"]);
  e("forecast").rows[1].querySelector("button").click();
  const two=tape();
  a.equal(two.length,11);
  a.deepEqual(two.slice(0,10),one.slice(1));
  a.equal(two[10],"T+2");
});
test("one scenario slider sets T+1 and every subsequent index point",t=>{
  const {e,change}=setup(t);
  change("shock","5","input");
  const cell=j=>e("forecast").rows[j].cells[3].textContent;
  a.deepEqual([cell(0),cell(1),cell(9)],["4032.00","4032.00","4032.00"]);
  a.equal(e("day"),null);a.equal(e("index-mode"),null);
  a.equal(e("scenario-point").textContent,"4032.00");
  change("cumulative","-5");
  a.equal(cell(0),"3648.00");a.equal(cell(9),"3648.00");
});
test("first trigger shows both critical results and writes the matched window on the table",t=>{
  const {e}=setup(t);
  a.match(e("headline").textContent,/T\+5.*首次/);
  a.match(e("avoid-title").textContent,/T\+5/);
  a.match(e("early-title").textContent,/T\+4/);
  a.match(e("avoid-point").textContent,/点/);
  a.match(e("early-point").textContent,/点/);
  a.match(e("forecast").rows[4].cells[6].textContent,/日触发异动/);
});
test("the import panel is present but dormant until used", t=>{
  const {e}=setup(t);
  a.equal(e("import-panel").open,false);
  a.equal(e("import-submit").disabled,false);
  a.equal(e("import-csv").value,"");
});
