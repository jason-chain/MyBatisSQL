'use strict';
const Engine = (() => {
  // Keep identifiers and values as text. Never round-trip JDBC numbers through Number.
  const mask = s => s.replace(/(?<!\d)(1[3-9]\d)[ -](\d{4})[ -](\d{4})(?!\d)/g,'$1-****-$3').replace(/(?<!\d)(?:\d{17}[\dxX]|\d{15,20}|1[3-9]\d{9})(?!\d)/g,
    x => x.slice(0,3)+'*'.repeat(x.length-7)+x.slice(-4));
  function events(input) {
    const out=[];
    let cur;
    function line(s,n,obj={}) {
      const m=/^(.*?)(Preparing|Parameters)\s*[:：] ?(.*)$/i.exec(s);
      if(!m) {
        if(!cur || !s.trim()) return;
        if(/^\s*(?:\d{4}-\d\d-\d\d[ T]|\d\d:\d\d:\d\d|\[?(?:INFO|WARN|ERROR|DEBUG|TRACE)\b|<==|==>|Total:|Updates:|Columns:|Row:)/i.test(s) ||
           (cur.params && /(?:\(\w+\)|\bnull)\s*$/.test(cur.body))) cur=null;
        else cur.body+='\n'+s;
        return;
      }
      const prefix=m[1], parts=Array.from(prefix.matchAll(/\[([^\]]+)\]/g),x=>x[1].trim())
        .filter(x=>!/^(?:DEBUG|INFO|TRACE|WARN|ERROR|.*\.java\s*:.*|\d{4}-\d\d-.*)$/.test(x));
      const mapper=prefix.match(/([\w$]+(?:\.[\w$]+)+)\s*(?:\[[^\]]*\]\s*)?(?::\s*)?(?:=+>\s*)?$/)?.[1];
      const thread=obj.thread_name||obj.thread||parts[0]||'';
      const trace=obj.traceId||obj.trace_id||obj.mdc?.traceId||parts.slice(1).join('|');
      const name=String(mapper||obj.logger_name||obj.logger||'');
      cur={n,params:m[2].toLowerCase()==='parameters',body:m[3],name,
        key:JSON.stringify([thread,trace,name])};
      out.push(cur);
    }
    function read(s,n) {
      if(s.trimStart().startsWith('{')||s.trimStart().startsWith('[{')) {
        let obj;
        try { obj=JSON.parse(s); } catch {}
        if(obj) {
          cur=null;
          for(const item of [obj].flat()) {
            if(typeof item?.message==='string') item.message.split(/\r?\n/).forEach(t=>line(t,n,item));
            cur=null;
          }
          return;
        }
      }
      line(s,n);
    }
    // Markdown copied from chat may contain escaped wildcards and line breaks.
    const src=input.replace(/(Preparing:.*?,\s*)\\\*(?=\s+from\b)/ig,'$1*')
      .replace(/(Preparing:.*?\?)\\[ \t]*(?=\r?\n)/ig,'$1')
      .replace(/^[ \t]*\\[ \t]*\r?$/gm,'')
      .replace(/\x1b\[[0-9;]*m/g,'').replace(/\r\n?/g,'\n').trimEnd();
    if(/^\s*[\[{]/.test(src)) {
      try { const obj=JSON.parse(src); if(obj.message||Array.isArray(obj)){read(JSON.stringify(obj),1);return out;} } catch {}
    }
    // The browser may flatten an entire log page. Split on logger headers,
    // including damaged dates, without splitting timestamps in SQL or parameters.
    function readPhysicalLine(s,i){
      if(!/^\s*(?:\{|\[\s*\{)/.test(s)){
        const header=/(?:^|[ \t]+)(?=(?:[\x00-\x08\x0b\x0c\x0e-\x1f][ \t]*)?(?:(?:\d{4}-\d\d-\d\d|-\d\d)[ T])?\d\d:\d\d:\d\d(?:[,.]\d{1,9})?[ \t]+\[(?:DEBUG|TRACE|INFO|WARN|ERROR)\][ \t]+\[)/gi;
        const parts=s.split(header);
        if(parts.length>1){
          for(const part of parts){
            if(!part.trim())continue;
            cur=null;
            read(part,i+1);
          }
          return;
        }
      }
      if(!s.trimStart().startsWith('{')&&/Preparing\s*:/i.test(s)&&/\s=+>\s*Parameters\s*:/i.test(s)){
        const pieces=s.split(/\s+(?==+>\s*Parameters\s*:)/i);
        if(pieces.length===2 && !/\b(?:DEBUG|INFO|TRACE)\b.*\b(?:DEBUG|INFO|TRACE)\b/.test(s)){
          const pre=pieces[0].match(/^(.*?)=+>\s*Preparing\s*:/i)?.[1]||'';
          read(pieces[0],i+1);read(pre+pieces[1],i+1);return;
        }
      }
      read(s,i+1);
    }
    src.split('\n').forEach(readPhysicalLine);
    return out;
  }

  function values(s) {
    if(!s.trim()) return [];
    const result=[];
    let pos=0;
    const end=/\(([\w.$\[\]]+)\)(?=,\s|,\S|\s*$)|null(?=,|\s*$)/g;
    for(const m of s.matchAll(end)) {
      if(!m[1] && m.index!==pos) continue;
      result.push({v:s.slice(pos,m.index),t:m[1]||'null'});
      pos=m.index+m[0].length;
      if(s[pos]===',') {
        pos++;
        if(s[pos]===' ') pos++;
        else if(s[pos]==='\n') pos+=s.slice(pos).match(/^\s*/)[0].length;
        if(pos===s.length) throw Error('参数列表不完整');
      }
    }
    if(!result.length||s.slice(pos).trim()) throw Error('参数缺少类型或日志被截断');
    return result;
  }
  function literal({v,t},db) {
    if(t==='null') return 'NULL';
    if(/^(Integer|Int|Byte|Short|Long|BigInteger|Float|Double|BigDecimal|Decimal|Number)$/i.test(t)) {
      if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v)) throw Error('数字格式异常');
      return v;
    }
    if(/^Boolean$/i.test(t)){
      if(!/^(true|false)$/i.test(v)) throw Error('布尔值异常');
      return ['oracle','sqlserver'].includes(db)?(/^true$/i.test(v)?'1':'0'):v.toUpperCase();
    }
    if(!/^(String|Character|Char|UUID|Date|Time|Timestamp|Datetime|LocalDate|LocalTime|LocalDateTime|OffsetDateTime|Instant|Enum|NString)$/i.test(t))
      throw Error('无法确认参数类型 '+t);
    const date=/^(?:Local)?Date$/i.test(t),stamp=/^(Timestamp|(?:Local)?DateTime)$/i.test(t);
    if(stamp) v=v.replace(/^(\d{4}-\d\d-\d\d)T/,'$1 ');
    if(db==='mysql') v=v.replaceAll('\\','\\\\');
    const q="'"+v.replaceAll("'","''")+"'";
    if(['oracle','postgres'].includes(db)){
      if(date && /^\d{4}-\d\d-\d\d$/.test(v)) return 'DATE '+q;
      if(stamp && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/.test(v)) return 'TIMESTAMP '+q;
    }
    return (db==='sqlserver' && /string|char/i.test(t)?'N':'')+q;
  }

  const keywords=new Set(('select distinct from where and or not in exists is like between null true false join inner outer left right full cross on having group by order asc desc limit offset fetch rows only insert into values update set delete returning as case when then else end with recursive union all except intersect over partition top for date timestamp').split(' '));
  // Skip quoted identifiers, comments and strings before finding bind markers.
  function lex(s,db) {
    let i=0;
    const tokens=[];
    const basic=/\s+|[\p{L}_$][\p{L}\p{N}_$]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|./uy;
    while(i<s.length){
      const start=i,c=s[i],pair=s.slice(i,i+2);
      let k='plain';
      if(pair==='--'||(db==='mysql'&&c==='#')){
        i=s.indexOf('\n',i);if(i<0)i=s.length; k='line';
      } else if(pair==='/*'){
        let depth=1;i+=2;
        while(i<s.length&&depth){
          if(s.startsWith('*/',i)){depth--;i+=2;}
          else if(['postgres','sqlserver'].includes(db)&&s.startsWith('/*',i)){depth++;i+=2;}
          else i++;
        }
        if(depth)throw Error('注释未闭合');k='comment';
      } else if(c==="'"||c==='"'||c==='`'||(db==='sqlserver'&&c==='[')){
        const close=c==='['?']':c;
        const esc=db==='mysql'||(db==='postgres'&&/[eE]/.test(s[i-1]||'')&&c==="'");
        i++;
        for(;;){
          if(i>=s.length) throw Error('引号未闭合');
          if(esc&&s[i]==='\\'){i+=2;continue;}
          if(s[i++]===close){if(s[i]!==close)break;i++;}
        }
        k='str';
      } else if(db==='postgres'&&c==='$'&&/^\$(?:\w+)?\$/.test(s.slice(i))){
        const tag=s.slice(i).match(/^\$\w*\$/)[0];
        i=s.indexOf(tag,i+tag.length);if(i<0)throw Error('美元引号未闭合');i+=tag.length;k='str';
      } else if(db==='oracle'&&/^q'./i.test(s.slice(i,i+3))){
        const a=s[i+2],b=({'[':']','(':')','{':'}','<':'>'})[a]||a;
        i=s.indexOf(b+"'",i+3);if(i<0)throw Error('引号未闭合');i+=2;k='str';
      } else {
        basic.lastIndex=i;
        const word=basic.exec(s)[0];i+=word.length;
        if(/^\s/.test(word)) k='ws';
        else if(c==='?')k='bind';
        else if(keywords.has(word.toLowerCase()))k='kw';
        else if(/^[\d.]/.test(word)&&word!=='.')k='num';
      }
      tokens.push({k,x:s.slice(start,i)});
    }
    return tokens;
  }
  function pretty(tokens) {
    let depth=0,clause='',gap='',last='',between=false,sql='';
    for(const {x,k} of tokens){
      if(k==='ws'){if(gap!=='\n')gap=x.includes('\n')?'\n':' ';continue;}
      const w=k==='kw'?x.toUpperCase():x;
      if(w===')')depth=Math.max(0,depth-1);
      if(k==='kw'&&/^(SELECT|FROM|WHERE|ORDER|GROUP|HAVING|LIMIT|UNION|RETURNING|SET|VALUES|JOIN|LEFT|INNER|RIGHT|FULL|CROSS|OFFSET|AND|OR|WHEN|ELSE)$/.test(w)
         && !(w==='JOIN'&&/^(LEFT|INNER|RIGHT|FULL|CROSS|OUTER)$/.test(last)) && !(w==='AND'&&between) && last!=='(' && last!=='.' && gap){
        gap='\n';
      }
      if(k==='kw'&&/^(SELECT|FROM|WHERE|SET|VALUES|ORDER|GROUP)$/.test(w)&&!depth)clause=w;
      if(w==='BETWEEN')between=true;
      if(w==='AND')between=false;
      if(last===','&&!depth&&['SELECT','SET'].includes(clause))gap='\n';
      if(sql) sql+=gap==='\n'?'\n'+'  '.repeat(Math.min(12,depth+Number(last===','||/^(AND|OR|WHEN|ELSE)$/.test(w)))):gap;
      sql+=w;gap=k==='line'?'\n':'';last=w;
    }
    return sql;
  }
  function parse(input,db='mysql',format=true){
    const pending=new Map(),rows=[];
    for(const e of events(input)){
      if(!e.params){
        const row={n:e.n,name:e.name,raw:e.body.trim(),error:'缺少 Parameters 记录'};
        rows.push(row);
        const q=pending.get(e.key)||[];
        if(q.length){q[0].error=row.error='存在多个候选 SQL，无法唯一配对';}
        q.push(row);pending.set(e.key,q);
        continue;
      }
      const q=pending.get(e.key);
      if(!q?.length){rows.push({n:e.n,name:e.name,params:e.body,error:'缺少匹配的 Preparing 记录'});continue;}
      const row=q.shift();row.params=e.body;row.pn=e.n;
      if(!q.length)pending.delete(e.key);
      if(!row.error.startsWith('缺少'))continue;
      try {
        if(!row.raw)throw Error('SQL 为空');
        const tokens=lex(row.raw,db),args=values(e.body),count=tokens.filter(t=>t.k==='bind').length;
        if(count!==args.length)throw Error('占位符 '+count+' 个，参数 '+args.length+' 个');
        let index=0,level=0;
        for(const t of tokens){
          if(t.k==='bind'){
            t.x=literal(args[index++],db);
            if(t.x.startsWith('-')) t.x='('+t.x+')';
            t.k='value';
          }
          if(t.x==='(')level++;if(t.x===')')level--;
          if(!level&&!row.type&&/^(select|update|insert|delete)$/i.test(t.x))row.type=t.x.toUpperCase();
        }
        if(level!==0)throw Error('SQL 括号不匹配');
        const sql=tokens.map(t=>t.x).join('');
        row.sql=format?pretty(lex(sql,db)):sql;
        row.type ||= 'SQL';row.error='';
      } catch(err){row.error=err.message;}
    }
    return rows;
  }
  return {parse,lex,mask};
})();
if(typeof module!=='undefined')module.exports=Engine;
