import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mysqlSQL} from '../server/node/mysql.mjs';
import {notifyPendingListings,recipients,composeDigest,mailConfigured} from '../server/notify.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE market_listings (id TEXT PRIMARY KEY, owner_id TEXT, data_json TEXT, status TEXT, created_at INTEGER, updated_at INTEGER, promoted_until INTEGER DEFAULT 0);
  CREATE TABLE auth_users (id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT, password_hash TEXT, role TEXT, created_at INTEGER);
  CREATE TABLE mail_state (name TEXT PRIMARY KEY, value INTEGER NOT NULL);`);
 db.prepare("INSERT INTO auth_users VALUES ('u1','Mod@Example.test','Mod','x','moderator',1),('u2','editor@example.test','Ed','x','editor',1),('u3','user@example.test','U','x','user',1),('u4','owner@example.test','Owner','x','admin',1)").run();
 const stmt=(sql,args=[])=>({bind:(...a)=>stmt(sql,a),async all(){return {results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){db.prepare(sql).run(...args);return {};}});
 const add=(id,status,at,title='Prius 30 зарна')=>db.prepare('INSERT INTO market_listings VALUES (?,?,?,?,?,?,0)').run(id,'seller',JSON.stringify({title,categoryLabel:'Автомашин',price:25000000,seller:'Бат'}),status,at,at);
 return {db,add,env:{ADMIN_EMAIL:'owner@example.test',APP_ORIGIN:'https://darkhanzar.mn',DB:{prepare:sql=>stmt(sql)}}};
}

test('Recipients are the site admin plus admin and moderator accounts, deduplicated; editors and users are not mailed',async()=>{
 const {env}=fixture();
 assert.deepEqual((await recipients(env)).sort(),['mod@example.test','owner@example.test']);
 assert.equal(mailConfigured(env),false);
 assert.deepEqual(await notifyPendingListings(env),{skipped:'unconfigured'},'nothing is sent before SMTP is configured');
});

test('New pending ads are e-mailed once as a digest; published ads and already-sent ads are not repeated',async()=>{
 const {env,add}=fixture(),sent=[],send=async(_,m)=>{sent.push(m);};
 add('DZ-1','pending',1000,'<b>Prius</b> & 30');add('DZ-2','published',1100);add('DZ-3','pending',1200,'Байр зарна');
 const t=10*60000;
 assert.deepEqual(await notifyPendingListings(env,{send,now:t}),{sent:2,to:2});
 assert.equal(sent.length,1);assert.match(sent[0].subject,/2 шинэ зар/);
 assert.match(sent[0].text,/Байр зарна/);assert.doesNotMatch(sent[0].text,/DZ-2|published/);
 assert.match(sent[0].html,/&lt;b&gt;Prius&lt;\/b&gt; &amp; 30/,'ad titles are HTML-escaped');
 assert.match(sent[0].html,/https:\/\/darkhanzar\.mn\/admin/);
 // Within 5 minutes nothing more is sent, even with a new ad.
 add('DZ-4','pending',t+1000,'Шинэ утас');
 assert.deepEqual(await notifyPendingListings(env,{send,now:t+60000}),{skipped:'throttle'});
 // After the throttle only the new ad is sent; the earlier two are not repeated.
 assert.deepEqual(await notifyPendingListings(env,{send,now:t+6*60000}),{sent:1,to:2});
 assert.match(sent[1].text,/Шинэ утас/);assert.doesNotMatch(sent[1].text,/Байр зарна/);assert.match(sent[1].text,/нийт хүлээгдэж буй: 3/);
 assert.deepEqual(await notifyPendingListings(env,{send,now:t+20*60000}),{sent:0});
});

test('A failed send keeps the ads queued and retries after a back-off',async()=>{
 const {env,add}=fixture();add('DZ-1','pending',1000);
 let fail=true;const sent=[],send=async(_,m)=>{if(fail)throw Object.assign(Error('auth'),{code:'EAUTH'});sent.push(m);};
 const t=10*60000;
 assert.deepEqual(await notifyPendingListings(env,{send,now:t}),{error:true});
 fail=false;
 assert.deepEqual(await notifyPendingListings(env,{send,now:t+5*60000}),{skipped:'backoff'});
 assert.deepEqual(await notifyPendingListings(env,{send,now:t+16*60000}),{sent:1,to:2});
 assert.equal(sent.length,1);
});

test('The mail_state upsert is translated for MySQL',()=>{
 assert.equal(mysqlSQL('INSERT INTO mail_state (name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value'),'INSERT INTO mail_state (name,value) VALUES (?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)');
});

test('Long digests are cut to 30 lines with a remainder note',()=>{
 const rows=Array.from({length:35},(_,i)=>({data_json:JSON.stringify({title:`Зар ${i}`,price:0}),updated_at:1}));
 const m=composeDigest(rows,35,'https://darkhanzar.mn');
 assert.match(m.text,/бас 5 зар/);assert.match(m.text,/Үнэ тохиролцоно/);assert.doesNotMatch(m.text,/Зар 30\b/);
});
