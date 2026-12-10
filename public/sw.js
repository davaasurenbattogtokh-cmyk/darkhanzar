// Darkhanzar service worker: installable app, offline page and push notifications.
// Pages and data always come from the network (no stale ads); only the offline page is cached.
const CACHE='dz-offline-v1';
const OFFLINE='/offline.html';
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(c=>c.addAll([OFFLINE,'/icons/icon-192.png'])).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET'||req.mode!=='navigate')return;
 event.respondWith(fetch(req).catch(()=>caches.match(OFFLINE)));
});
// Only same-site links are opened from a notification.
const sameSite=url=>{try{const u=new URL(url||'/',self.location.origin);return u.origin===self.location.origin?u.href:self.location.origin+'/';}catch{return self.location.origin+'/';}};
self.addEventListener('push',event=>{
 let data={};try{data=event.data?event.data.json():{};}catch{data={body:event.data&&event.data.text()};}
 const title=String(data.title||'Darkhanzar').slice(0,80);
 event.waitUntil(self.registration.showNotification(title,{
  body:String(data.body||'').slice(0,200),icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',
  tag:data.tag||'dz',renotify:true,lang:'mn',data:{url:sameSite(data.url)},
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const url=(event.notification.data&&event.notification.data.url)||self.location.origin+'/';
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
  for(const c of list){if(new URL(c.url).origin===self.location.origin&&'focus' in c){c.navigate(url);return c.focus();}}
  return self.clients.openWindow(url);
 }));
});
