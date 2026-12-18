const crypto = require('node:crypto');
const PREFIX='dwg:google-verified:v1:'+(process.env.VERCEL_ENV==='production'?'prod:':'preview:');
const SESSION_TTL=7*86400, RECORD_TTL=90*86400;
const member = m => !!m && (['member','administrator','creator'].includes(m.status) || (m.status==='restricted' && m.is_member===true));
const validToken = v => typeof v==='string' && /^[A-Za-z0-9_-]{32}$/.test(v);
const fixedLink = v => typeof v==='string' && /^https:\/\/t\.me\/(?:\+|joinchat\/)[A-Za-z0-9_-]+$/.test(v);
const config = () => ({
  enabled:process.env.GOOGLE_JOIN_ENABLED==='true',
  bot:process.env.GOOGLE_JOIN_BOT_TOKEN, username:process.env.GOOGLE_JOIN_BOT_USERNAME,
  chat:process.env.GOOGLE_JOIN_CHAT_ID, invite:process.env.GOOGLE_JOIN_INVITE,
  secret:process.env.GOOGLE_JOIN_WEBHOOK_SECRET, exportKey:process.env.GOOGLE_JOIN_EXPORT_KEY,
  redisUrl:process.env.GOOGLEJOIN_KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, redisToken:process.env.GOOGLEJOIN_KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
});
const configured = c => c.enabled && c.bot && /^[A-Za-z0-9_]{5,32}$/.test(c.username||'') && /^-\d+$/.test(c.chat||'') && fixedLink(c.invite) && c.secret?.length>=32 && c.exportKey?.length>=32 && c.redisUrl && c.redisToken;
function equal(a,b){if(typeof a!=='string'||typeof b!=='string')return false;return crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());}
function uid(c,id){return crypto.createHmac('sha256',c.secret).update(String(id)).digest('hex');}
function clickId(body){for(const k of ['gclid','gbraid','wbraid']){const v=body?.[k];if(typeof v==='string'&&/^[A-Za-z0-9_-]{8,512}$/.test(v))return {[k]:v};}return null;}
async function redis(c,...args){const response=await fetch(c.redisUrl,{method:'POST',headers:{Authorization:'Bearer '+c.redisToken,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(5000)});const json=await response.json();if(!response.ok||json.error)throw Error('storage');return json.result;}
async function telegram(c,method,args){const response=await fetch('https://api.telegram.org/bot'+c.bot+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(6000)});const json=await response.json();if(!response.ok||!json.ok)throw Error('telegram');return json.result;}
const makeHandler=(deps={redis,telegram,config,now:()=>Date.now(),token:()=>crypto.randomBytes(24).toString('base64url')})=>async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const c=deps.config();
  if(!configured(c))return res.status(503).json({error:'verification not configured'});
  const r=(...a)=>deps.redis(c,...a), t=(m,a)=>deps.telegram(c,m,a);
  try{
    if(req.method==='GET'&&req.query?.action==='admin'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'");
      res.setHeader('Referrer-Policy','no-referrer');
      return res.status(200).send('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Join verification administration</title><style>body{font:16px system-ui;max-width:480px;margin:40px auto;padding:16px}input,button{display:block;padding:12px;margin:12px 0;width:100%;box-sizing:border-box}</style><h1>Join verification</h1><form method="post" action="/api/google-join?action=setup"><label for="key">Administrator key</label><input type="password" id="key" name="key" autocomplete="off" required><button>Register dedicated Telegram webhook</button></form></html>');
    }
    if(req.method==='POST'&&req.query?.action==='setup'){
      const formKey=typeof req.body==='string'?new URLSearchParams(req.body).get('key'):req.body?.key;
      const correctHost=req.headers.host==='neweducationalpage.vercel.app';
      const sameOrigin=req.headers.origin==='https://neweducationalpage.vercel.app'||req.headers['sec-fetch-site']==='same-origin';
      if(!correctHost||!sameOrigin||!equal(formKey,c.exportKey))return res.status(403).json({error:'unauthorized'});
      const url='https://neweducationalpage.vercel.app/api/google-join?action=webhook';
      await t('setWebhook',{url,secret_token:c.secret,allowed_updates:['message','chat_member'],drop_pending_updates:false});
      const info=await t('getWebhookInfo',{});
      return res.status(200).json({registered:info.url===url,allowed_updates:info.allowed_updates||[],pending_updates:info.pending_update_count});
    }
    if(req.method==='GET'&&req.query?.action==='health'){
      const pong=await r('PING'); const bot=await t('getMe',{}); const rights=await t('getChatMember',{chat_id:c.chat,user_id:bot.id});
      return res.status(200).json({storage:pong==='PONG',bot:bot.username===c.username,channel_admin:rights.status==='administrator',webhook_registered:(await t('getWebhookInfo',{})).url==='https://neweducationalpage.vercel.app/api/google-join?action=webhook'});
    }
    if(req.method==='POST'&&req.query?.action==='start'){
      if(!req.headers.origin||req.headers.origin!=='https://'+req.headers.host)return res.status(403).json({error:'origin'});
      const click=clickId(req.body);
      if(req.body?.consent!==true||!click)return res.status(400).json({error:'consent and click id required'});
      const minute=Math.floor(deps.now()/60000);
      const ip=String(req.headers['x-forwarded-for']||'unknown').split(',')[0].trim();
      const limit=await r('EVAL',"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",1,PREFIX+'rate:'+minute+':'+uid(c,ip));
      if(Number(limit)>30)return res.status(429).json({error:'rate limit'});
      const token=deps.token(), session=JSON.stringify({click,createdAt:deps.now()});
      if(await r('SET',PREFIX+'session:'+token,session,'NX','EX',SESSION_TTL)!=='OK')throw Error('token');
      return res.status(200).json({url:'https://t.me/'+c.username+'?start='+token});
    }
    if(req.method==='POST'&&req.query?.action==='webhook'){
      if(!equal(req.headers['x-telegram-bot-api-secret-token'],c.secret))return res.status(401).json({error:'unauthorized'});
      const u=req.body||{}, message=u.message, update=u.chat_member;
      if(message?.chat?.type==='private'&&message.from?.id&&!message.from.is_bot){
        const token=String(message.text||'').match(/^\/start ([A-Za-z0-9_-]{32})$/)?.[1];
        if(!validToken(token))return res.status(200).json({ignored:true});
        const me=await t('getChatMember',{chat_id:c.chat,user_id:message.from.id});
        const user=uid(c,message.from.id);
        if(!member(me)){
          await r('EVAL',"local s=redis.call('GET',KEYS[1]); if not s then return 0 end; local x=redis.call('GET',KEYS[2]); if x and x~=ARGV[1] then return 0 end; if redis.call('EXISTS',KEYS[3])==1 then return 0 end; redis.call('SET',KEYS[2],ARGV[1],'EX',ARGV[3]); redis.call('SET',KEYS[3],ARGV[2],'EX',ARGV[3]); return 1",3,PREFIX+'session:'+token,PREFIX+'claimed:'+token,PREFIX+'pending:'+user,user,token,SESSION_TTL);
        }
        await t('sendMessage',{chat_id:message.chat.id,text:member(me)?'You are already a member. No new join will be counted.':'Continue to the channel using the button below. A new membership may be counted for ad measurement.',reply_markup:{inline_keyboard:[[{text:'Open Telegram channel',url:c.invite}]]}});
        return res.status(200).json({ok:true});
      }
      if(update&&String(update.chat?.id)===c.chat&&!member(update.old_chat_member)&&member(update.new_chat_member)&&update.new_chat_member?.user?.id&&!update.new_chat_member.user.is_bot){
        const user=uid(c,update.new_chat_member.user.id);
        const token=await r('GET',PREFIX+'pending:'+user);
        if(!validToken(token))return res.status(200).json({ignored:true});
        const raw=await r('GET',PREFIX+'session:'+token);
        if(!raw)return res.status(200).json({ignored:true});
        const session=typeof raw==='string'?JSON.parse(raw):raw;
        const occurred=Number(update.date)*1000;
        if(!Number.isFinite(occurred)||occurred<Math.floor(session.createdAt/1000)*1000||occurred>deps.now()+60000)return res.status(200).json({ignored:true});
        const orderId='tg-'+user;
        const record=JSON.stringify({...session.click,conversion_date_time:new Date(occurred).toISOString().replace('T',' ').replace(/\.\d{3}Z$/,'+00:00'),order_id:orderId,event_source:'APP'});
        await r('EVAL',"if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])==1 then return 0 end; redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]); redis.call('ZADD',KEYS[3],ARGV[4],ARGV[5]); redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',ARGV[6]); redis.call('DEL',KEYS[1],KEYS[4]); return 1",4,PREFIX+'pending:'+user,PREFIX+'record:'+orderId,PREFIX+'records',PREFIX+'session:'+token,token,record,RECORD_TTL,occurred,orderId,deps.now()-RECORD_TTL*1000);
        return res.status(200).json({ok:true});
      }
      return res.status(200).json({ignored:true});
    }
    if(req.method==='GET'&&req.query?.action==='export'){
      if(!equal(req.headers.authorization,'Bearer '+c.exportKey))return res.status(401).json({error:'unauthorized'});
      const offset=Math.max(0,Math.min(100000,Math.floor(Number(req.query.offset)||0)));
      const ids=await r('ZRANGE',PREFIX+'records',offset,offset+99);
      const values=ids?.length?await r('MGET',...ids.map(x=>PREFIX+'record:'+x)):[];
      return res.status(200).json({conversion_action_id:'7950621833',conversions:values.filter(Boolean).map(v=>typeof v==='string'?JSON.parse(v):v),next_offset:ids?.length===100?offset+100:null});
    }
    return res.status(404).json({error:'not found'});
  }catch(_){return res.status(503).json({error:'verification unavailable; retry'});}
};
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;
module.exports.member=member;
module.exports.clickId=clickId;
