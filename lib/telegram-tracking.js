const crypto = require('node:crypto');
const day = () => { const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value])); return parts.year+'-'+parts.month+'-'+parts.day; };
const prefix = 'dwg:neweducationalpage:v1:';
const enabled = () => process.env.TELEGRAM_TRACKING_ENABLED === 'true' && !!process.env.UPSTASH_REDIS_REST_URL && !!process.env.UPSTASH_REDIS_REST_TOKEN;
const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
async function redis(...args) {
  const response = await fetch(process.env.UPSTASH_REDIS_REST_URL,{method:'POST',headers:{Authorization:'Bearer '+process.env.UPSTASH_REDIS_REST_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(3000)});
  const result = await response.json();
  if(!response.ok || result.error) throw Error('storage unavailable');
  return result.result;
}
const addOnce = (key,counter) => redis('EVAL',"if redis.call('SET', KEYS[1], '1', 'NX', 'EX', 2592000) then redis.call('INCR', KEYS[2]); redis.call('EXPIRE', KEYS[2], 7776000); return 1 else return 0 end",2,prefix+key,prefix+counter);
const safeEqual = (a,b) => !!a && !!b && crypto.timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
const invite = value => typeof value === 'string' && /^https:\/\/t\.me\/(?:\+|joinchat\/)[A-Za-z0-9_-]+$/.test(value);
module.exports = {day,prefix,enabled,hash,redis,addOnce,safeEqual,invite};
