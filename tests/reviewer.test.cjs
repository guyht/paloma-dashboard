const test = require('node:test')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('local reviewer counts duplicate uploads once and skips unchanged evidence', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'paloma-review-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const input = path.join(dir,'input.json'), output = path.join(dir,'reports')
  const batch = { id:'fixture',session:'a',events:[
    {target:'windCard',kind:'click'}, {target:'windCard',kind:'comment',comment:'Bigger label'}
  ]}
  fs.writeFileSync(input,JSON.stringify([batch,batch]))
  const run=()=>execFileSync('python3',['tools/review_usage.py',input,output],{encoding:'utf8'}).trim()
  const result=JSON.parse(fs.readFileSync(run()))
  assert.equal(result.evidence.sessions,1)
  assert.equal(result.evidence.batches,1)
  assert.equal(result.evidence.comments[0].comment,'Bigger label')
  assert.deepEqual(result.evidence.interactions,[['click','windCard',1],['comment','windCard',1]])
  assert.equal(run(),'')
})
