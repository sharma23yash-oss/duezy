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
r=await as(L1,`update loans set assigned_agent_id='${A2}' where id='${N1}'`);ok('cannot assign another lender agent',String(r).includes('foreign key'),r)
ok('lender can assign own agent',(await as(L1,`update loans set assigned_agent_id='${A3}' where id='${N3}' returning id`)).length===1)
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
await db.exec(`update profiles set active=false where id='${L1}'`);ok('deactivated login sees no loans',(await cnt(L1,'loans'))===0)
console.log(`${n-bad}/${n} passed`)
process.exit(bad?1:0)
