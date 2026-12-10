import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAuth,phoneReady} from '../server/node/auth.mjs';
import {cleanPhone} from '../server/zetta.mjs';

const origin='https://darkhanzar.test';
const env={ZETTA_API_KEY:'test-key',ZETTA_API_SECRET:'test-secret',ADMIN_EMAIL:'owner@example.test'};

function fakePool({limited=false}={}){
 const users=[],identities=[],sessions=[],codes=new Map();
 return {users,identities,sessions,codes,async execute(sql,p){
  if(sql.startsWith('INSERT INTO auth_limits'))return [[]];
  if(sql.startsWith('SELECT attempts'))return [[{attempts:limited?999:1}]];
  if(sql.startsWith('SELECT sent_at'))return [[codes.get(p[0])].filter(Boolean)];
  if(sql.startsWith('SELECT code_hash'))return [[codes.get(p[0])].filter(Boolean)];
  if(sql.startsWith('INSERT INTO auth_phone_codes')){const [phone,code_hash,expires_at,sent_at]=p;codes.set(phone,{phone,code_hash,attempts:0,expires_at,sent_at});return [[]];}
  if(sql.startsWith('UPDATE auth_phone_codes')){codes.get(p[0]).attempts++;return [[]];}
  if(sql.startsWith('DELETE FROM auth_phone_codes')){codes.delete(p[0]);return [[]];}
  if(sql.startsWith('SELECT u.id,u.email,u.name,u.role FROM auth_identities')){const i=identities.find(x=>x.provider===p[0]&&x.subject===p[1]);return [i?users.filter(u=>u.id===i.user_id):[]];}
  if(sql.startsWith('INSERT INTO auth_users')){const [id,email,name,password_hash,role]=p;users.push({id,email,name,password_hash,role});return [[]];}
  if(sql.startsWith('INSERT INTO auth_identities')){const [provider,subject,user_id]=p;identities.push({provider,subject,user_id});return [[]];}
  if(sql.startsWith('INSERT INTO auth_sessions')){sessions.push(p);return [[]];}
  throw Error('unexpected SQL: '+sql);
 }};
}
const post=(path,fields,headers={})=>new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(fields).toString()});
function smsFetcher(log,reply={status:'success',message:'SMS sent',sms_id:1}){
 return async(url,init)=>{log.push({url,headers:init.headers,body:JSON.parse(init.body)});return Response.json(reply,{status:201});};
}
const codeFrom=log=>/kod: (\d{6})/.exec(log.at(-1).body.message)[1];

test('Phone numbers are normalised to 8 Mongolian digits',()=>{
 assert.equal(cleanPhone('9911 2233'),'99112233');assert.equal(cleanPhone('+976 99-11-22-33'),'99112233');assert.equal(cleanPhone('97688112233'),'88112233');
 for(const bad of ['1234567','12345678','991122334','abc','',null])assert.equal(cleanPhone(bad),'',String(bad));
 assert.equal(phoneReady({}),false);assert.equal(phoneReady(env),true);
});

test('Login page offers phone sign-in only when Zetta keys are set',async()=>{
 assert.match(await (await handleAuth(new Request(origin+'/login'),fakePool(),env)).text(),/action="\/api\/auth\/phone"/);
 assert.doesNotMatch(await (await handleAuth(new Request(origin+'/login'),fakePool(),{})).text(),/action="\/api\/auth\/phone"/);
 assert.deepEqual(await (await handleAuth(new Request(origin+'/api/auth/providers'),fakePool(),env)).json(),{google:false,facebook:false,phone:true});
});

