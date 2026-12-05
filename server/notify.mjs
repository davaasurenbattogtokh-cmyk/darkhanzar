import nodemailer from 'nodemailer';
import {all,first,run} from './market-api.mjs';

// E-mails admins and moderators when ads wait for review («шинэ зар хянах»).
// Runs from the scheduler: one digest at most every THROTTLE, never blocks posting an ad.
const THROTTLE=5*60000,BACKOFF=15*60000,MAX_ITEMS=30;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validEmail=s=>typeof s==='string'&&/^[^\s@<>,;"]{1,64}@[^\s@<>,;"]{1,190}\.[a-z]{2,}$/i.test(s);
export const mailConfigured=env=>!!(env.SMTP_HOST&&env.SMTP_USER&&env.SMTP_PASS);

let transport,transportKey='';
export async function smtpSend(env,message){
 const port=Number(env.SMTP_PORT||465),key=`${env.SMTP_HOST}:${port}:${env.SMTP_USER}`;
 if(!transport||transportKey!==key){
  transport=nodemailer.createTransport({host:env.SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:{user:env.SMTP_USER,pass:env.SMTP_PASS},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000});
  transportKey=key;
 }
 const from=validEmail(env.SMTP_FROM)?env.SMTP_FROM:env.SMTP_USER;
 await transport.sendMail({from:{name:'Darkhanzar',address:from},to:from,bcc:message.to,subject:message.subject,text:message.text,html:message.html});
}

// ADMIN_EMAIL plus every admin and moderator account.
export async function recipients(env){
 const list=[env.ADMIN_EMAIL,...String(env.NOTIFY_EMAIL||'').split(',')];
 for(const r of await all(env,"SELECT email FROM auth_users WHERE role IN ('admin','moderator') LIMIT 50"))list.push(r.email);
 return [...new Set(list.map(e=>String(e||'').trim().toLowerCase()).filter(validEmail))].slice(0,20);
}

const price=n=>Number(n)>0?`${Number(n).toLocaleString('en-US')}₮`:'Үнэ тохиролцоно';
export function composeDigest(rows,total,origin){
 const admin=`${origin}/admin`,items=rows.slice(0,MAX_ITEMS).map(r=>{const d=JSON.parse(r.data_json);return {title:d.title,category:d.categoryLabel||d.category,price:price(d.price),seller:d.seller||'',at:new Date(Number(r.updated_at)).toLocaleString('mn-MN',{timeZone:'Asia/Ulaanbaatar',hour12:false})};});
 const more=rows.length>MAX_ITEMS?rows.length-MAX_ITEMS:0;
 const subject=`Darkhanzar: ${rows.length} шинэ зар хянахыг хүлээж байна`;
 const text=[`${rows.length} шинэ зар хянахыг хүлээж байна (нийт хүлээгдэж буй: ${total}).`,'',
  ...items.map(i=>`• ${i.title} — ${i.category}, ${i.price}${i.seller?`, ${i.seller}`:''} (${i.at})`),...(more?[`…бас ${more} зар`]:[]),'',
  `Хянах: ${admin} → «Зар, төлбөр»`].join('\n');
 const html=`<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937"><p><b>${rows.length}</b> шинэ зар хянахыг хүлээж байна (нийт хүлээгдэж буй: ${total}).</p><ul>${
  items.map(i=>`<li><b>${esc(i.title)}</b> — ${esc(i.category)}, ${esc(i.price)}${i.seller?`, ${esc(i.seller)}`:''} <span style="color:#6b7280">(${esc(i.at)})</span></li>`).join('')}${more?`<li>…бас ${more} зар</li>`:''}</ul><p><a href="${esc(admin)}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Зар хянах</a></p><p style="color:#6b7280;font-size:12px">Darkhanzar.mn админ мэдэгдэл</p></div>`;
 return {subject,text,html};
}

async function getState(env){return Object.fromEntries((await all(env,'SELECT name,value FROM mail_state')).map(r=>[r.name,Number(r.value)]));}
const setState=(env,name,value)=>run(env,'INSERT INTO mail_state (name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value',name,value);

export async function notifyPendingListings(env,{send=smtpSend,now=Date.now()}={}){
 if(send===smtpSend&&!mailConfigured(env))return {skipped:'unconfigured'};
 const state=await getState(env);
 if(state.pending_failed_at&&now-state.pending_failed_at<BACKOFF)return {skipped:'backoff'};
 if(state.pending_sent_at&&now-state.pending_sent_at<THROTTLE)return {skipped:'throttle'};
 // Ads become pending when posted or edited by a non-admin; updated_at marks both.
 const rows=await all(env,"SELECT id,data_json,updated_at FROM market_listings WHERE status='pending' AND updated_at>? ORDER BY updated_at LIMIT 200",state.pending_cursor||0);
 if(!rows.length)return {sent:0};
 const to=await recipients(env);if(!to.length)return {skipped:'no-recipient'};
 const total=Number((await first(env,"SELECT COUNT(*) AS count FROM market_listings WHERE status='pending'"))?.count||rows.length);
 try{await send(env,{to,...composeDigest(rows,total,new URL(env.APP_ORIGIN||'https://darkhanzar.mn').origin)});}
 catch(error){await setState(env,'pending_failed_at',now);console.error('New-listing e-mail failed:',error?.code||error?.responseCode||'error');return {error:true};}
 await setState(env,'pending_cursor',Math.max(...rows.map(r=>Number(r.updated_at))));
 await setState(env,'pending_sent_at',now);await setState(env,'pending_failed_at',0);
 return {sent:rows.length,to:to.length};
}

// Used by set-mail.ps1 to confirm the SMTP settings work.
export async function sendTestMail(env){
 const to=await recipients(env);if(!to.length)throw Error('No admin e-mail address');
 await smtpSend(env,{to,subject:'Darkhanzar: имэйл мэдэгдэл ажиллаж байна',text:'Шинэ зар ирэхэд энэ хаяг руу мэдэгдэл очно.',html:'<p>Шинэ зар ирэхэд энэ хаяг руу мэдэгдэл очно.</p>'});
 return to.length;
}
