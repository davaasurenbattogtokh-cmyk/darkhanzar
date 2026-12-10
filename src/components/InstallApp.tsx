'use client';
import {useEffect,useState} from 'react';
import {trackInstall} from '@/lib/track';

// «Апп суулгах»: registers the service worker and offers to install darkhanzar.mn as an app.
// Android / desktop Chrome get the browser's install dialog; iPhone/iPad (no such dialog) get a short guide.
type InstallEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>};
const DISMISS_KEY='dz-install-dismissed',DISMISS_DAYS=14;
export const OPEN_INSTALL_EVENT='dz-open-install';
export function openInstall(){window.dispatchEvent(new Event(OPEN_INSTALL_EVENT));}

function isIOS(){const ua=navigator.userAgent;return /iphone|ipad|ipod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);}
function isStandalone(){return window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;}
function recentlyDismissed(){try{return Date.now()-Number(localStorage.getItem(DISMISS_KEY)||0)<DISMISS_DAYS*86400000;}catch{return false;}}

export default function InstallApp(){
 const [prompt,setPrompt]=useState<InstallEvent|null>(null);
 const [ios,setIOS]=useState(false);
 const [banner,setBanner]=useState(false);
 const [guide,setGuide]=useState(false);
 const [installed,setInstalled]=useState(false);
 useEffect(()=>{
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{});
  if(isStandalone()){setInstalled(true);trackInstall();return;}
  const admin=window.location.pathname.startsWith('/admin');
  const onPrompt=(e:Event)=>{e.preventDefault();setPrompt(e as InstallEvent);if(!admin&&!recentlyDismissed())setBanner(true);};
  const onInstalled=()=>{trackInstall();setInstalled(true);setBanner(false);setGuide(false);};
  const onOpen=()=>setGuide(true);
  window.addEventListener('beforeinstallprompt',onPrompt);
  window.addEventListener('appinstalled',onInstalled);
  window.addEventListener(OPEN_INSTALL_EVENT,onOpen);
  // iOS never fires beforeinstallprompt: offer the guide on phones after a short look around.
  let timer=0;
  if(isIOS()){setIOS(true);if(!admin&&!recentlyDismissed())timer=window.setTimeout(()=>setBanner(true),4000);}
  return()=>{window.removeEventListener('beforeinstallprompt',onPrompt);window.removeEventListener('appinstalled',onInstalled);window.removeEventListener(OPEN_INSTALL_EVENT,onOpen);window.clearTimeout(timer);};
 },[]);
 function dismiss(){try{localStorage.setItem(DISMISS_KEY,String(Date.now()));}catch{}setBanner(false);}
 async function install(){
  if(prompt){await prompt.prompt();const choice=await prompt.userChoice.catch(()=>null);setPrompt(null);setBanner(false);if(choice?.outcome!=='accepted')dismiss();return;}
  setBanner(false);setGuide(true);
 }
 if(installed)return null;
 return <>
  {banner&&<div className="install-banner" role="dialog" aria-label="Darkhanzar апп суулгах">
   <img src="/icons/icon-192.png" alt="" width={44} height={44}/>
   <div className="install-banner-copy"><strong>Darkhanzar апп</strong><span>Утасныхаа нүүр дэлгэцэд суулгаад нэг товчоор нээгээрэй.</span></div>
   <button className="install-banner-go" onClick={install}>Суулгах</button>
   <button className="install-banner-close" onClick={dismiss} aria-label="Хаах">×</button>
  </div>}
  {guide&&<div className="install-guide-backdrop" onClick={()=>setGuide(false)}>
   <div className="install-guide" role="dialog" aria-modal="true" aria-label="Апп суулгах заавар" onClick={e=>e.stopPropagation()}>
    <button className="install-banner-close" onClick={()=>setGuide(false)} aria-label="Хаах">×</button>
    <img src="/icons/icon-192.png" alt="" width={64} height={64}/>
    <h3>Darkhanzar-ыг апп болгон суулгах</h3>
    {prompt?<><p>Нэг товчоор утас, компьютертаа суулгана. Store шаардлагагүй.</p><button className="install-banner-go" onClick={install}>Одоо суулгах</button></>
    :ios?<ol>
      <li>Safari-гийн доод хэсгийн <b>Хуваалцах</b> <span className="install-share" aria-hidden="true">⬆</span> товчийг дарна.</li>
      <li>Жагсаалтаас <b>«Add to Home Screen»</b> (Нүүр дэлгэцэд нэмэх)-ийг сонгоно.</li>
      <li>Баруун дээд буланд <b>Add</b> дарна. Darkhanzar дүрс нүүр дэлгэцэд гарч ирнэ.</li>
     </ol>
    :<ol>
      <li><b>Android:</b> Chrome-ийн баруун дээд <b>⋮</b> цэс → <b>«Install app»</b> эсвэл <b>«Add to Home screen»</b>.</li>
      <li><b>Компьютер:</b> хаягийн мөрний баруун талын суулгах дүрс <b>⊕</b> дээр дарна.</li>
     </ol>}
   </div>
  </div>}
 </>;
}
