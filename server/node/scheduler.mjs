import {startSync,stepSync,localDay} from '../source-sync.mjs';
import {dailyFacebookImport} from '../facebook-import.mjs';
import {pruneVisits} from '../visits.mjs';
import {notifyPendingListings} from '../notify.mjs';
import {pushTick} from '../push.mjs';
export function startScheduler(env,pool){
 const uneguiEnabled=env.UNEGUI_SYNC_ENABLED==='true';
 let running=false,mailing=false;
 // New ads awaiting review are e-mailed to admins around the clock (no-op until SMTP_* is set).
 const mailTick=async()=>{if(mailing)return;mailing=true;try{await notifyPendingListings(env);}catch{console.error('New-listing e-mail check failed.');}try{await pushTick(env);}catch{console.error('Push notification check failed.');}finally{mailing=false;}};
 const tick=async()=>{
  void mailTick();
  if(running)return;const now=new Date();const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ulaanbaatar',hour:'2-digit',hourCycle:'h23'}).format(now));
  if(hour<8)return;running=true;
  try{
   // Facebook page ads: once a day from 08:00 (Ulaanbaatar). Runs in the background.
   void dailyFacebookImport(env).catch(()=>console.error('Facebook page import unavailable.'));
   if(uneguiEnabled){
    let status=await startSync(env);
    for(let i=0;i<200&&status.status==='running'&&status.day===localDay();i++){
     status=await stepSync(env,status.runId);if(status.busy)break;
    }
   }
   await pool.execute('DELETE FROM auth_sessions WHERE expires_at<?',[Date.now()]);
   await pool.execute('DELETE FROM auth_limits WHERE reset_at<?',[Date.now()]);
   await pool.execute('DELETE FROM stored_objects WHERE expires_at>0 AND expires_at<?',[Date.now()]);
   await pruneVisits(env);
  }catch{console.error('Daily source update unavailable; retained prior publication.');}finally{running=false;}
 };
 const timer=setInterval(tick,60000);timer.unref();void tick();return ()=>clearInterval(timer);
}
