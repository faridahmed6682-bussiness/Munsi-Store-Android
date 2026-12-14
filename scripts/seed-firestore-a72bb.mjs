// Idempotent seed into munsi-store-a72bb (default DB) from bundled mirror.
// Usage: FIREBASE_ACCESS_TOKEN=<oauth token with Firestore write> node scripts/seed-firestore-a72bb.mjs
// Never commit tokens. Existing docs are skipped (create-only via updateMask existence check is not atomic; run once).
import fs from 'fs';
const token=process.env.FIREBASE_ACCESS_TOKEN; if(!token){console.error('FIREBASE_ACCESS_TOKEN required');process.exit(1)}
const seed=JSON.parse(fs.readFileSync('public/database_seed_mirror.json','utf8'));
const base='https://firestore.googleapis.com/v1/projects/munsi-store-a72bb/databases/(default)/documents';
const enc=v=>v===null?{nullValue:null}:typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?(Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v}):typeof v==='string'?{stringValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(enc)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,enc(x)]))}};
let created=0,skipped=0;
for(const col of ['products','shops','orders','categories','routes','authorizedEmails','dueCollections','dailyExpenses','staffTargets']){
 for(const item of seed[col]||[]){ const id=String(item.id||item.email||''); if(!id)continue;
  const url=`${base}/${col}/${encodeURIComponent(id)}`;
  const head=await fetch(url,{headers:{Authorization:`Bearer ${token}`}});
  if(head.ok){skipped++;continue}
  const r=await fetch(url,{method:'PATCH',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({fields:Object.fromEntries(Object.entries(item).filter(([,x])=>x!==undefined).map(([k,x])=>[k,enc(x)]))})});
  if(r.ok)created++; else console.error(col,id,r.status);
 }}
console.log({created,skipped});
