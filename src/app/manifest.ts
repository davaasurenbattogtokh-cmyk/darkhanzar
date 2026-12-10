import type {MetadataRoute} from 'next';

// Makes darkhanzar.mn installable as an app (home-screen icon, full screen) straight from the site.
export default function manifest():MetadataRoute.Manifest{
 return {
  id:'/',
  name:'Darkhanzar — Дархан-Уулын зар',
  short_name:'Darkhanzar',
  description:'Дархан-Уул аймгийн зар, бизнес мэдээ. Ойрхон хай. Амархан ол.',
  lang:'mn',
  start_url:'/?source=app',
  scope:'/',
  display:'standalone',
  orientation:'portrait',
  background_color:'#ffffff',
  theme_color:'#ffffff',
  categories:['shopping','business','news'],
  icons:[
   {src:'/icons/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
   {src:'/icons/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
   {src:'/icons/maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},
  ],
  shortcuts:[
   {name:'Зар нэмэх',url:'/?post=1',icons:[{src:'/icons/icon-192.png',sizes:'192x192'}]},
   {name:'Бизнес мэдээ',url:'/news',icons:[{src:'/icons/icon-192.png',sizes:'192x192'}]},
  ],
 };
}
