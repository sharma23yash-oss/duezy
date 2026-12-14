// Runs the real migrations in a temporary in-memory database and tries to
// break the access rules as each role. Needs no Supabase project.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'
const db = new PGlite(); let bad=0,n=0
const ok=(name,c,x='')=>{n++; if(!c)bad++; console.log((c?'PASS ':'FAIL ')+name,c?'':JSON.stringify(x))}
const SETUP=`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`
await db.exec(SETUP)
const dir=new URL('../supabase/migrations/',import.meta.url)
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(new URL(f,dir),'utf8'))
const u=i=>`00000000-0000-0000-0000-0000000000${i}`
const [AD,L1,L2,A1,A2,B1,B2,A3,O1,O2,R1,R2,R3,N1,N2,N3]=[10,11,12,13,14,15,16,17,21,22,31,32,33,41,42,43].map(u)
const clock=t=>db.exec(`create or replace function private.current_ts() returns timestamptz language sql volatile set search_path='' as $$select '${t}+05:30'::timestamptz$$`)
await db.exec(`insert into auth.users select unnest(array['${[AD,L1,L2,A1,A2,B1,B2,A3].join("','")}']::uuid[]);
insert into organizations(id,name) values('${O1}','Demo One'),('${O2}','Demo Two');
insert into profiles(id,role,org_id,full_name) values('${AD}','admin',null,'Ad'),('${L1}','lender','${O1}','L1'),('${L2}','lender','${O2}','L2'),('${A1}','agent','${O1}','Agent One'),('${A2}','agent','${O2}','A2'),('${A3}','agent','${O1}','A3'),('${B1}','borrower',null,'B1'),('${B2}','borrower',null,'B2');
insert into borrowers(id,org_id,user_id,external_ref,full_name) values('${R1}','${O1}','${B1}','r1','B1'),('${R2}','${O2}','${B2}','r2','B2'),('${R3}','${O1}',null,'r3','B3');
insert into borrower_phones values('${R1}','+910000000001'),('${R2}','+910000000002');
insert into loans(id,org_id,borrower_id,assigned_agent_id,loan_number,principal_paise,outstanding_paise) values('${N1}','${O1}','${R1}','${A1}','D1',100,90),('${N2}','${O2}','${R2}','${A2}','D2',100,90),('${N3}','${O1}','${R3}',null,'D3',100,90);`)
const as=async(id,sql,role='authenticated')=>{await db.exec(`set request.uid='${id}'; set role ${role}`);try{return (await db.query(sql)).rows}catch(e){return 'ERR '+e.message}finally{await db.exec('reset role')}}
const pause=async(id,ids,on=true)=>{const r=await as(id,`select set_loans_paused('{${ids}}',${on}) x`);return Array.isArray(r)?r[0].x:r}
// The older tests start many contacts a day, so they run with high limits.
await db.exec('update organizations set daily_contact_limit=10, weekly_contact_limit=70')
const cnt=async(id,t)=>{const r=await as(id,`select * from ${t}`);return Array.isArray(r)?r.length:r}
for(const [w,id,e] of [['admin',AD,0],['lender1',L1,2],['lender2',L2,1],['agent1',A1,1],['unassigned agent',A3,0],['borrower1',B1,1]]){
 const l=await cnt(id,'loans'),b=await cnt(id,'borrowers');ok(`${w} sees ${e} loans/borrowers`,l===e&&b===e,[l,b])}
