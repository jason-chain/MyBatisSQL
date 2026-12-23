const test=require('node:test'),a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
class Element{
  constructor(){this.children=[];this.value='';this.checked=false;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(){this.children=[];}
  get lastChild(){return this.children.at(-1);}
  focus(){}
}
function setup(){
 const view={},session={},local={},actions={},events=[];
 function area(data){return {get:async()=>({...data}),set:async patch=>Object.assign(data,patch),remove:async key=>delete data[key]};}
 const listen=key=>({addListener:fn=>actions[key]=fn});
 const chrome={
  storage:{local:area(local),session:area(session),onChanged:{addListener:f=>events.push(f)}},
  windows:{getCurrent:async()=>({id:12})},runtime:{id:'mock',getURL:s=>s,onInstalled:listen('install')},
  action:{onClicked:listen('action')},contextMenus:{onClicked:listen('menu'),create:x=>view.menu=x,removeAll:cb=>cb()},
  scripting:{executeScript:async()=>[{result:view.selection}]},
  tabs:{create:async x=>view.tab=x.url},sidePanel:{open:async x=>view.window=x.windowId}
 };
 vm.runInNewContext(read('worker.js'),{chrome,crypto});
 function start(hash=''){
  const nodes=Object.fromEntries(Array.from(read('index.html').matchAll(/id="(\w+)"/g),m=>[m[1],new Element()]));
  const document={getElementById:key=>nodes[key],createElement:()=>new Element(),createTextNode:text=>({text})};
  const ctx=vm.createContext({chrome,crypto,document,location:{hash},confirm:()=>true,navigator:{clipboard:{writeText:async t=>view.copy=t}},clearTimeout,setTimeout:()=>0,requestAnimationFrame:fn=>fn()});
  for(const f of ['engine.js','app.js'])vm.runInContext(read(f),ctx);
  return nodes;
 }
 return {view,session,local,actions,start};
}
test('manifest paths',()=>{
 const m=JSON.parse(read('manifest.json'));a.equal(m.manifest_version,3);
 for(const f of [m.side_panel.default_path,m.background.service_worker,...Array.from(read('index.html').matchAll(/(?:src|href)="([^"]+)"/g),x=>x[1])])a.ok(read(f).length);
});
test('right click → session → side panel → tab',async()=>{
 const {view,session,actions,start}=setup();
 actions.install();a.equal(view.menu.id,'restore');
 view.selection='Preparing: select ?\nParameters: 123(Long)';
 await actions.menu({menuItemId:'restore',selectionText:view.selection.replace('\n',' ')},{id:2,windowId:12});
 a.equal(view.window,12);const ui=start();await tick();
 a.equal(ui.results.children.length,1);a.equal(session.inbox12,undefined);
 ui.copyAll.onclick();a.match(view.copy,/SELECT 123/);
 await ui.pop.onclick();const next=start('#'+view.tab.split('#')[1]);await tick();
 next.copyAll.onclick();a.match(view.copy,/SELECT 123/);a.equal(Object.keys(session).length,0);
});
test('filter, fold, copy, clear',async()=>{
 const {start,view,local}=setup(),ui=start();await tick();
 ui.demo.onclick();a.equal(ui.results.children.length,2);
 ui.fold.onclick();a.equal(ui.results.children[0].children[0].open,false);
 ui.query.value='OrderMapper';ui.query.oninput();a.equal(ui.results.children.length,1);
 ui.copyAll.onclick();a.match(view.copy,/129.90/);a.doesNotMatch(view.copy,/00123/);
 ui.clear.onclick();a.ok(ui.copyAll.disabled);a.equal(local.historyList,undefined);
});
test('masked paste, history, exclusions',async()=>{
 const {start,view,local}=setup(),ui=start();await tick();
 ui.mask.checked=true;ui.mask.onchange();
 ui.remember.checked=true;ui.remember.onchange();
 ui.input.onpaste({preventDefault(){},clipboardData:{getData:()=> 'Preparing: select ?\nParameters: 13900001111(String)\nPreparing: select invalid where id=?'}});
 await tick();ui.copyAll.onclick();
 a.match(view.copy,/139\*{4}1111/);a.doesNotMatch(view.copy,/invalid/);
 a.doesNotMatch(JSON.stringify(local),/13900001111/);a.equal(local.historyList.length,1);
 a.doesNotMatch(ui.input.value,/13900001111/);await ui.erase.onclick();a.equal(local.historyList,undefined);
});
