const t=require('../lib/telegram-tracking');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'method'});
  if(!t.enabled()||!process.env.TRACKING_REPORT_SECRET)return res.status(503).json({error:'not configured'});
  if(!t.safeEqual(req.headers.authorization,'Bearer '+process.env.TRACKING_REPORT_SECRET))return res.status(401).json({error:'unauthorized'});
  const date=req.query?.date || t.day();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:'date'});
  try{
    const [clicks,joins]=await t.redis('MGET',t.prefix+'clicks:'+date,t.prefix+'channel-joins:'+date);
    return res.status(200).json({date,timezone:'Asia/Kolkata',tracked_clicks:Number(clicks||0),channel_unique_join_requests:Number(joins||0),attribution:'channel-wide; not attributed to landing page or ads'});
  }catch(_){return res.status(503).json({error:'unavailable'});}
};
