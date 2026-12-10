// Sends one page view to the site's own visitor statistics (no cookies, no third parties).
let last='';
// True when the site runs as the installed app (home-screen icon) rather than in a browser tab.
export function runningAsApp(){
 if(typeof window==='undefined')return false;
 return window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
}
function send(body:Record<string,unknown>){
 try{fetch('/api/visit',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).catch(()=>{});}catch{}
}
export function trackVisit(path:string){
 if(typeof window==='undefined'||/^\/admin(\/|$)/.test(path)||path===last)return;
 last=path;
 const referrer=document.referrer&&!document.referrer.startsWith(location.origin)?document.referrer:'';
 send({path,referrer,app:runningAsApp()});
}
// Counts an app install once per device (Android: appinstalled event; iPhone: first launch from the home screen).
export function trackInstall(){
 try{if(localStorage.getItem('dz-install-counted'))return;localStorage.setItem('dz-install-counted','1');}catch{return;}
 send({event:'install'});
}