for(const [w,id] of [['admin',AD],['lender',L1],['agent',A1],['borrower',B1]]) for(const t of ['borrower_phones','caller_codes']){const r=await cnt(id,t);ok(`${w} denied ${t}`,String(r).includes('denied'),r)}
let r=await as('','select * from loans','anon');ok('signed-out denied loans',String(r).includes('denied'),r)
r=await as('',`select verify_caller('1')`,'anon');ok('signed-out denied functions',String(r).includes('denied'),r)
r=await as(A1,`update profiles set role='admin' where id='${A1}'`);ok('cannot change own role',String(r).includes('denied'),r)
r=await pause(L1,[N2]);ok('lender cannot pause other lender loan',r.count===0&&(await as(L2,'select status from loans'))[0].status==='active',r)
r=await as(L1,`update loans set status='paused' where id='${N1}'`);ok('status cannot be written directly',String(r).includes('denied'),r)
r=await as(L1,`update loans set outstanding_paise=0 where id='${N1}'`);ok('lender cannot edit amounts directly',String(r).includes('denied'),r)
const asg=async(id,ids,ag)=>{const r=await as(id,`select assign_loans('{${ids}}',${ag?`'${ag}'`:'null'}) x`);return Array.isArray(r)?r[0].x:r}
r=await as(L1,`update loans set assigned_agent_id='${A3}' where id='${N1}'`);ok('agent cannot be changed without assign_loans',String(r).includes('denied'),r)
for(const [w,id,ids,ag] of [['another lender agent',L1,[N1],A2],['a non-agent',L1,[N1],L1],['by an agent',A1,[N1],A1],['no loans',L1,[],A1]]){r=await asg(id,ids,ag);ok(`assign refused: ${w}`,String(r).startsWith('ERR'),r)}
r=await asg(L1,[N3,N2],A3);ok('assign changes own loans only',r===1&&(await cnt(A3,'loans'))===1,r)
ok('assignment is logged',(await cnt(L1,"audit_log where action='loans_assigned'"))===1)
const call=async(id,l)=>{const r=await as(id,`select start_contact('${l}','call') x`);return Array.isArray(r)?r[0].x:r}
const ver=async(id,c)=>{const r=await as(id,`select verify_caller('${c}') x`);return Array.isArray(r)?r[0].x:r}
for(const [t,e] of [['07:59:59',false],['08:00:00',true],['18:59:59',true],['19:00:00',false],['23:30:00',false]]){await clock('2026-12-14 '+t);r=await call(A1,N1);ok(`${t} IST allowed=${e}`,r.allowed===e&&!!r.phone===e,r)}
ok('refusals logged',(await cnt(L1,"audit_log where action='contact_blocked'"))===3)
r=await as('',`insert into contact_attempts(org_id,loan_id,agent_id,channel,started_at) values('${O1}','${N1}','${A1}','call','2026-12-14 12:00+05:30')`,'service_role');ok('server key also blocked at night',String(r).includes('8 am'),r)
await clock('2026-12-14 12:00:00')
r=await as(A1,`insert into contact_attempts(org_id,loan_id,agent_id,channel,started_at) values('${O1}','${N1}','${A1}','call',now())`);ok('agent cannot insert contact directly',String(r).includes('denied'),r)
for(const [w,id,l] of [['other agent',A2,N1],['lender',L1,N1],['borrower',B1,N1]]){r=await call(id,l);ok(`${w} cannot start contact`,String(r).startsWith('ERR'),r)}
r=await call(A3,N3);ok('no phone -> refused',r.reason==='no_phone',r)
const c1=await call(A1,N1),c2=await call(A1,N1)
ok('wrong borrower cannot use code',!(await ver(B2,c2.code)).verified)
if(c1.code!==c2.code)ok('older code cancelled',!(await ver(B1,c1.code)).verified)
r=await ver(B1,c2.code);ok('genuine code works',r.verified&&r.agent_name==='Agent One',r)
ok('reuse fails',!(await ver(B1,c2.code)).verified)
const c3=await call(A1,N1);await clock('2026-12-14 12:10:00');ok('expired fails',!(await ver(B1,c3.code)).verified)
for(let i=0;i<2;i++)await ver(B1,'x')
const c4=await call(A1,N1);r=await ver(B1,c4.code);ok('locked after 5 wrong',r.reason==='too_many_attempts',r)
await clock('2026-12-14 12:26:00');const c5=await call(A1,N1);ok('unlocks after 15 min',(await ver(B1,c5.code)).verified)
r=(await as(A1,`select record_outcome('${c5.attempt_id}','spoke','private note') x`))[0].x;ok('agent records outcome',r.saved===true,r)
ok('borrower sees no contact notes',(await cnt(B1,'contact_attempts'))===0)
ok('borrower sees only own lender',(await cnt(B1,'organizations'))===1)
ok('admin sees contact log',(await cnt(AD,'contact_attempts'))>0)
// contact log and disputes
const total=(await db.query(`select count(*)::int n from contact_attempts where loan_id='${N1}'`)).rows[0].n
r=await as(B1,'select * from my_contact_log()');ok('borrower sees every contact on their loan',r.length===total&&total>0,r)
ok('log hides agent notes',!JSON.stringify(r).includes('private note'))
for(const [w,id] of [['other borrower',B2],['lender',L1],['agent',A1],['admin',AD]]){r=await as(id,'select * from my_contact_log()');ok(`${w} gets empty borrower log`,r.length===0,r)}
const disp=async(id,a)=>{const r=await as(id,`select dispute_contact('${a}','too_frequent','  called twice ') x`);return Array.isArray(r)?r[0].x:r}
for(const [w,id] of [['other borrower',B2],['agent',A1],['lender',L1]]){r=await disp(id,c5.attempt_id);ok(`${w} cannot dispute`,String(r).startsWith('ERR'),r)}
r=await disp(B1,c5.attempt_id);ok('borrower can dispute',r.disputed===true,r)
r=await disp(B1,c5.attempt_id);ok('second dispute refused',r.reason==='already_disputed',r)
r=(await as(B1,'select * from my_contact_log()')).filter(x=>x.disputed_at);ok('dispute shows in log',r.length===1&&r[0].dispute_details==='called twice',r)
for(const [w,id,e] of [['lender',L1,1],['other lender',L2,0],['admin',AD,1],['agent',A1,0]]) ok(`${w} sees ${e} disputes`,(await cnt(id,'contact_disputes'))===e)
r=await as(B1,`insert into contact_disputes(contact_attempt_id,org_id,raised_by,reason) values('${c4.attempt_id}','${O1}','${B1}','other')`);ok('cannot write disputes directly',String(r).includes('denied'),r)
for(const f of ['my_contact_log()',`dispute_contact('${c5.attempt_id}','other')`]){r=await as('',`select ${f}`,'anon');ok(`signed-out denied ${f.split('(')[0]}`,String(r).includes('denied'),r)}
await pause(L1,[N1]);r=await call(A1,N1);ok('paused loan refused',r.reason==='loan_not_active',r)
// CSV import
await db.exec(`update loans set assigned_agent_id='${A1}' where id='${N1}'`)
const row=(loan,ref,x={})=>({loan_number:loan,borrower_ref:ref,borrower_name:'New '+ref,phone:'+910000000099',principal_paise:500,outstanding_paise:400,overdue_paise:50,next_due_date:'2027-01-05',...x})
const imp=async(id,rows,errs=[])=>{const r=await as(id,`select import_loans('t.csv','${JSON.stringify(rows)}','${JSON.stringify(errs)}') x`);return Array.isArray(r)?r[0].x:r}
for(const [w,id] of [['agent',A1],['borrower',B1],['admin',AD]]){r=await imp(id,[row('X1','x1')]);ok(`${w} cannot import`,String(r).startsWith('ERR'),r)}
r=await imp(L1,[row('D1','r1'),row('X1','x1'),row('X2','x1',{next_due_date:null})],[{row:5,problems:['bad']}]);ok('import adds, updates and counts',r.created===2&&r.updated===1&&r.skipped===1,r)
r=(await db.query(`select * from loans where id='${N1}'`)).rows[0];ok('update keeps agent and status',Number(r.outstanding_paise)===400&&r.status==='paused'&&r.assigned_agent_id===A1,r)
ok('one borrower for two loans',(await cnt(L1,`borrowers where external_ref='x1'`))===1)
ok('same loan number at another lender untouched',(await imp(L2,[row('X1','x1')])).created===1&&(await cnt(L1,`loans where loan_number='X1'`))===1)
const before=await cnt(L1,'loans')
for(const [w,rows] of [['loan of another borrower',[row('Y1','y1'),row('D1','x1')]],['overdue above outstanding',[row('Y1','y1',{overdue_paise:401})]],['bad phone',[row('Y1','y1',{phone:'123'})]],['repeated loan',[row('Y1','y1'),row('Y1','y1')]],['empty list',[]]]){r=await imp(L1,rows);ok(`${w}: refused, nothing saved`,String(r).startsWith('ERR')&&(await cnt(L1,'loans'))===before&&(await cnt(L1,`borrowers where external_ref='y1'`))===0,r)}
r=await as(L1,`select * from existing_loans(array['D1','D2','nope'])`);ok('existing_loans shows own lender only',r.length===1&&r[0].borrower_ref==='r1',r)
ok('lender sees own imports only',(await cnt(L1,'csv_imports'))===1&&(await cnt(L2,'csv_imports'))===1&&(await cnt(A1,'csv_imports'))===0)
for(const f of [`import_loans('a','[]','[]')`,`existing_loans(array['D1'])`]){r=await as('',`select ${f}`,'anon');ok(`signed-out denied ${f.split('(')[0]}`,String(r).includes('denied'),r)}
// lender dashboard
const fn=async(id,f)=>as(id,`select * from ${f}`)
r=(await fn(L1,'lender_summary()'))[0].lender_summary;const own=(await db.query(`select count(*)::int n,sum(outstanding_paise)::int o,count(*) filter(where assigned_agent_id is null)::int u from loans where org_id='${O1}'`)).rows[0]
ok('totals match own loans',r.open_loans===own.n&&r.outstanding_paise===own.o&&r.unassigned_loans===own.u,r)
const ll=async(id,a='')=>(await fn(id,`lender_loans(${a})`)).map(x=>x.loan_number)
ok('loan list is own lender only',(await ll(L1)).length===own.n&&!(await ll(L1)).includes('D2'))
ok('search by name and number',(await ll(L1,`p_search=>'NEW X'`)).join()==='X1,X2'&&(await ll(L1,`p_search=>'d3'`)).join()==='D3')
ok('search treats % as text',(await ll(L1,`p_search=>'%'`)).length===0)
ok('filters',(await ll(L1,`p_status=>'paused'`)).join()==='D1'&&(await ll(L1,`p_agent_id=>'${A3}'`)).join()==='D3'&&(await ll(L1,'p_unassigned=>true')).join()==='X1,X2'&&!(await ll(L1,'p_overdue=>true')).includes('D3'))
r=await fn(L1,'lender_loans(p_limit=>1,p_offset=>1)');ok('pages keep the full count',r.length===1&&Number(r[0].total_count)===own.n,r)
r=await fn(L1,'recent_contacts(100)');ok('recent contacts with dispute',r.length===total&&r.filter(x=>x.dispute_reason).length===1,r.length)
ok('other lender sees no contacts',(await fn(L2,'recent_contacts()')).length===0)
r=await asg(L1,[N3],null);ok('unassign removes agent access',r===1&&(await cnt(A3,'loans'))===0,r)
await db.exec(`update profiles set active=false where id='${A3}'`);r=await asg(L1,[N3],A3);ok('deactivated agent cannot be assigned',String(r).startsWith('ERR'),r)
await db.exec(`update loans set status='closed' where id='${N3}'`);ok('closed loans: not assignable, not in totals',(await asg(L1,[N3],A1))===0&&(await fn(L1,'lender_summary()'))[0].lender_summary.open_loans===own.n-1)
for(const f of ['lender_summary()','lender_loans()','recent_contacts()',`assign_loans('{${N1}}',null)`]){r=await as('',`select ${f}`,'anon');ok(`signed-out denied ${f.split('(')[0]}`,String(r).includes('denied'),r)}
// dispute replies
const did=(await db.query('select id from contact_disputes')).rows[0].id
const ans=async(id,reply,resolve=false)=>{const r=await as(id,`select answer_dispute('${did}',${reply===null?'null':`'${reply}'`},${resolve}) x`);return Array.isArray(r)?r[0].x:r}
const logged=async()=>(await as(B1,'select * from my_contact_log()')).find(x=>x.disputed_at)
const listed=async(id,a='')=>as(id,`select * from lender_disputes(${a})`)
r=await listed(L1);ok('lender reads the borrower details',r.length===1&&r[0].details==='called twice'&&r[0].borrower_name==='New r1'&&r[0].agent_name==='Agent One'&&r[0].status==='open',r)
for(const [w,id] of [['other lender',L2],['agent',A1],['borrower',B1],['admin',AD]]){r=await listed(id);ok(`${w} gets empty dispute list`,r.length===0,r);r=await ans(id,'hello',true);ok(`${w} cannot answer`,String(r).startsWith('ERR'),r)}
r=await as(L1,`update contact_disputes set reply='x' where id='${did}'`);ok('lender cannot write disputes directly',String(r).includes('denied'),r)
ok('borrower sees open',(await logged()).dispute_status==='open')
r=await ans(L1,null,true);ok('cannot resolve without a reply',r.reason==='reply_needed',r)
r=await ans(L1,' \n ',true);ok('blank reply refused',r.reason==='reply_needed',r)
r=await ans(L1,'x'.repeat(1001));ok('long reply refused',String(r).startsWith('ERR'),r)
r=await ans(L1,' We spoke to the agent ');ok('lender can reply',r.saved===true,r)
r=await logged();ok('borrower sees the reply',r.dispute_status==='replied'&&r.dispute_reply==='We spoke to the agent'&&!!r.dispute_replied_at&&!r.dispute_resolved_at,r)
r=await ans(L1,'changed');ok('reply cannot be changed',r.reason==='already_replied',r)
r=await ans(L1,null,true);ok('lender can resolve after replying',r.saved===true,r)
r=await logged();ok('borrower sees resolved, reply kept',r.dispute_status==='resolved'&&r.dispute_reply==='We spoke to the agent'&&!!r.dispute_resolved_at,r)
r=await ans(L1,'again',true);ok('resolved dispute is final',r.reason==='already_resolved',r)
ok('resolved moves to the resolved list',(await listed(L1)).length===0&&(await listed(L1,'true')).length===1)
r=(await fn(L1,'recent_contacts(100)')).filter(x=>x.dispute_status);ok('recent contacts show the status',r.length===1&&r[0].dispute_status==='resolved',r)
ok('agent still sees no disputes',(await cnt(A1,'contact_disputes'))===0)
ok('reply and resolve are logged',(await cnt(L1,"audit_log where action in ('dispute_replied','dispute_resolved')"))===2)
await db.exec(`update contact_disputes set reply=null,replied_at=null,replied_by=null,resolved_at=null,resolved_by=null`)
r=await ans(L1,'Sorry',true);ok('reply and resolve together',r.saved===true&&(await logged()).dispute_status==='resolved',r)
for(const f of ['lender_disputes()',`answer_dispute('${did}','x',true)`,'my_contact_log()','recent_contacts()']){r=await as('',`select ${f}`,'anon');ok(`signed-out still denied ${f.split('(')[0]}`,String(r).includes('denied'),r)}
// promises to pay
r=await pause(L1,[N1],false);ok('lender can resume a loan',r.count===1&&r.held===0,r)
const rec=async(id,a,o,on='null',amt='null',notes='null')=>{const r=await as(id,`select record_outcome('${a}','${o}',${notes},${on==='null'?on:`'${on}'`},${amt}) x`);return Array.isArray(r)?r[0].x:r}
const start=async()=>(await call(A1,N1)).attempt_id
const oc=async a=>(await db.query(`select outcome,notes from contact_attempts where id='${a}'`)).rows[0]
await clock('2026-12-14 12:30:00');const pa=await start()
for(const [w,on,amt,why] of [['no date','null',100,'promise_needed'],['no amount','2026-12-14','null','promise_needed'],['yesterday','2026-12-13',100,'date_past'],['zero amount','2026-12-14',0,'amount_invalid'],['above outstanding','2026-12-14',401,'amount_too_high']]){r=await rec(A1,pa,'promised_to_pay',on,amt);ok(`promise refused: ${w}`,r.reason===why&&(await oc(pa)).outcome==='pending',r)}
r=await as(A1,`update contact_attempts set outcome='promised_to_pay' where id='${pa}'`);ok('outcome cannot be written directly',String(r).includes('denied'),r)
for(const [w,id] of [['other agent',A2],['lender',L1],['borrower',B1],['admin',AD]]){r=await rec(id,pa,'spoke');ok(`${w} cannot record an outcome`,String(r).startsWith('ERR'),r)}
r=await rec(A1,pa,'promised_to_pay','2026-12-14',400,`'private promise note'`);ok('promise saved: today, full balance',r.saved===true&&(await oc(pa)).outcome==='promised_to_pay',r)
r=await rec(A1,pa,'spoke');ok('saved outcome is final',r.reason==='already_recorded',r)
const pb=await start();await rec(A1,pb,'promised_to_pay','2026-12-16',150)
const pc=await start();r=await rec(A1,pc,'spoke','2026-12-20',100);ok('other outcomes make no promise',r.saved===true&&(await cnt(L1,'promises'))===2,r)
const pid=async a=>(await db.query(`select id from promises where contact_attempt_id='${a}'`)).rows[0].id,P1=await pid(pa),P2=await pid(pb)
for(const [w,id,e] of [['lender',L1,2],['other lender',L2,0],['assigned agent',A1,2],['other agent',A2,0],['borrower (uses my_promises)',B1,0],['admin',AD,0]]) ok(`${w} sees ${e} promises`,(await cnt(id,'promises'))===e)
for(const [w,id] of [['lender',L1],['agent',A1],['borrower',B1]]) for(const q of [`update promises set result='kept'`,`insert into promises(org_id) values('${O1}')`,'delete from promises']){r=await as(id,q);ok(`${w} cannot ${q.split(' ')[0]} promises directly`,String(r).includes('denied'),r)}
const st=async(id,...s)=>(await as(id,`select * from lender_promises(array['${s.join("','")}'])`)).map(x=>x.id)
const tot=async id=>Object.fromEntries((await as(id,'select * from lender_promise_totals()')).map(x=>[x.state,[Number(x.promise_count),Number(x.amount_paise),Number(x.received_paise)]]))
ok('due today and upcoming',(await st(L1,'today')).join()===P1&&(await st(L1,'upcoming')).join()===P2)
r=await tot(L1);ok('totals by state',r.today.join()==='1,400,0'&&r.upcoming.join()==='1,150,0',r)
for(const [w,id] of [['other lender',L2],['agent',A1],['borrower',B1],['admin',AD]]) ok(`${w} gets no lender promise lists`,(await st(id,'today','upcoming')).length===0&&Object.keys(await tot(id)).length===0)
const fu=async id=>(await as(id,'select * from agent_follow_ups()')).map(x=>x.promise_id).join()
ok('agent follow-ups: today only',(await fu(A1))===P1)
for(const [w,id] of [['other agent',A2],['lender',L1],['borrower',B1]]) ok(`${w} gets no follow-ups`,(await fu(id))==='')
await db.exec(`update profiles set active=true where id='${A3}'`);await asg(L1,[N1],A3);ok('follow-up moves with the loan',(await fu(A1))===''&&(await fu(A3))===P1&&(await cnt(A1,'promises'))===0);await asg(L1,[N1],A1)
await pause(L1,[N1]);r=await call(A1,N1);ok('a promise does not bypass pause',r.reason==='loan_not_active',r);ok('paused loan stays in follow-ups, marked paused',(await as(A1,'select * from agent_follow_ups()'))[0].loan_status==='paused');await pause(L1,[N1],false)
await clock('2026-12-14 20:00:00');r=await call(A1,N1);ok('a promise does not bypass contact hours',r.reason==='outside_hours',r)
const mark=async(id,p,res,amt='null')=>{const r=await as(id,`select mark_promise('${p}',${res?`'${res}'`:'null'},${amt}) x`);return Array.isArray(r)?r[0].x:r}
for(const [w,id] of [['other lender',L2],['agent',A1],['borrower',B1],['admin',AD]]){r=await mark(id,P1,'kept');ok(`${w} cannot confirm payment`,String(r).startsWith('ERR'),r)}
await clock('2026-12-14 23:59:59');ok('still due today at 11:59 pm IST',(await st(L1,'today')).join()===P1)
for(const x of ['broken','partly_kept']){r=await mark(L1,P1,x,100);ok(`cannot mark ${x} before the day ends`,r.reason==='too_early',r)}
await clock('2026-12-15 00:00:00');ok('date passed at midnight IST, not broken by itself',(await st(L1,'to_confirm')).join()===P1&&(await st(L1,'broken')).length===0&&(await fu(A1))==='')
for(const x of [0,400,'null']){r=await mark(L1,P1,'partly_kept',x);ok(`partly kept refused with ${x}`,r.reason==='received_invalid',r)}
r=await mark(L1,P1,'partly_kept',250);ok('partly kept',r.saved===true&&(await tot(L1)).partly_kept.join()==='1,400,250',r)
r=await mark(L1,P1,'broken');ok('lender can correct to broken',r.saved===true&&(await tot(L1)).broken.join()==='1,400,0',r)
r=await mark(L1,P2,'kept');ok('can be kept early',r.saved===true&&(await tot(L1)).kept.join()==='1,150,150',r)
r=await mark(L1,P2,null);ok('mark can be cleared',r.saved===true&&(await st(L1,'upcoming')).join()===P2,r)
ok('every mark is logged',(await cnt(L1,"audit_log where action='promise_marked'"))===4)
ok('balance is not changed by marking',Number((await db.query(`select outstanding_paise o from loans where id='${N1}'`)).rows[0].o)===400)
r=await as(B1,'select *,promised_on::text d from my_promises()');ok('borrower sees date, amount and result',r.length===2&&r[1].d==='2026-12-14'&&Number(r[1].amount_paise)===400&&r[1].result==='broken',r)
ok('borrower promises hide agent notes',!JSON.stringify(r).includes('private promise note'))
for(const [w,id] of [['other borrower',B2],['lender',L1],['agent',A1],['admin',AD]]) ok(`${w} gets no borrower promises`,(await as(id,'select * from my_promises()')).length===0)
const dp=async(id,p,why='did_not_happen')=>{const r=await as(id,`select dispute_promise('${p}','${why}',' I never said this ') x`);return Array.isArray(r)?r[0].x:r}
for(const [w,id] of [['other borrower',B2],['agent',A1],['lender',L1]]){r=await dp(id,P1);ok(`${w} cannot dispute a promise`,String(r).startsWith('ERR'),r)}
r=await dp(B1,P1,'abusive');ok('promise dispute needs a fitting reason',String(r).startsWith('ERR'),r)
r=await dp(B1,P1);ok('borrower can dispute a promise',r.disputed===true,r)
r=await dp(B1,P1);ok('second promise dispute refused',r.reason==='already_disputed',r)
ok('promise dispute is not shown as a contact dispute',!(await as(B1,'select * from my_contact_log()')).find(x=>x.attempt_id===pa).disputed_at&&!(await as(L1,'select * from recent_contacts(100)')).find(x=>x.id===pa).dispute_status)
r=await disp(B1,pa);ok('the contact can still be disputed separately',r.disputed===true,r)
r=await disp(B1,pa);ok('but only once',r.reason==='already_disputed',r)
ok('contact log still has one row per contact',(await as(B1,'select * from my_contact_log()')).length===(await db.query(`select 1 from contact_attempts where loan_id='${N1}'`)).rows.length)
r=(await listed(L1)).filter(x=>x.promised_on);ok('lender sees the promise dispute',r.length===1&&r[0].details==='I never said this'&&Number(r[0].promise_amount_paise)===400,r)
r=await as(L1,`select answer_dispute('${r[0].id}','We will check',true) x`);ok('lender can answer it',r[0].x.saved===true,r)
r=(await as(B1,'select * from my_promises()')).find(x=>x.promise_id===P1);ok('borrower sees the answer',r.dispute_status==='resolved'&&r.dispute_reply==='We will check',r)
ok('lender list shows disputed promise',(await as(L1,`select * from lender_promises(array['broken'])`))[0].dispute_status==='resolved')
ok('agent sees no promise disputes',(await cnt(A1,'contact_disputes'))===0)
for(const f of [`record_outcome('${pa}','spoke')`,'lender_promise_totals()',`lender_promises(array['today'])`,'agent_follow_ups()',`mark_promise('${P1}','kept')`,`dispute_promise('${P1}','other')`,'my_promises()','lender_disputes()']){r=await as('',`select ${f}`,'anon');ok(`signed-out denied ${f.split('(')[0]} `,String(r).includes('denied'),r)}
// disputes pause contact, separately from the lender's pause
const [R4,N4,N5,B4,A4]=[34,44,45,18,19].map(u)
await db.exec(`insert into auth.users values('${B4}'),('${A4}');
insert into profiles(id,role,org_id,full_name) values('${B4}','borrower',null,'B4'),('${A4}','agent','${O1}','A4');
insert into borrowers(id,org_id,user_id,external_ref,full_name) values('${R4}','${O1}','${B4}','r4','B4');
insert into borrower_phones values('${R4}','+910000000004');
insert into loans(id,org_id,borrower_id,assigned_agent_id,loan_number,principal_paise,outstanding_paise) values('${N4}','${O1}','${R4}','${A4}','D4',100,90),('${N5}','${O1}','${R4}','${A1}','D5',100,90);`)
const stat=async l=>(await db.query(`select status from loans where id='${l}'`)).rows[0].status
const why=async(id,l)=>{const r=(await as(id,`select * from lender_pause_reasons('{${l}}')`))[0];return r?[r.by_lender,r.by_dispute].join():'none'}
const file=async(a,words='secret borrower words',who=B4)=>(await as(who,`select dispute_contact('${a}','abusive','${words}') x`))[0].x
const replyTo=async(a,words='secret lender reply',res=false)=>{const d=(await db.query(`select id from contact_disputes where contact_attempt_id='${a}' and reply is null`)).rows[0].id;return (await as(L1,`select answer_dispute('${d}','${words}',${res}) x`))[0].x}
// 4 January 2027 is a Monday.
await clock('2027-01-04 09:00:00');const d1=(await call(A4,N4)).attempt_id,d2=(await call(A4,N4)).attempt_id,d3=(await call(A4,N4)).attempt_id
await rec(A4,d3,'promised_to_pay','2027-01-06',50)

