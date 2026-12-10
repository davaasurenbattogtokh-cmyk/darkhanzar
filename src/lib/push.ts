// Browser side of push notifications («мэдэгдэл»).
export type PushState='unsupported'|'denied'|'on'|'off';
export const pushSupported=()=>typeof window!=='undefined'&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
function keyBytes(base64:string){const pad='='.repeat((4-base64.length%4)%4),raw=atob((base64+pad).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function registration(){await navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{});return navigator.serviceWorker.ready;}
export async function pushState():Promise<PushState>{
 if(!pushSupported())return 'unsupported';
 if(Notification.permission==='denied')return 'denied';
 const sub=await (await registration()).pushManager.getSubscription();
 return sub&&Notification.permission==='granted'?'on':'off';
}
// Must be called from a click (browsers only ask for permission after a user gesture).
export async function subscribePush(topics:string[]){
 if(!pushSupported())throw Error('Энэ хөтөч мэдэгдэл дэмжихгүй. iPhone дээр эхлээд аппаа нүүр дэлгэцэд суулгана уу.');
 const permission=await Notification.requestPermission();
 if(permission!=='granted')throw Error('Мэдэгдлийн зөвшөөрөл өгөгдсөнгүй. Утасны тохиргооноос Darkhanzar-д мэдэгдэл зөвшөөрнө үү.');
 const {key}=await fetch('/api/push/key',{cache:'no-store'}).then(r=>r.json()).catch(()=>({key:null}));
 if(!key)throw Error('Мэдэгдэл түр ажиллахгүй байна.');
 const reg=await registration();
 const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(key)});
 const r=await fetch('/api/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:sub.toJSON(),topics})});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'Мэдэгдэлд бүртгүүлж чадсангүй.');
 return data as {topics:string[];reviewer:boolean};
}
export async function unsubscribePush(){
 if(!pushSupported())return;
 const sub=await (await registration()).pushManager.getSubscription();
 if(sub){await fetch('/api/push/unsubscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})}).catch(()=>{});await sub.unsubscribe().catch(()=>{});}
}
