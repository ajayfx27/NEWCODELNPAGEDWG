const assert=require('node:assert/strict');
const {makeHandler}=require('../api/google-join');
const cfg={enabled:true,bot:'fake',username:'PreviewVerifyBot',chat:'-100123',invite:'https://t.me/+testinvite',secret:'s'.repeat(40),exportKey:'e'.repeat(40),redisUrl:'https://example.invalid',redisToken:'fake'};
const map=new Map(), index=new Map(), now=1797580800500, token='a'.repeat(32), sent=[];
const deps={config:()=>cfg,now:()=>now,token:()=>token,telegram:async(c,m,a)=>{if(m==='getChatMember')return {status:a.user_id===99?'member':'left'};sent.push(a);return {};},redis:async(c,cmd,...a)=>{
  if(cmd==='SET'){if(map.has(a[0]))return null;map.set(a[0],a[1]);return 'OK';}
  if(cmd==='GET')return map.get(a[0])||null;
  if(cmd==='ZRANGE')return [...index.keys()];
  if(cmd==='MGET')return a.map(k=>map.get(k));
  if(cmd==='EVAL'){
    const [script,n,...args]=a;const k=args.slice(0,n),v=args.slice(n);
    if(script.includes('INCR'))return 1;
    if(n===3){if(!map.has(k[0])||(map.has(k[1])&&map.get(k[1])!==v[0])||map.has(k[2]))return 0;map.set(k[1],v[0]);map.set(k[2],v[1]);return 1;}
    if(n===4){if(map.get(k[0])!==v[0]||map.has(k[1]))return 0;map.set(k[1],v[1]);index.set(v[4],v[3]);map.delete(k[0]);map.delete(k[3]);return 1;}
  }throw Error(cmd);
}};
const h=makeHandler(deps);
async function call(action,body,headers={},method='POST'){let out={};const res={setHeader(){},status(s){out.status=s;return this},json(b){out.body=b;return this}};await h({method,query:{action},body,headers},res);return out;}
const origin={host:'test.vercel.app',origin:'https://test.vercel.app'},auth={'x-telegram-bot-api-secret-token':cfg.secret},exp={authorization:'Bearer '+cfg.exportKey};
const start=id=>({message:{text:'/start '+token,chat:{type:'private',id},from:{id}}});
const join=(id,chat=cfg.chat)=>({chat_member:{chat:{id:chat},date:Math.floor(now/1000),old_chat_member:{status:'left'},new_chat_member:{status:'member',user:{id}}}});
(async()=>{
assert.equal((await call('start',{gclid:'valid_test_gclid'},origin)).status,400);
assert.equal((await call('start',{gclid:'valid_test_gclid',consent:true},origin)).status,200);
assert.equal((await call('webhook',start(1))).status,401);
assert.equal((await call('export',null,{},'GET')).status,401);
await call('webhook',join(1),auth);assert.equal(index.size,0);
await call('webhook',start(99),auth);await call('webhook',join(99),auth);assert.equal(index.size,0);
await call('webhook',start(1),auth);assert.equal(sent.length,2);
await call('webhook',start(2),auth);await call('webhook',join(2),auth);assert.equal(index.size,0);
await call('webhook',join(1,'-100456'),auth);assert.equal(index.size,0);
await call('webhook',join(1),auth);await call('webhook',join(1),auth);assert.equal(index.size,1);
const result=await call('export',null,exp,'GET');assert.equal(result.body.conversions.length,1);assert.equal(result.body.conversions[0].gclid,'valid_test_gclid');assert.match(result.body.conversions[0].conversion_date_time,/\+00:00$/);
console.log('PASS: consent, start token, auth, no join without start, existing member exclusion, forwarded token exclusion, wrong channel, deduplication, export');
})().catch(e=>{console.error(e);process.exit(1)});
