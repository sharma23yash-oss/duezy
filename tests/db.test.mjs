// Runs the real migrations in a temporary in-memory database and tries to
// break the access rules as each role. Needs no Supabase project.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'
const db = new PGlite(); let bad=0,n=0
const ok=(name,c,x='')=>{n++; if(!c)bad++; console.log((c?'PASS ':'FAIL ')+name,c?'':JSON.stringify(x))}
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`)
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
const cnt=async(id,t)=>{const r=await as(id,`select * from ${t}`);return Array.isArray(r)?r.length:r}
for(const [w,id,e] of [['admin',AD,0],['lender1',L1,2],['lender2',L2,1],['agent1',A1,1],['unassigned agent',A3,0],['borrower1',B1,1]]){
 const l=await cnt(id,'loans'),b=await cnt(id,'borrowers');ok(`${w} sees ${e} loans/borrowers`,l===e&&b===e,[l,b])}
for(const [w,id] of [['admin',AD],['lender',L1],['agent',A1],['borrower',B1]]) for(const t of ['borrower_phones','caller_codes']){const r=await cnt(id,t);ok(`${w} denied ${t}`,String(r).includes('denied'),r)}
let r=await as('','select * from loans','anon');ok('signed-out denied loans',String(r).includes('denied'),r)
r=await as('',`select verify_caller('1')`,'anon');ok('signed-out denied functions',String(r).includes('denied'),r)
r=await as(A1,`update profiles set role='admin' where id='${A1}'`);ok('cannot change own role',String(r).includes('denied'),r)
r=await as(L1,`update loans set status='paused' where id='${N2}' returning id`);ok('lender cannot edit other lender loan',r.length===0,r)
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
r=await as(A1,`update contact_attempts set outcome='spoke' where id='${c5.attempt_id}' returning id`);ok('agent records outcome',r.length===1,r)
ok('borrower sees no contact notes',(await cnt(B1,'contact_attempts'))===0)
ok('borrower sees only own lender',(await cnt(B1,'organizations'))===1)
ok('admin sees contact log',(await cnt(AD,'contact_attempts'))>0)
// contact log and disputes
await as(A1,`update contact_attempts set notes='private note' where id='${c5.attempt_id}'`)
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
await as(L1,`update loans set status='paused' where id='${N1}'`);r=await call(A1,N1);ok('paused loan refused',r.reason==='loan_not_active',r)
// CSV import
await db.exec(`update loans set status='paused', assigned_agent_id='${A1}' where id='${N1}'`)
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
await db.exec(`update profiles set active=false where id='${L1}'`);ok('deactivated login sees no loans',(await cnt(L1,'loans'))===0)
console.log(`${n-bad}/${n} passed`)
process.exit(bad?1:0)
