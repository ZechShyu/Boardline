const {JSDOM,VirtualConsole}=require("jsdom");
const {spawn}=require("node:child_process");
const {createInterface}=require("node:readline");
const a=require("node:assert/strict");
const test=require("node:test");

test("the served UI uses one versioned bundle and can render a search result", async t=>{
  const py=spawn(process.env.PYTHON||"python",["-u","-c",[
    "import server",
    "server.suggest=lambda q:[{'code':'sh600839','name':'四川长虹'}]",
    "dates=['11-16','11-17','11-18','11-19','11-20','11-23','11-24','11-25','11-26','11-27','11-30']",
    "data={'code':'sh600839','name':'四川长虹','index':{'name':'上证A股指数','code':'000002'},'rows':[{'date':'2026-'+d,'p':p,'i':'3840.00'} for d,p in zip(dates,['5.68','5.76','5.29','5.31','5.66','5.75','6.03','6.63','7.29','6.92','7.61'])],'source':'测试行情'}",
    "server.history=lambda code:data",
    "server.main()"
  ].join("\n"),"--port","0","--no-browser"],{stdio:["ignore","pipe","pipe"]});
  t.after(()=>py.kill());
  const lines=createInterface({input:py.stdout});t.after(()=>lines.close());
  const root=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error("server did not start")),5000);
    lines.once("line",l=>{clearTimeout(timer);resolve(l.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);});
    py.once("error",e=>{clearTimeout(timer);reject(e);});
  });
  a.ok(root);
  const failures=[],virtualConsole=new VirtualConsole();
  virtualConsole.on("jsdomError",e=>failures.push(e.message));
  const dom=await JSDOM.fromURL(root+"/",{resources:"usable",runScripts:"dangerously",virtualConsole,
    beforeParse(w){w.fetch=(path)=>fetch(new URL(path,root));}});
  t.after(()=>dom.window.close());
  const d=dom.window.document;
  if(d.readyState!=="complete")await new Promise(r=>dom.window.addEventListener("load",r,{once:true}));
  const scripts=[...d.querySelectorAll("script[src]")];
  a.equal(scripts.length,1);
  a.match(scripts[0].getAttribute("src"),/^\/assets\/board\.[a-f0-9]{16}\.js$/);
  const get=id=>d.getElementById(id);
  get("query").value="四川长虹";get("search").click();
  for(let i=0;get("search").disabled&&i<60;i++)await new Promise(r=>setTimeout(r,25));
  a.equal(get("status").textContent,"");
  a.match(get("company").textContent,/四川长虹/);
  a.equal(get("forecast").rows[0].cells[1].textContent,"8.37");
  a.deepEqual(failures,[]);
});
