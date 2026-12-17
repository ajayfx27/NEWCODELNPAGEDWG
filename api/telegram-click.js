const t=require('../lib/telegram-tracking');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'method'});
  if(!t.enabled() || !t.invite(process.env.TELEGRAM_TRACKING_INVITE_URL))return res.status(503).json({error:'tracking not configured'});
  if(req.headers.origin && req.headers.origin !== 'https://'+req.headers.host)return res.status(403).json({error:'origin'});
  const id=req.body?.id;
  if(typeof id!=='string'|| !/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({error:'invalid id'});
  try {
    await t.addOnce('click:'+id,'clicks:'+t.day());
    return res.status(200).json({invite:process.env.TELEGRAM_TRACKING_INVITE_URL});
  }catch(_){return res.status(503).json({error:'tracking unavailable'});}
};
