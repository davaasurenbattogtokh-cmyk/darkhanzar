'use client';
import {useEffect,useState} from 'react';
import {pushState,subscribePush,unsubscribePush,type PushState} from '@/lib/push';
import {runningAsApp} from '@/lib/track';

// «Мэдэгдэл авах»: offered once inside the installed app; also opened from the footer link.
const ASKED_KEY='dz-push-asked',ASK_AGAIN_DAYS=7;
export const OPEN_PUSH_EVENT='dz-open-push';
export function openPush(){window.dispatchEvent(new Event(OPEN_PUSH_EVENT));}
const askedRecently=()=>{try{return Date.now()-Number(localStorage.getItem(ASKED_KEY)||0)<ASK_AGAIN_DAYS*86400000;}catch{return true;}};
const markAsked=()=>{try{localStorage.setItem(ASKED_KEY,String(Date.now()));}catch{}};

export default function PushPrompt(){
 const [open,setOpen]=useState(false),[state,setState]=useState<PushState>('unsupported'),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{
  let timer=0;
  const onOpen=()=>{setMessage('');pushState().then(setState).catch(()=>setState('unsupported'));setOpen(true);};
  window.addEventListener(OPEN_PUSH_EVENT,onOpen);
  if(runningAsApp()&&!window.location.pathname.startsWith('/admin')&&!askedRecently())
   pushState().then(s=>{setState(s);if(s==='off'&&Notification.permission==='default')timer=window.setTimeout(()=>setOpen(true),3000);}).catch(()=>{});
  return()=>{window.removeEventListener(OPEN_PUSH_EVENT,onOpen);window.clearTimeout(timer);};
 },[]);
 async function turnOn(){setBusy(true);setMessage('');try{await subscribePush(['ads','news']);setState('on');setMessage('Мэдэгдэл асаалаа. Шинэ зар, мэдээ гарахад танд мэдэгдэнэ.');markAsked();}catch(e){setMessage((e as Error).message);setState(await pushState().catch(()=>'off' as PushState));}finally{setBusy(false);}}
 async function turnOff(){setBusy(true);try{await unsubscribePush();setState('off');setMessage('Мэдэгдлийг унтраалаа.');}finally{setBusy(false);}}
 function later(){markAsked();setOpen(false);}
 if(!open)return null;
 return <div className="install-guide-backdrop" onClick={later}>
  <div className="install-guide" role="dialog" aria-modal="true" aria-label="Мэдэгдэл" onClick={e=>e.stopPropagation()}>
   <button className="install-banner-close" onClick={later} aria-label="Хаах">×</button>
   <div className="push-bell" aria-hidden="true">🔔</div>
   <h3>Шинэ зар, мэдээний мэдэгдэл</h3>
   {state==='unsupported'?<p>Энэ хөтөч мэдэгдэл дэмжихгүй байна. iPhone дээр эхлээд Darkhanzar-ыг нүүр дэлгэцэд апп болгон суулгаад, аппаас нь асаана уу.</p>
   :state==='denied'?<p>Мэдэгдэл хаагдсан байна. Утасны <b>Тохиргоо → Мэдэгдэл → Darkhanzar</b> хэсгээс зөвшөөрөөд дахин оролдоно уу.</p>
   :<>
    <p>{state==='on'?'Мэдэгдэл асаалттай байна.':'Шинэ зар нэмэгдэх, бизнес мэдээ гарахад утсан дээр тань мэдэгдэнэ. Шөнө (22:00–08:00) мэдэгдэл явуулахгүй.'}</p>
    {state==='on'?<button className="install-banner-go push-off" onClick={turnOff} disabled={busy}>Мэдэгдэл унтраах</button>
    :<button className="install-banner-go" onClick={turnOn} disabled={busy}>{busy?'Түр хүлээнэ үү…':'Мэдэгдэл авах'}</button>}
   </>}
   {message&&<p className="push-message" role="status">{message}</p>}
  </div>
 </div>;
}
