// Optional on-boat receiver. The review process reads files locally or over a private copy.
// No HTTP endpoint exposes recorded comments or interaction history.
const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const kinds = new Set(['pointermove','pointerdown','pointerup','click','change','input','scroll','wheel','focusin','keydown','hidden','visible','frame','comment'])
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,90}$/.test(value)
function validate(batch) {
  if (!batch || !identifier(batch.id) || !identifier(batch.session) || !Number.isSafeInteger(batch.at) ||
      !Number.isSafeInteger(batch.width) || !Number.isSafeInteger(batch.height) ||
      !Array.isArray(batch.events) || !batch.events.length || batch.events.length > 200) return null
  const events=[]
  for(const entry of batch.events){
    if(!entry || !kinds.has(entry.kind) || !identifier(entry.target) || !Number.isSafeInteger(entry.at)) return null
    const event={kind:entry.kind,target:entry.target,at:entry.at}
    for(const key of ['x','y','w','h','p95']){
      if(entry[key]!==undefined){if(!Number.isSafeInteger(entry[key]))return null;event[key]=entry[key]}
    }
    if(entry.kind==='comment'){if(typeof entry.comment!=='string'||entry.comment.length>2000)return null;event.comment=entry.comment}
    events.push(event)
  }
  return {id:batch.id,session:batch.session,at:batch.at,width:batch.width,height:batch.height,events}
}
module.exports = app => {
  let active=false,timer,dir
  const plugin = {id:'paloma-usage-local',name:'Paloma local usage',description:'Collect dashboard interaction batches on this Signal K server.',
    schema:{type:'object',properties:{}}}
  async function prune() {
    const cutoff=new Date(Date.now()-7*86400000).toISOString().slice(0,10)
    for(const day of await fs.readdir(dir))if(/^\d{4}-\d\d-\d\d$/.test(day)&&day<cutoff)await fs.rm(path.join(dir,day),{recursive:true,force:true})
  }
  plugin.start=()=>{
    dir=path.join(app.getDataDirPath(),'usage')
    fs.mkdir(dir,{recursive:true,mode:0o700}).then(prune).catch(e=>app.error(e.message))
    active=true;timer=setInterval(()=>prune().catch(e=>app.error(e.message)),3600000)
  }
  plugin.stop=()=>{active=false;clearInterval(timer)}
  plugin.registerWithRouter=router=>{
    router.get('/status',(_req,res)=>res.status(active?200:503).json({collector:plugin.id}))
    router.post('/batches',async(req,res)=>{
      if(!active)return res.sendStatus(503)
      let origin
      try { origin=new URL(req.get('origin')) } catch { return res.sendStatus(403) }
      if(origin.host!==req.get('host') || !req.is('application/json'))return res.sendStatus(403)
      const batch=validate(req.body)
      if(!batch)return res.sendStatus(400)
      const folder=path.join(dir,new Date().toISOString().slice(0,10)),target=path.join(folder,batch.id+'.json')
      const tmp=path.join(folder,'.'+crypto.randomUUID())
      try {
        await fs.mkdir(folder,{recursive:true,mode:0o700})
        await fs.writeFile(tmp,JSON.stringify(batch),{mode:0o600,flag:'wx'})
        try {await fs.link(tmp,target)} catch(e){if(e.code!=='EEXIST')throw e}
        res.sendStatus(204)
      } catch { res.sendStatus(503) } finally { await fs.unlink(tmp).catch(()=>{}) }
    })
  }
  return plugin
}
module.exports.validate=validate
