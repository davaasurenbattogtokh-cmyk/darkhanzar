// Zetta SMS (sms.zetta.mn): one SMS to one Mongolian number. Keys stay on the server (.env).
export const zettaReady=env=>!!(env?.ZETTA_API_KEY&&env?.ZETTA_API_SECRET);
// Accepts 99112233, 9911 2233, +976 99112233, 976-99112233 → "99112233"; anything else → ''.
export function cleanPhone(value){
 let s=String(value??'').replace(/[\s\-().+]/g,'');
 if(/^976\d{8}$/.test(s))s=s.slice(3);
 return /^[5-9]\d{7}$/.test(s)?s:'';
}
export async function sendSms(env,mobile,message,fetcher=fetch){
 const response=await fetcher('https://sms.zetta.mn/sms/sent',{method:'POST',
  headers:{'x-api-key':env.ZETTA_API_KEY,'x-api-secret':env.ZETTA_API_SECRET,'Content-Type':'application/json'},
  body:JSON.stringify({mobile,message}),signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>({}));
 // Zetta answers 201 even when the operator refused the message, so the body's status decides.
 if(!response.ok||data?.status!=='success')throw Object.assign(Error(String(data?.message||'SMS failed').slice(0,200)),{status:response.status});
 return data;
}