// Everything an agent can get from the database: every table and function
// open to signed-in users, found from the catalogue so new ones are included.
const tables=(await db.query(`select c.relname n, has_table_privilege('authenticated',c.oid,'select') open from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','v','m','p') order by 1`)).rows
const open=(await db.query(`select n.nspname s, p.proname n, pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and has_function_privilege('authenticated',p.oid,'execute') order by 1,2`)).rows.map(x=>`${x.s}.${x.n}`)
const probes={
 'private.is_assigned_to_me':[`'${R4}'`],'private.is_my_borrower_record':[`'${R4}'`],'private.is_my_lender':[`'${O1}'`],'private.my_org':[''],'private.my_role':[''],'private.promise_state':[`'2027-01-06',null`],'private.today_ist':[''],
 'public.agent_follow_ups':[''],'public.answer_dispute':['DISPUTE,null,false'],'public.assign_loans':[`'{${N4}}',null`],
 'public.dispute_contact':[`'${d1}','other'`,`'${N1}','other'`],'public.dispute_promise':[`(select id from public.promises where contact_attempt_id='${d3}'),'other'`],'public.existing_loans':[`array['D4','D5']`],
 'public.import_loans':[`'x','[]','[]'`],'public.is_contact_allowed':['now()'],'public.lender_disputes':['','true'],'public.lender_loans':['',`p_status=>'paused'`,`p_status=>'active'`],
 'public.lender_pause_reasons':[`'{${N4},${N5}}'`],'public.lender_promise_totals':[''],'public.lender_promises':[`array['today','upcoming','to_confirm','kept','partly_kept','broken']`],'public.lender_summary':[''],
 'public.mark_promise':[`(select id from public.promises where contact_attempt_id='${d3}'),'kept'`],'public.my_contact_log':[''],'public.my_promises':[''],'public.recent_contacts':['100'],'public.record_outcome':[`'${d3}','spoke'`],
 'public.set_contact_limits':['5,20'],'public.set_loans_paused':[`'{${N4}}',true`],'public.start_contact':[`'${N4}','call'`],'public.verify_caller':[`'000000'`]}
