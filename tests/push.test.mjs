import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cleanSubscription,handlePushAPI,pushTick,sendToAll} from '../server/push.mjs';

const ORIGIN='https://darkhanzar.mn';
const KEY='B'+'A'.repeat(86),AUTH='a'.repeat(22);
const sub=(endpoint='https://fcm.googleapis.com/fcm/send/abc123')=>({endpoint,keys:{p256dh:KEY,auth:AUTH}});
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE market_listings (id TEXT PRIMARY KEY, owner_id TEXT, data_json TEXT, status TEXT, created_at INTEGER, updated_at INTEGER, promoted_until INTEGER DEFAULT 0);
  CREATE TABLE news_articles (id TEXT PRIMARY KEY, slug TEXT, title TEXT, status TEXT, published_at INTEGER DEFAULT 0);
  CREATE TABLE push_subscriptions (id TEXT PRIMARY KEY, endpoint TEXT, p256dh TEXT, auth TEXT, topics TEXT DEFAULT '', reviewer INTEGER DEFAULT 0, user_id TEXT DEFAULT '', failures INTEGER DEFAULT 0, created_at INTEGER);
  CREATE TABLE push_sent (item_id TEXT PRIMARY KEY, created_at INTEGER);
  CREATE TABLE mail_state (name TEXT PRIMARY KEY, value INTEGER NOT NULL);`);
 const stmt=(sql,args=[])=>({bind:(...a)=>stmt(sql,a),async all(){return {results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){db.prepare(sql).run(...args);return {};}});
 const ad=(id,status,at,title='Prius 30 зарна')=>db.prepare('INSERT OR REPLACE INTO market_listings VALUES (?,?,?,?,?,?,0)').run(id,'u',JSON.stringify({title,price:25000000}),status,at,at);
 return {db,ad,env:{ADMIN_EMAIL:'owner@example.test',APP_ORIGIN:ORIGIN,VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv',DB:{prepare:sql=>stmt(sql)}}};
}
const post=(path,body,headers={})=>new Request(ORIGIN+path,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
const ADMIN={'oai-authenticated-user-id':'admin-1','oai-authenticated-user-email':'owner@example.test','oai-authenticated-user-role':'admin'};

test('Only real browser push services are accepted as endpoints (the server POSTs to them)',()=>{
 assert(cleanSubscription(sub()));
 assert(cleanSubscription(sub('https://web.push.apple.com/QGx')));
 for(const bad of ['http://fcm.googleapis.com/x','https://evil.test/x','https://127.0.0.1/x','https://fcm.googleapis.com:8443/x','https://user:pw@fcm.googleapis.com/x','https://fcm.googleapis.com.evil.test/x'])assert.equal(cleanSubscription(sub(bad)),null,bad);
 assert.equal(cleanSubscription({endpoint:sub().endpoint,keys:{p256dh:'short',auth:AUTH}}),null);
});

test('Subscribe: same-origin only; review alerts only for devices signed in as admin/moderator',async()=>{
 const {db,env}=fixture();
 assert.equal((await handlePushAPI(post('/api/push/subscribe',{subscription:sub(),topics:['ads','news','spam']},{Origin:'https://evil.test'}),env)).status,403);
 const r=await handlePushAPI(post('/api/push/subscribe',{subscription:sub(),topics:['ads','news','spam']}),env);
 assert.deepEqual(await r.json(),{ok:true,topics:['ads','news'],reviewer:false});
 // A client cannot make itself a reviewer; an admin session can.
 await handlePushAPI(post('/api/push/subscribe',{subscription:sub(),topics:[],reviewer:true}),env);
 assert.equal(db.prepare('SELECT reviewer FROM push_subscriptions').get().reviewer,0);
 const a=await handlePushAPI(post('/api/push/subscribe',{subscription:sub('https://fcm.googleapis.com/fcm/send/admin'),topics:[]},{...ADMIN,'oai-authenticated-user-id':'admin-1'}),env);
 assert.equal((await a.json()).reviewer,true);
 assert.equal((await handlePushAPI(new Request(ORIGIN+'/api/push/key'),env).then(r=>r.json())).key,'pub');
 await handlePushAPI(post('/api/push/unsubscribe',{endpoint:sub().endpoint}),env);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n,1);
});

test('Scheduler pushes: review alerts to reviewers, new ads/news to subscribers, nothing old, no repeats, quiet at night',async()=>{
 const {db,ad,env}=fixture(),sent=[],send=async(_,s,p)=>{sent.push({to:s.id,...p});};
 db.prepare("INSERT INTO push_subscriptions VALUES ('u1','https://fcm.googleapis.com/a',?,?,'ads,news',0,'',0,1),('r1','https://fcm.googleapis.com/b',?,?,'',1,'admin-1',0,1)").run(KEY,AUTH,KEY,AUTH);
 const day=Date.parse('2026-12-10T12:00:00+08:00');
 ad('DZ-old','published',day-100000);
 assert.deepEqual(await pushTick(env,{send,now:day}),{started:true},'first run only sets the starting point');
 ad('DZ-1','pending',day+1000,'Шинэ утас');ad('DZ-2','published',day+2000,'Байр зарна');
 db.prepare("INSERT INTO news_articles VALUES ('n1','dz-news','Дархан-Уулд шинэ үйлдвэр','published',?)").run(day+3000);
 await pushTick(env,{send,now:day+60000});
 const by=(to,tag)=>sent.filter(s=>s.to===to&&s.tag===tag);
 assert.equal(by('r1','dz-pending').length,1);assert.match(by('r1','dz-pending')[0].body,/Шинэ утас/);
 assert.equal(by('u1','dz-pending').length,0,'public subscribers get no review alerts');
 assert.equal(by('u1','dz-ads').length,1);assert.equal(by('u1','dz-ads')[0].url,'/?ad=DZ-2');assert.doesNotMatch(JSON.stringify(sent),/DZ-old/);
 assert.equal(by('u1','dz-news')[0].url,'/news/dz-news');
 // Approving DZ-1 later sends it once; editing an already-sent ad does not resend.
 sent.length=0;ad('DZ-1','published',day+40*60000,'Шинэ утас');ad('DZ-2','published',day+40*60000+1,'Байр зарна (зассан)');
 await pushTick(env,{send,now:day+41*60000});
 assert.equal(by('u1','dz-ads').length,1);assert.equal(by('u1','dz-ads')[0].url,'/?ad=DZ-1');
 // 23:00 Ulaanbaatar: public pushes wait; review alerts still go.
 sent.length=0;ad('DZ-3','published',day+11*3600000);ad('DZ-4','pending',day+11*3600000);
 await pushTick(env,{send,now:day+11*3600000+60000});
 assert.equal(by('u1','dz-ads').length,0);assert.equal(by('r1','dz-pending').length,1);
});

test('Expired subscriptions are removed',async()=>{
 const {db,env}=fixture();
 db.prepare("INSERT INTO push_subscriptions VALUES ('gone','https://fcm.googleapis.com/x',?,?,'ads',0,'',0,1),('flaky','https://fcm.googleapis.com/y',?,?,'ads',0,'',0,1)").run(KEY,AUTH,KEY,AUTH);
 const send=async(_,s)=>{throw Object.assign(Error('x'),{statusCode:s.id==='gone'?410:500});};
 await sendToAll(env,db.prepare('SELECT * FROM push_subscriptions').all(),{title:'t'},{send});
 assert.deepEqual(db.prepare('SELECT id,failures FROM push_subscriptions').all().map(r=>({...r})),[{id:'flaky',failures:1}]);
});
