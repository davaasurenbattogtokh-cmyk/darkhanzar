import webpush from 'web-push';
import {createHash} from 'node:crypto';
import {adminIdentity,validMutationOrigin} from './admin-api.mjs';
import {all,first,run,bodyJSON,PublicError} from './market-api.mjs';

// Web push («мэдэгдэл»): new ads and news for app users, and ads awaiting review for admins/moderators.
// Needs VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY in .env; without them every send is a no-op.
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export const TOPICS=['ads','news'];
export const pushConfigured=env=>!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY);
// The server POSTs to the subscription endpoint, so only the browsers' real push services are accepted.
const PUSH_HOST=/^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
export function cleanSubscription(s){
 let url;try{url=new URL(s?.endpoint);}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.port||!PUSH_HOST.test(url.hostname)||s.endpoint.length>1000)return null;
 const p256dh=s?.keys?.p256dh,auth=s?.keys?.auth;
 if(typeof p256dh!=='string'||!/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(p256dh)||typeof auth!=='string'||!/^[A-Za-z0-9_-]{16,30}={0,2}$/.test(auth))return null;
 return {endpoint:s.endpoint,p256dh,auth};
}
const idOf=endpoint=>createHash('sha256').update(endpoint).digest('hex');

export async function handlePushAPI(request,env){
 const path=new URL(request.url).pathname;
 if(!['/api/push/key','/api/push/subscribe','/api/push/unsubscribe','/api/admin/push/test'].includes(path))return null;
 try{
  if(path==='/api/push/key'&&request.method==='GET')return json({key:pushConfigured(env)?env.VAPID_PUBLIC_KEY:null});
  if(request.method!=='POST')return json({error:'Хүсэлтийн арга дэмжигдэхгүй.'},405);
  if(!validMutationOrigin(request))return json({error:'Хүсэлтийн эх сурвалж буруу.'},403);
  const identity=adminIdentity(request,env),body=await bodyJSON(request,4096);
  if(path==='/api/push/subscribe'){
   if(!pushConfigured(env))throw new PublicError('Мэдэгдэл түр ажиллахгүй байна.',503);
   const sub=cleanSubscription(body?.subscription);if(!sub)throw new PublicError('Мэдэгдлийн бүртгэл буруу байна.');
   const asked=Array.isArray(body?.topics)?body.topics.filter(t=>TOPICS.includes(t)):[];
   const id=idOf(sub.endpoint),old=await first(env,'SELECT topics,reviewer FROM push_subscriptions WHERE id=?',id);
   const topics=[...new Set([...(old?.topics?String(old.topics).split(','):[]),...asked])].filter(t=>TOPICS.includes(t)).join(',');
   // Ads awaiting review go only to devices signed in as admin or moderator (decided here, not by the client).
   const reviewer=identity.reviewer||Number(old?.reviewer||0)===1?1:0;
   if(!old&&Number((await first(env,'SELECT COUNT(*) AS n FROM push_subscriptions'))?.n||0)>=50000)throw new PublicError('Мэдэгдлийн бүртгэл дүүрсэн байна.',503);
   if(old)await run(env,'UPDATE push_subscriptions SET p256dh=?,auth=?,topics=?,reviewer=?,user_id=?,failures=0 WHERE id=?',sub.p256dh,sub.auth,topics,reviewer,identity.userId||'',id);
   else await run(env,'INSERT INTO push_subscriptions (id,endpoint,p256dh,auth,topics,reviewer,user_id,failures,created_at) VALUES (?,?,?,?,?,?,?,0,?) ON CONFLICT(id) DO NOTHING',id,sub.endpoint,sub.p256dh,sub.auth,topics,reviewer,identity.userId||'',Date.now());
   return json({ok:true,topics:topics?topics.split(','):[],reviewer:!!reviewer});
  }
  if(path==='/api/push/unsubscribe'){
   if(typeof body?.endpoint==='string')await run(env,'DELETE FROM push_subscriptions WHERE id=?',idOf(body.endpoint));
   return json({ok:true});
  }
  // Admin → «Туршилтын мэдэгдэл»: to the admin's/moderator's own devices.
  if(!identity.reviewer)throw new PublicError('Хяналтын эрх шаардлагатай.',403);
  const subs=await all(env,'SELECT * FROM push_subscriptions WHERE user_id=? AND reviewer=1',identity.userId);
  if(!subs.length)throw new PublicError('Энэ бүртгэлээр мэдэгдэл авахаар бүртгүүлсэн төхөөрөмж алга.',404);
  const sent=await sendToAll(env,subs,{title:'Darkhanzar',body:'Мэдэгдэл ажиллаж байна. Шинэ зар хянах шаардлагатай үед энд мэдэгдэнэ.',url:'/admin',tag:'dz-test'});
  return json({ok:true,sent});
 }catch(error){return json({error:error instanceof PublicError?error.message:'Мэдэгдлийн үйлчилгээ ажиллахгүй байна.'},error instanceof PublicError?error.status:500);}
}