ok('every function open to signed-in users is in the agent leak test',open.join()===Object.keys(probes).sort().join(),open.filter(f=>!probes[f]))
// The real dispute id goes in, as if the agent had guessed it.
const agentView=async(clean=x=>x)=>{const id=(await db.query(`select id from contact_disputes where contact_attempt_id='${d1}'`)).rows[0]?.id??N1;const out={}
 for(const {n} of tables)out[n]=await as(A4,`select * from public."${n}" t order by t::text`)
 for(const [f,list] of Object.entries(probes))for(const a of list)out[`${f}(${a})`]=await as(A4,`select * from ${f}(${a.replace('DISPUTE',`'${id}'`)})`)
 return clean(JSON.stringify(out,(k,v)=>typeof v==='bigint'?Number(v):v))}
const noTime=s=>s.replace(/"updated_at":"[^"]*"/g,'')
const LEAK=/secret borrower words|secret lender reply|called twice|I never said|abusive|We will check/i

await pause(L1,[N4]);const manual=await agentView();ok('agent view covers tables and loans',manual.includes('D4')&&tables.length>=12)
await pause(L1,[N4],false);ok('resumed',await stat(N4)==='active')
r=await file(d1);ok('a dispute pauses its loan',r.disputed===true&&await stat(N4)==='paused'&&await why(L1,N4)==='false,true',r)
ok('other loans are not paused',await stat(N5)==='active'&&await why(L1,N5)==='none')
r=await call(A4,N4);ok('agent is refused, without the cause',JSON.stringify(r)===JSON.stringify({reason:'loan_not_active',allowed:false})||(r.reason==='loan_not_active'&&Object.keys(r).length===2),r)
const disputed=await agentView();ok('agent sees a dispute pause exactly like a manual pause',noTime(disputed)===noTime(manual))
ok('agent finds no dispute text anywhere',!LEAK.test(disputed),disputed.match(LEAK))
for(const t of ['contact_disputes','loan_pauses','audit_log'])ok(`agent reads no rows from ${t}`,(await cnt(A4,t))===0)
for(const q of ['select c.id from contact_attempts c join contact_disputes d on d.contact_attempt_id=c.id','select 1 from contact_disputes having count(*)>0'])ok('agent cannot find disputes by joining or counting',(await as(A4,q)).length===0)
const same=async f=>JSON.stringify(await as(A4,f(u(99))))
r=(await db.query('select id from contact_disputes limit 1')).rows[0].id;ok('a real dispute id answers like a made-up one',JSON.stringify(await as(A4,`select answer_dispute('${r}','x')`))===await same(x=>`select answer_dispute('${x}','x')`)&&JSON.stringify(await as(A4,`select dispute_contact('${d1}','other')`))===await same(x=>`select dispute_contact('${x}','other')`))
for(const [w,id] of [['other lender',L2],['agent',A4],['borrower',B4],['admin',AD]]){ok(`${w} gets no pause reasons`,await why(id,N4)==='none');r=await pause(id,[N4],false);ok(`${w} cannot resume`,String(r).startsWith('ERR')||r.count===0,r)}
r=await pause(L1,[N4],false);ok('resume does not lift a dispute pause',r.count===1&&r.held===1&&await stat(N4)==='paused',r)
r=await pause(L1,[N4]);ok('lender can add a manual pause on top',r.count===1&&await why(L1,N4)==='true,true',r)
ok('agent cannot tell that a second pause was added',await agentView()===disputed)
r=await replyTo(d1);ok('a reply never removes the manual pause',r.saved===true&&await stat(N4)==='paused'&&await why(L1,N4)==='true,false',r)
ok('agent cannot tell that the lender replied',await agentView()===disputed&&!LEAK.test(await agentView()))
r=await pause(L1,[N4],false);ok('then resume works',r.held===0&&await stat(N4)==='active',r)
await file(d2);await pause(L1,[N4]);await pause(L1,[N4],false);ok('removing the manual pause keeps the dispute pause',await stat(N4)==='paused')
r=(await as(B4,'select * from my_promises()'))[0];await as(B4,`select dispute_promise('${r.promise_id}','did_not_happen','secret borrower words')`)
await replyTo(d2);ok('two disputes: one reply is not enough',await stat(N4)==='paused')
await replyTo(d3,'secret lender reply',true);ok('a promise dispute pauses too, until replied to',await stat(N4)==='active'&&await why(L1,N4)==='none')
ok('agent sees nothing after the replies',!LEAK.test(await agentView()))
await db.exec(`update contact_disputes set reply=null,replied_at=null,resolved_at=null where contact_attempt_id='${d1}'`)
for(const [w,q] of [['resume past a dispute',`update loans set status='active' where id='${N4}'`],['pause without a record',`update loans set status='paused' where id='${N5}'`],['log a contact on a paused loan',`insert into contact_attempts(org_id,loan_id,agent_id,channel,started_at) values('${O1}','${N4}','${A4}','call',now())`]]){r=await as('',q,'service_role');ok(`server key cannot ${w}`,String(r).startsWith('ERR'),r)}
await db.exec(`update loans set status='closed' where id='${N4}'`);await replyTo(d1);ok('a reply does not reopen a closed loan',await stat(N4)==='closed')
r=await pause(L1,[N4]);ok('closed loans cannot be paused',r.count===0&&await stat(N4)==='closed',r)
await db.exec(`update loans set status='active' where id='${N4}'`)
ok('pause and resume are logged',(await cnt(L1,"audit_log where action in ('loans_paused','loans_resumed')"))>=4)

