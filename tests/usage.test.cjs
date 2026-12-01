const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const create = require('../tools/usage-plugin/index.cjs')

test('local collector filters payloads and idempotently saves a batch across retries', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'usage-test-'))
  const plugin = create({getDataDirPath: () => dir, error: assert.fail})
  plugin.start()
  t.after(async () => { plugin.stop(); await fs.rm(dir,{recursive:true,force:true}) })
  let receive
  plugin.registerWithRouter({get(){}, post(_path,fn){receive=fn}})
  const batch = {id:'a',session:'s',width:100,height:200,at:1,
    events:[{at:1,kind:'click',target:'wind',inputValue:'private'}]}
  const request = {body:batch,is:()=>true,get:name=>name==='origin'?'https://local.test':'local.test'}
  let status
  const res = {sendStatus(value){status=value}}
  await receive({...request,get:name=>name==='origin'?'https://other.test':'local.test'},res)
  assert.equal(status,403)
  await receive(request,res)
  assert.equal(status,204)
  await receive(request,res)
  const base=path.join(dir,'usage'), days=await fs.readdir(base)
  assert.deepEqual(await fs.readdir(path.join(base,days[0])),['a.json'])
  const saved=JSON.parse(await fs.readFile(path.join(base,days[0],'a.json')))
  assert.deepEqual(saved.events,[{kind:'click',target:'wind',at:1}])
  assert.equal(create.validate({...batch,id:'../escape'}),null)
})
