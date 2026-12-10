'use client';
import {useEffect,useState} from 'react';
import {pushState,subscribePush,unsubscribePush,type PushState} from '@/lib/push';

// Admin / moderator: get a phone notification when an ad is waiting for review.
export default function PushAdmin(){
 const [state,setState]=useState<PushState|'loading'>('loading'),[busy,setBusy]=useState(false),[note,setNote]=useState(''),[error,setError]=useState('');
 useEffect(()=>{pushState().then(setState).catch(()=>setState('unsupported'));},[]);
 async function on(){setBusy(true);setError('');setNote('');try{const r=await subscribePush([]);setState('on');setNote(r.reviewer?'Асаалаа. Шинэ зар хянах шаардлагатай болоход энэ төхөөрөмжид мэдэгдэнэ.':'Асаалаа.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function off(){setBusy(true);setError('');try{await unsubscribePush();setState('off');setNote('Энэ төхөөрөмжийн мэдэгдлийг унтраалаа.');}finally{setBusy(false);}}
 async function test(){setBusy(true);setError('');setNote('');try{const r=await fetch('/api/admin/push/test',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const d=await r.json();if(!r.ok)throw Error(d.error||'Илгээж чадсангүй.');setNote(`Туршилтын мэдэгдэл ${d.sent} төхөөрөмж рүү илгээлээ.`);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <section className="admin-card push-admin">
  <div className="admin-card-heading"><h2>🔔 Шинэ зарын мэдэгдэл (утсанд)</h2></div>
  {state==='loading'?<p className="admin-muted">Шалгаж байна…</p>
  :state==='unsupported'?<p className="admin-muted">Энэ хөтөч мэдэгдэл дэмжихгүй. Утсан дээр Darkhanzar аппыг суулгаад, аппаас админ хэсэгт нэвтэрч асаана уу (iPhone: iOS 16.4+).</p>
  :state==='denied'?<p className="admin-muted">Мэдэгдэл хаагдсан байна. Төхөөрөмжийн тохиргооноос Darkhanzar-д мэдэгдэл зөвшөөрнө үү.</p>
  :<>
   <p className="admin-muted">{state==='on'?'Энэ төхөөрөмж хянах зарын мэдэгдэл авч байна (имэйлээс гадна).':'Хянах шаардлагатай шинэ зар ирэхэд энэ утас, компьютерт шууд мэдэгдэл ирнэ.'}</p>
   <div className="push-admin-actions">
    {state==='on'?<><button className="button button-primary" onClick={test} disabled={busy}>Туршилтын мэдэгдэл</button><button className="button button-outline" onClick={off} disabled={busy}>Унтраах</button></>
    :<button className="button button-primary" onClick={on} disabled={busy}>Энэ төхөөрөмжид асаах</button>}
   </div>
  </>}
  {note&&<p className="push-message" role="status">{note}</p>}
  {error&&<div className="admin-alert error" role="alert">{error}</div>}
 </section>;
}
