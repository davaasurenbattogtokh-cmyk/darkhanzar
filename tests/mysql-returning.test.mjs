import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {MySQLDatabase} from '../server/node/mysql.mjs';

// A fake mysql2 connection that records SQL and rejects any RETURNING keyword (MySQL has none).
function fakePool(rows){
 const seen=[];
 const conn={
  async beginTransaction(){},async commit(){},async rollback(){},release(){},
  async execute(sql,args){
   seen.push(sql);
   if(/\bRETURNING\b/i.test(sql))throw Object.assign(Error('You have an error in your SQL syntax near RETURNING'),{code:'ER_PARSE_ERROR'});
   if(/^SELECT id FROM market_listings .* FOR UPDATE$/i.test(sql))return [rows.map(r=>({id:r.id}))];
   if(/^UPDATE market_listings/i.test(sql)){rows.forEach(r=>{r.promoted_until=args[0];});return [{affectedRows:rows.length}];}
   const cols=/^SELECT (.+) FROM market_listings WHERE id IN/i.exec(sql)?.[1].split(',');
   if(cols)return [rows.map(r=>Object.fromEntries(cols.map(c=>[c,r[c]])))];
   throw Error('unexpected '+sql);
  },
 };
 return {seen,pool:{getConnection:async()=>conn}};
}

test('MySQL adapter supports RETURNING with several columns (admin «онцгой болгох»)',async()=>{
 const {seen,pool}=fakePool([{id:'DZ-1',promoted_until:0}]),db=new MySQLDatabase(pool);
 const row=await db.prepare("UPDATE market_listings SET promoted_until=?,updated_at=MAX(updated_at+1,?) WHERE id=? AND status='published' RETURNING id,promoted_until").bind(123,1,'DZ-1').first();
 assert.deepEqual(row,{id:'DZ-1',promoted_until:123});
 assert(!seen.some(s=>/RETURNING/i.test(s)),'RETURNING never reaches MySQL');
});

test('Every RETURNING used by the server is one the MySQL adapter can translate',()=>{
 const dir=new URL('../server/',import.meta.url);
 const files=readdirSync(dir,{recursive:true}).filter(f=>String(f).endsWith('.mjs')&&!/mysql\.mjs$/.test(String(f)));
 for(const file of files){
  const src=readFileSync(new URL(String(file).replace(/\\/g,'/'),dir),'utf8');
  for(const m of src.matchAll(/RETURNING ([^"'`]*)["'`]/g))assert.match(m[1].trim(),/^\w+(?:\s*,\s*\w+)*$/,`${file}: RETURNING ${m[1]}`);
 }
});
