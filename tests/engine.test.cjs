const test=require('node:test'),a=require('node:assert/strict'),{parse,mask}=require('../engine.js');
const sample="select (case when patient_type = '2' and (patient_card_no is null or patient_card_no = '') then guar_card_no else patient_card_no end) patient_card_no, * from patient_info where patient_code = ?";
const prefix="2026-12-23 14:58:02,905 [DEBUG] [http-nio-7084-exec-4] [abc] io.demo.HosInfoApiDao.getPatientInfoById [BaseJdbcLogger.java : 137] ==> ";
const log=(q,p,pre='')=>pre+'Preparing: '+q+'\n'+pre+'Parameters: '+p;
const sql=(q,p,d='mysql')=>parse(log(q,p),d,false)[0].sql;
for(const pre of ['','==> ',prefix,'2026-12-22 DEBUG 1234 --- [nio-888] a.b.Mapper.find : ==> ']){
  test('prefix '+pre.slice(0,25),()=>{
    const r=parse(log(sample,'0012345678901234567(String)',pre))[0];
    a.match(r.sql,/patient_code = '0012345678901234567'$/);
    if(pre===prefix)a.match(r.name,/getPatientInfoById/);
  });
}
test('markdown escapes',()=>a.match(parse(log(sample.replace('*','\\*')+'\\\n\\\n\\','002(String)',prefix))[0].sql,/FROM patient_info/));
test('multiline',()=>a.equal(sql('select ?,\n ?','A(String),\n 2(Long)'),"select 'A',\n 2"));
test('json',()=>{
 const arr=log('select ?','1(Integer)').split('\n').map(message=>({message,traceId:'a'}));
 for(const data of [JSON.stringify(arr),arr.map(x=>JSON.stringify(x)).join('\n'),JSON.stringify({message:log('select ?','1(Integer)')},null,2)])
 a.equal(parse(data)[0].sql,'SELECT 1');
});
test('interleaved',()=>{
 const r=parse('[t] [a] Preparing: select ?\n[t] [b] Preparing: update t set a=?\n[t] [b] Parameters: 2(Integer)\n[t] [a] Parameters: 1(Integer)');
 a.deepEqual(r.map(x=>x.sql),['SELECT 1','UPDATE t\nSET a=2']);
});
test('ambiguous',()=>a.ok(parse('Preparing: select ?\nPreparing: select ?\nParameters: 2(Integer)\nParameters: 1(Integer)').every(x=>x.error)));
test('missing',()=>a.ok(parse('Preparing: select ?')[0].error));
test('mismatch',()=>a.ok(parse(log('select ?,?','4(Long)'))[0].error));
test('no params',()=>a.equal(sql('select 1',''),'select 1'));
test('unknown',()=>a.ok(parse(log('select ?','a(Blob)'))[0].error));
test('numeric validation',()=>a.ok(parse(log('select ?','1 or 1=1(Integer)'))[0].error));
test('negative',()=>a.equal(sql('select a-?','-1(Integer)'),'select a-(-1)'));
test('quotes and comments',()=>a.equal(sql("select '?', ? /* ? */ -- ?\nfrom t","O'Brien, A(String)"),"select '?', 'O''Brien, A' /* ? */ -- ?\nfrom t"));
test('PG dollar',()=>a.equal(sql('select $$?$$, ?','true(Boolean)','postgres'),'select $$?$$, TRUE'));
test('Oracle q',()=>a.equal(sql("select q'[?]', ?","false(Boolean)",'oracle'),"select q'[?]', 0"));
test('SQL Server',()=>a.equal(sql('select [?], ?','中文(String)','sqlserver'),"select [?], N'中文'"));
test('mask',()=>a.equal(mask('13900001111 00000000000000000X'),'139****1111 000***********000X'));
for(const d of ['mysql','oracle','postgres','sqlserver']){
 test(d+' types',()=>{
  const r=sql('select ?, ?, ?, ?, ?, ?, ?', "0012345678901234567(String), null, 10000000000000.000002(BigDecimal), 2026-01-01(Date), (String), O'Reilly(String), 2026-01-01 12:00:00(Timestamp)",d);
  for(const x of ["'0012345678901234567'",'NULL','10000000000000.000002',"'2026-01-01'","''","O''Reilly","'2026-01-01 12:00:00'"])a.ok(r.includes(x),r);
 });
}
test('collapsed browser selection',()=>a.equal(parse('==> Preparing: select ? ==> Parameters: 002(String)')[0].sql,"SELECT '002'"));
