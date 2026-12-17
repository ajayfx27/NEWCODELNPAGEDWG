const t=require('../lib/telegram-tracking');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'method'});
  if(!t.enabled()||!process.env.TELEGRAM_CHAT_ID||!t.invite(process.env.TELEGRAM_TRACKING_INVITE_URL)||!process.env.TELEGRAM_WEBHOOK_SECRET)return res.status(503).json({error:'tracking not configured'});
  if(!t.safeEqual(req.headers['x-telegram-bot-api-secret-token'],process.env.TELEGRAM_WEBHOOK_SECRET))return res.status(401).json({error:'unauthorized'});
  const request=req.body?.chat_join_request;
  if(!request || String(request.chat?.id)!==process.env.TELEGRAM_CHAT_ID || request.invite_link?.invite_link!==process.env.TELEGRAM_TRACKING_INVITE_URL || !request.from?.id)return res.status(200).json({ignored:true});
  try{
    await t.addOnce('join:'+t.hash(process.env.TELEGRAM_WEBHOOK_SECRET+':'+request.from.id),'joins:'+t.day());
    return res.status(200).json({ok:true});
  }catch(_){return res.status(503).json({error:'retry'});}
};