// contact limits
const lim=async(id,d,w)=>{const r=await as(id,`select set_contact_limits(${d},${w}) x`);return Array.isArray(r)?r[0].x:r}
r=(await db.query(`insert into organizations(name) values('New') returning daily_contact_limit d,weekly_contact_limit w`)).rows[0];ok('defaults are 1 a day and 3 a week',r.d===1&&r.w===3,r)
for(const [w,id] of [['agent',A1],['borrower',B1],['admin',AD]]){r=await lim(id,5,20);ok(`${w} cannot set limits`,String(r).startsWith('ERR'),r);r=await as(id,`update organizations set daily_contact_limit=9 where id='${O1}'`);ok(`${w} cannot write limits directly`,String(r).includes('denied'),r)}
for(const [d,w] of [[0,3],[11,20],[5,4],[1,71],['null',3]]){r=await lim(L1,d,w);ok(`limits ${d}/${w} refused`,r.saved===false,r)}
r=await lim(L1,1,3);ok('lender can set limits, for themselves only',r.saved===true&&(await db.query(`select daily_contact_limit d from organizations where id='${O2}'`)).rows[0].d===10,r)
ok('limit change is logged',(await cnt(L1,"audit_log where action='contact_limits_changed'"))===1)
const tryAt=async(t,ag,l)=>{await clock(t);return await call(ag,l)}
// Monday 11 January 2027
await replyTo(pa)
r=await tryAt('2027-01-11 08:00:00',A4,N4);ok('first contact of the day allowed',r.allowed===true,r)
r=await tryAt('2027-01-11 18:00:00',A4,N4);ok('second the same day refused, no number',r.reason==='daily_limit'&&!r.phone,r)
r=await call(A1,N5);ok('limit covers another loan and another agent',r.reason==='daily_limit',r)
r=await call(A1,N1);ok('another borrower is not affected',r.allowed===true,r)
ok('limit refusals are logged',(await cnt(L1,"audit_log where details->>'reason'='daily_limit'"))===2)
r=await as('',`insert into contact_attempts(org_id,loan_id,agent_id,channel,started_at) values('${O1}','${N5}','${A1}','call',now())`,'service_role');ok('server key cannot go above the limit',String(r).includes('limit'),r)
r=await tryAt('2027-01-12 08:00:00',A1,N5);ok('allowed again the next day IST',r.allowed===true,r)
r=await tryAt('2027-01-13 08:00:00',A4,N4);ok('third of the week allowed',r.allowed===true,r)
r=await tryAt('2027-01-14 12:00:00',A1,N5);ok('fourth of the week refused',r.reason==='weekly_limit',r)
r=await tryAt('2027-01-17 18:59:59',A4,N4);ok('still refused on Sunday',r.reason==='weekly_limit',r)
r=await tryAt('2027-01-18 08:00:00',A4,N4);ok('allowed on Monday IST',r.allowed===true,r)
await lim(L1,2,3);r=await call(A1,N5);ok('a raised limit applies at once',r.allowed===true,r)
await lim(L1,1,3)
await db.exec(`insert into borrowers(id,org_id,user_id,external_ref,full_name) values('${u(35)}','${O1}','${B4}','r4b','B4');insert into borrower_phones values('${u(35)}','+910000000004');insert into loans(id,org_id,borrower_id,assigned_agent_id,loan_number,principal_paise,outstanding_paise) values('${u(46)}','${O1}','${u(35)}','${A1}','D6',100,90),('${u(47)}','${O2}','${R2}','${A2}','D7',100,90)`)
r=await call(A1,u(46));ok('a second record for the same login shares the limit',r.reason==='daily_limit',r)
r=await call(A2,N2);ok('another lender has its own count',r.allowed===true,r)
await file((await db.query(`select id from contact_attempts where loan_id='${N4}' order by started_at desc`)).rows[0].id);r=await call(A4,N4);ok('paused and over the limit: says only paused',r.reason==='loan_not_active',r)
for(const f of [`set_loans_paused('{${N4}}',true)`,`lender_pause_reasons('{${N4}}')`,'set_contact_limits(1,3)']){r=await as('',`select ${f}`,'anon');ok(`signed-out denied ${f.split('(')[0]}`,String(r).includes('denied'),r)}