export async function sendPush(env,sub,payload){
 return webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},JSON.stringify(payload),{
  vapidDetails:{subject:env.VAPID_SUBJECT||new URL(env.APP_ORIGIN||'https://darkhanzar.mn').origin,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY},
  TTL:86400,urgency:'normal',timeout:15000,
 });
}
// Gone subscriptions (404/410) are deleted; others are dropped after 5 failures in a row.
export async function sendToAll(env,subs,payload,{send=sendPush}={}){
 let sent=0;
 for(const sub of subs){
  try{await send(env,sub,payload);sent++;if(Number(sub.failures))await run(env,'UPDATE push_subscriptions SET failures=0 WHERE id=?',sub.id);}
  catch(error){
   const code=Number(error?.statusCode||0);
   if(code===404||code===410||Number(sub.failures||0)>=4)await run(env,'DELETE FROM push_subscriptions WHERE id=?',sub.id);
   else await run(env,'UPDATE push_subscriptions SET failures=failures+1 WHERE id=?',sub.id);
  }
 }
 return sent;
}

const THROTTLE={pending:5*60000,ads:30*60000,news:30*60000};
const short=(s,n=60)=>{s=String(s||'').trim();return s.length>n?s.slice(0,n-1)+'…':s;};
const price=n=>Number(n)>0?`${Number(n).toLocaleString('en-US').replaceAll(',',' ')} ₮`:'';
async function state(env){return Object.fromEntries((await all(env,"SELECT name,value FROM mail_state WHERE name LIKE 'push_%'")).map(r=>[r.name,Number(r.value)]));}
const setState=(env,name,value)=>run(env,'INSERT INTO mail_state (name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value',name,value);

// Called every minute by the scheduler. The first run only sets the starting point (nothing old is sent).
export async function pushTick(env,{send=sendPush,now=Date.now()}={}){
 if(send===sendPush&&!pushConfigured(env))return {skipped:'unconfigured'};
 const s=await state(env),result={};
 if(!s.push_started){await setState(env,'push_started',now);for(const k of ['pending','ads','news'])await setState(env,`push_${k}_cursor`,now);return {started:true};}
 // Public ads/news pushes wait for the morning (22:00–08:00 Ulaanbaatar is quiet); review alerts go any time.
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ulaanbaatar',hour:'2-digit',hourCycle:'h23'}).format(now));
 const quiet=hour>=22||hour<8;
 const due=k=>(k==='pending'||!quiet)&&(!s[`push_${k}_sent_at`]||now-s[`push_${k}_sent_at`]>=THROTTLE[k]);
 async function deliver(kind,rows,cursorOf,subsSQL,payload){
  if(!rows.length||!due(kind))return;
  const subs=await all(env,subsSQL);
  if(subs.length)result[kind]=await sendToAll(env,subs,payload,{send});
  await setState(env,`push_${kind}_cursor`,Math.max(...rows.map(cursorOf)));await setState(env,`push_${kind}_sent_at`,now);
 }
 // 1) Ads awaiting review → admins and moderators.
 const pending=await all(env,"SELECT id,data_json,updated_at FROM market_listings WHERE status='pending' AND updated_at>? ORDER BY updated_at LIMIT 50",s.push_pending_cursor||0);
 const titles=pending.map(r=>{try{return JSON.parse(r.data_json).title;}catch{return '';}}).filter(Boolean);
 await deliver('pending',pending,r=>Number(r.updated_at),'SELECT * FROM push_subscriptions WHERE reviewer=1',
  {title:`Шинэ зар хянах (${pending.length})`,body:short(titles.slice(0,3).join(' · '),120),url:'/admin',tag:'dz-pending'});
 // 2) Newly published ads (posted by admin or approved) → "ads" subscribers.
 const ads=await all(env,"SELECT id,data_json,updated_at,created_at FROM market_listings WHERE status='published' AND updated_at>? AND created_at>? ORDER BY updated_at LIMIT 50",s.push_ads_cursor||0,now-3*86400000);
 const fresh=[];for(const r of ads){if(!await first(env,'SELECT item_id FROM push_sent WHERE item_id=?',r.id))fresh.push(r);}
 if(fresh.length&&due('ads')){
  const d=fresh.map(r=>{try{return JSON.parse(r.data_json);}catch{return {};}});
  const one=fresh.length===1;
  await deliver('ads',ads,r=>Number(r.updated_at),"SELECT * FROM push_subscriptions WHERE topics LIKE '%ads%'",
   {title:one?'Шинэ зар':`${fresh.length} шинэ зар нэмэгдлээ`,body:one?short([d[0].title,price(d[0].price)].filter(Boolean).join(' · '),120):short(d.slice(0,3).map(x=>x.title).join(' · '),120),url:one?`/?ad=${fresh[0].id}`:'/',tag:'dz-ads'});
  for(const r of fresh)await run(env,'INSERT INTO push_sent (item_id,created_at) VALUES (?,?) ON CONFLICT(item_id) DO NOTHING',r.id,now);
 }else if(ads.length&&!fresh.length)await setState(env,'push_ads_cursor',Math.max(...ads.map(r=>Number(r.updated_at))));
 // 3) Newly published business news → "news" subscribers.
 const news=await all(env,"SELECT id,slug,title,published_at FROM news_articles WHERE status='published' AND published_at>? ORDER BY published_at LIMIT 20",s.push_news_cursor||0);
 await deliver('news',news,r=>Number(r.published_at),"SELECT * FROM push_subscriptions WHERE topics LIKE '%news%'",
  news.length===1?{title:'Бизнес мэдээ',body:short(news[0].title,120),url:`/news/${news[0].slug}`,tag:'dz-news'}:{title:`${news.length} шинэ мэдээ`,body:short(news.slice(0,3).map(n=>n.title).join(' · '),120),url:'/news',tag:'dz-news'});
 await run(env,'DELETE FROM push_sent WHERE created_at<?',now-14*86400000);
 return result;
}