test('SMS code signs a new user in, links the number, and the code works only once',async()=>{
 const pool=fakePool(),log=[];
 let r=await handleAuth(post('/api/auth/phone',{phone:'+976 9911 2233',return_to:'/?view=mine'}),pool,env,'1.2.3.4',{fetcher:smsFetcher(log)});
 assert.equal(r.status,200);assert.match(await r.text(),/99•• ••33/);
 assert.equal(log[0].url,'https://sms.zetta.mn/sms/sent');assert.equal(log[0].headers['x-api-key'],'test-key');assert.equal(log[0].body.mobile,'99112233');
 assert.match(log[0].body.message,/^[\x20-\x7e]+$/,'Latin text: one SMS, no UCS-2 split');
 const code=codeFrom(log);
 assert.notEqual(pool.codes.get('99112233').code_hash,code,'only a hash is stored');
 r=await handleAuth(post('/api/auth/phone/verify',{phone:'99112233',code,name:'Бат',return_to:'/?view=mine'}),pool,env,'1.2.3.4');
 assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/?view=mine');assert.match(r.headers.get('set-cookie'),/__Host-dz_session=[a-f0-9]{64}/);
 assert.equal(pool.users[0].name,'Бат');assert.equal(pool.users[0].password_hash,'!phone');assert.match(pool.users[0].email,/\.invalid$/);
 assert.deepEqual(pool.identities.map(i=>[i.provider,i.subject]),[['phone','99112233']]);
 // Replaying the same code fails; signing in again with a new code reuses the same account.
 r=await handleAuth(post('/api/auth/phone/verify',{phone:'99112233',code}),pool,env,'1.2.3.4');assert.notEqual(r.status,303);
 pool.codes.clear();
 await handleAuth(post('/api/auth/phone',{phone:'99112233'}),pool,env,'1.2.3.4',{fetcher:smsFetcher(log)});
 r=await handleAuth(post('/api/auth/phone/verify',{phone:'99112233',code:codeFrom(log)}),pool,env,'1.2.3.4');
 assert.equal(r.status,303);assert.equal(pool.users.length,1);assert.equal(pool.sessions.length,2);
});

test('Wrong codes are counted and the code dies after 5 tries; resend waits a minute',async()=>{
 const pool=fakePool(),log=[];
 await handleAuth(post('/api/auth/phone',{phone:'88112233'}),pool,env,'1.2.3.4',{fetcher:smsFetcher(log)});
 await handleAuth(post('/api/auth/phone',{phone:'88112233'}),pool,env,'1.2.3.4',{fetcher:smsFetcher(log)});
 assert.equal(log.length,1,'no second SMS within a minute');
 const right=codeFrom(log),wrong=right==='000000'?'111111':'000000';
 for(let i=0;i<5;i++){const r=await handleAuth(post('/api/auth/phone/verify',{phone:'88112233',code:wrong}),pool,env,'1.2.3.4');assert.equal(r.status,200);}
 const r=await handleAuth(post('/api/auth/phone/verify',{phone:'88112233',code:right}),pool,env,'1.2.3.4');
 assert.equal(r.status,200,'even the right code is refused after 5 wrong tries');assert.equal(pool.sessions.length,0);
});

test('Cross-site posts, bad numbers, Zetta errors and rate limits send nothing or fail safely',async()=>{
 const log=[];
 assert.equal((await handleAuth(post('/api/auth/phone',{phone:'99112233'},{Origin:'https://evil.test'}),fakePool(),env,'1.2.3.4',{fetcher:smsFetcher(log)})).status,403);
 assert.match(await (await handleAuth(post('/api/auth/phone',{phone:'12'}),fakePool(),env,'1.2.3.4',{fetcher:smsFetcher(log)})).text(),/8 оронтой/);
 assert.equal((await handleAuth(post('/api/auth/phone',{phone:'99112233'}),fakePool({limited:true}),env,'1.2.3.4',{fetcher:smsFetcher(log)})).status,429);
 assert.equal(log.length,0);
 const pool=fakePool();
 const r=await handleAuth(post('/api/auth/phone',{phone:'99112233'}),pool,env,'1.2.3.4',{fetcher:smsFetcher(log,{status:'error',message:'Failed to send SMS'})});
 assert.match(await r.text(),/SMS илгээж чадсангүй/);assert.equal(pool.codes.size,0,'failed send leaves no usable code');
 assert.match(await (await handleAuth(post('/api/auth/phone',{phone:'99112233'}),fakePool(),{})).text(),/холбогдоогүй/);
});