// upgrading a database that already has pauses and open disputes
const old=new PGlite(),files=fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort(),last=files.findIndex(f=>f.includes('dispute_pause_and_contact_limits'))
await old.exec(SETUP);for(const f of files.slice(0,last))await old.exec(fs.readFileSync(new URL(f,dir),'utf8'))
await old.exec(`insert into auth.users values('${A1}'),('${B1}');insert into organizations(id,name) values('${O1}','One');insert into profiles(id,role,org_id,full_name) values('${A1}','agent','${O1}','A'),('${B1}','borrower',null,'B');
insert into borrowers(id,org_id,user_id,external_ref,full_name) values('${R1}','${O1}','${B1}','r','B');
insert into loans(id,org_id,borrower_id,loan_number,principal_paise,outstanding_paise,status) values('${N1}','${O1}','${R1}','manual',1,1,'paused'),('${N2}','${O1}','${R1}','disputed',1,1,'active'),('${N3}','${O1}','${R1}','plain',1,1,'active');
create or replace function private.current_ts() returns timestamptz language sql volatile set search_path='' as $$select '2026-12-14 12:00+05:30'::timestamptz$$;
insert into contact_attempts(id,org_id,loan_id,agent_id,channel,started_at) values('${u(51)}','${O1}','${N2}','${A1}','call',now());insert into contact_disputes(contact_attempt_id,org_id,raised_by,reason) values('${u(51)}','${O1}','${B1}','other');`)
await old.exec(fs.readFileSync(new URL(files[last],dir),'utf8'))
r=(await old.query(`select l.loan_number||':'||l.status||':'||(p.loan_id is not null) x from loans l left join loan_pauses p on p.loan_id=l.id order by 1`)).rows.map(x=>x.x).join()
ok('upgrade keeps manual pauses and pauses disputed loans',r==='disputed:paused:false,manual:paused:true,plain:active:false',r)

await db.exec(`update profiles set active=false where id='${L1}'`);ok('deactivated login sees no loans',(await cnt(L1,'loans'))===0)
console.log(`${n-bad}/${n} passed`)
process.exit(bad?1:0)
