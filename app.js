'use strict';
const $=id=>document.getElementById(id);
const ext=globalThis.chrome?.storage?.session && chrome.runtime?.id;
const demo=[
  '[worker-1] [A] demo.UserMapper.find ==> Preparing: select id, name from users where code = ? and active = ?',
  '[worker-2] [B] demo.OrderMapper.list ==> Preparing: select * from orders where total >= ? order by id desc',
  '[worker-2] [B] demo.OrderMapper.list ==> Parameters: 129.90(BigDecimal)',
  '[worker-1] [A] demo.UserMapper.find ==> Parameters: 00123(String), true(Boolean)'
].join('\n');
let raw='',rows=[],visible=[],historyList=[],collapsed=false,noticeTimer,delay,snapshot=false;
const safe=s=>$('mask').checked?Engine.mask(s):s;
function el(tag,text,cls){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  if(cls)e.className=cls;
  return e;
}
function toast(msg){
  $('toast').textContent=msg;$('toast').hidden=false;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('toast').hidden=true,2400);
}
async function copy(text){
  try{await navigator.clipboard.writeText(text);toast('已复制到剪贴板');}
  catch{toast('无法写入剪贴板，请选中 SQL 手动复制');}
}
function sanitized(data){
  return data.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'?safe(v):v])));
}
function card(row){
  const a=el('article'),d=el('details'),h=el('summary');
  d.open=!collapsed;
  h.append(el('b',row.error?'待核对':row.type,'tag'),el('span',row.name||'第 '+row.n+' 行','name'));
  h.lastChild.title=row.name||'';
  d.append(h);
  if(row.error)d.append(el('p',row.error,'warn'));
  else{
    const b=el('button','复制','copy');
    b.onclick=e=>{e.preventDefault();copy(row.sql);};h.append(b);
    const pre=el('pre');
    try{
      for(const {k,x} of Engine.lex(row.sql,$('db').value))
        pre.append(['kw','num','str','comment','line'].includes(k)?el('span',x,k):document.createTextNode(x));
    }catch{pre.textContent=row.sql;}
    d.append(pre);
  }
  const src=el('details',undefined,'source');src.open=!!row.error;
  src.append(el('summary','原始日志 · 行 '+row.n+(row.pn?' / '+row.pn:'')),
    el('pre',[row.raw===undefined?'':'Preparing: '+row.raw,row.params===undefined?'':'Parameters: '+row.params].filter(Boolean).join('\n')));
  d.append(src);a.append(d);return a;
}
function render(){
  const q=$('query').value.trim().toLowerCase(),kind=$('kind').value;
  visible=sanitized(rows).filter(r=>(!kind||(kind==='error'?r.error:r.type===kind))&&
    [r.name,r.sql,r.raw].join(' ').toLowerCase().includes(q));
  const ok=visible.filter(r=>!r.error).length;
  $('stats').textContent=ok+' 条成功 · '+(visible.length-ok)+' 待核对';
  $('copyAll').disabled=!ok;$('fold').disabled=!visible.length;
  $('fold').textContent=collapsed?'展开':'折叠';
  $('privacy').hidden=!$('mask').checked;
  $('results').replaceChildren();
  if(!visible.length)$('results').append(el('div',rows.length?'没有符合条件的结果':raw?'未识别到 Preparing 或 Parameters 日志':'粘贴日志或载入示例，查看还原结果','empty'));
  let i=0;const data=visible;
  function more(){
    if(visible!==data)return;
    const end=Math.min(i+30,data.length);
    while(i<end)$('results').append(card(data[i++]));
    if(i<data.length)requestAnimationFrame(more);
  }
  more();
}
function resetFilters(){$('query').value='';$('kind').value='';collapsed=false;}
function showHistory(){
  $('past').replaceChildren();
  if(!historyList.length)$('past').append(el('small','暂无历史记录'));
  for(const entry of historyList){
    const b=el('button',new Date(entry.time).toLocaleString()+' · '+entry.db+' · '+entry.rows.length+' 条'+(entry.mask?' · 已脱敏':''));
    b.onclick=()=>{
      clearTimeout(delay);resetFilters();raw='';$('input').value='';rows=entry.rows;
      snapshot=true;$('db').value=entry.db;$('db').disabled=$('format').disabled=true;
      $('history').hidden=true;render();toast('历史快照 · 输入新日志可重新解析');
    };
    $('past').append(b);
  }
}
async function saveHistory(){
  if(!ext||!$('remember').checked||!rows.length)return;
  const entry={time:Date.now(),db:$('db').value,mask:$('mask').checked,rows:sanitized(rows)};
  if(JSON.stringify(entry).length>350000){toast('本批较大，未保存历史');return;}
  if(historyList[0]?.db===entry.db && JSON.stringify(historyList[0].rows)===JSON.stringify(entry.rows))return;
  historyList=[entry,...historyList].slice(0,10);showHistory();
  try{await chrome.storage.local.set({historyList});}catch{toast('本地历史保存失败');}
}
function run(save=true){
  clearTimeout(delay);snapshot=false;$('db').disabled=$('format').disabled=false;
  rows=Engine.parse(raw,$('db').value,$('format').checked);
  render();if(save)saveHistory();
}
function load(text,save=true){
  raw=text;$('input').value=safe(raw);resetFilters();run(save);
}
function settings(){
  return {db:$('db').value,mask:$('mask').checked,format:$('format').checked,remember:$('remember').checked};
}
function prefs(){if(ext)chrome.storage.local.set({prefs:settings()});}
$('input').oninput=()=>{
  raw=$('input').value;
  if($('mask').checked){
    const pos=$('input').selectionStart;
    $('input').value=safe(raw);$('input').setSelectionRange(pos,pos);
  }
  clearTimeout(delay);resetFilters();rows=[];render();
  delay=setTimeout(()=>run(false),250);
};
$('input').onpaste=e=>{
  const text=e.clipboardData?.getData('text/plain');
  if(!text)return;
  e.preventDefault();
  const box=$('input');
  if($('mask').checked||!box.value||box.value===demo)load(text);
  else{box.setRangeText(text,box.selectionStart,box.selectionEnd,'end');load(box.value);}
};
$('run').onclick=()=>{resetFilters();run();};
$('demo').onclick=()=>load(demo,false);
$('clear').onclick=()=>{load('',false);$('input').focus();};
$('db').onchange=$('format').onchange=()=>{prefs();run(false);};
$('mask').onchange=()=>{prefs();$('input').value=safe(raw);render();};
$('remember').onchange=prefs;
$('historyBtn').onclick=()=>{$('history').hidden=!$('history').hidden;showHistory();};
$('erase').onclick=async()=>{
  if(historyList.length&&!confirm('删除本机所有已保存的解析历史？'))return;
  if(ext)await chrome.storage.local.remove('historyList');
  historyList=[];showHistory();
};
$('query').oninput=$('kind').onchange=render;
$('fold').onclick=()=>{collapsed=!collapsed;render();};
$('copyAll').onclick=()=>copy(visible.filter(r=>!r.error).map(r=>/;\s*$/.test(r.sql)?r.sql:r.sql+(/--|#/.test(r.sql)?'\n;':';')).join('\n\n'));
$('pop').onclick=async()=>{
  const key='view-'+crypto.randomUUID();
  try{
    await chrome.storage.session.set({[key]:{raw,rows:snapshot?rows:null,prefs:settings(),query:$('query').value,kind:$('kind').value}});
    await chrome.tabs.create({url:chrome.runtime.getURL('index.html#'+key)});
  }catch{toast('无法打开本批结果，请减少日志量后重试');}
};
function apply(p={}){
  $('db').value=p.db||'mysql';$('format').checked=p.format!==false;
  $('mask').checked=!!p.mask;$('remember').checked=!!p.remember;
}
async function init(){
  if(!ext){
    $('pop').hidden=$('historyBtn').hidden=true;render();return;
  }
  const {historyList:list,prefs:p}=await chrome.storage.local.get(['prefs','historyList']);
  historyList=list||[];apply(p);
  const hash=location.hash.slice(1);
  const key=/^(view-[a-f0-9-]+|inbox\d+)$/.test(hash)?hash:'inbox'+(await chrome.windows.getCurrent()).id;
  let last;
  async function consume(){
    const item=(await chrome.storage.session.get(key))[key];
    if(!item||last===(item.id||key))return;
    last=item.id||key;
    await chrome.storage.session.remove(key);
    if(item.text){load(item.text);return;}
    apply(item.prefs);raw=item.raw;$('input').value=safe(raw);
    $('query').value=item.query;$('kind').value=item.kind;
    if(item.rows){rows=item.rows;snapshot=true;$('db').disabled=$('format').disabled=true;render();}
    else run(false);
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='session'&&!hash&&changes[key]?.newValue)consume();
    if(area==='local'&&changes.historyList){historyList=changes.historyList.newValue||[];showHistory();}
    if(area==='local'&&changes.prefs?.newValue){
      const p=changes.prefs.newValue;
      $('remember').checked=p.remember;
      if($('mask').checked!==p.mask){
        $('mask').checked=p.mask;$('input').value=safe(raw);render();
      }
    }
  });
  render();await consume();
}
init().catch(()=>toast('浏览器存储不可用，请重新打开插件'));
