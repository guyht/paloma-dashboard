// Keep interaction geometry and control identifiers. Field values, page text,
// chart URLs, vessel identifiers and Signal K packets never enter an event.
interface UsageEvent {
  kind: string; at: number; target: string; x?: number; y?: number
  w?: number; h?: number; comment?: string; p95?: number
}
interface Batch { id: string; at: number; width: number; height: number; session: string; events: UsageEvent[] }
const session = crypto.randomUUID?.() || String(Math.random()).slice(2)
const pending: UsageEvent[] = []
let db: IDBDatabase | undefined
let sending = false
let collector = false
let status: HTMLElement | null = null
const endpoint = '/plugins/paloma-usage-local'
const uuid = () => crypto.randomUUID?.() || session + '-' + Date.now() + '-' + Math.random().toString(36).slice(2)
function identify(el: Element | null) {
  if (!el) return 'page'
  // AIS target nodes and resource lists contain dynamic IDs.
  const container = el.closest('#aisG,#resG,#rteList')
  const id = container?.id || el.closest('[id]')?.id || el.tagName.toLowerCase()
  return /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(id) ? id : 'element'
}
function write(event: UsageEvent) {
  if (pending.length >= 1024) pending.shift()
  pending.push(event)
  if (pending.length >= 200) flush()
}
function transaction(action: (store: IDBObjectStore) => void) {
  return new Promise<void>((resolve, reject) => {
    if (!db) { reject(new Error('Local storage unavailable')); return }
    const tx = db.transaction('batches', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    action(tx.objectStore('batches'))
  })
}
function readBatches(limit?: number): Promise<Batch[]> {
  if (!db) return Promise.resolve([])
  const req = db.transaction('batches').objectStore('batches').index('at').getAll(undefined, limit)
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error) })
}
async function flush() {
  if (!db || !pending.length) return
  const events = pending.splice(0, 200)
  const batch = { events, id: uuid(), at: Date.now(), width: innerWidth, height: innerHeight, session }
  try {
    await transaction(s => {
      s.put(batch)
      const count = s.count()
      count.onsuccess = () => {
        let excess = count.result - 500
        if (excess <= 0) return
        const cursor = s.index('at').openCursor()
        cursor.onsuccess = () => {
          const c = cursor.result
          if (c && excess-- > 0) { c.delete(); c.continue() }
        }
      }
    })
  } catch { const room = Math.max(0, 1024 - pending.length); if (room) pending.unshift(...events.slice(-room)); if(status)status.textContent='Device storage unavailable' }
}
async function sync(headers: () => Record<string,string>) {
  if (!collector || sending || !db) return
  sending = true
  try {
    await flush()
    for (const row of await readBatches(10)) {
      const r = await fetch(endpoint+'/batches', {method:'POST', headers:{...headers(),'Content-Type':'application/json'}, redirect:'error', body:JSON.stringify(row), signal:AbortSignal.timeout(5000)})
      if (!r.ok) break
      await transaction(s => s.delete(row.id))
    }
  } catch { /* Offline batches are retried. */ } finally { sending = false }
}
function beginAnnotation() {
  document.dispatchEvent(new Event('paloma-feedback-pick'))
  const layer = document.createElement('div')
  layer.className='feedback-picker'
  layer.tabIndex=0
  const cancel=document.createElement('button')
  cancel.className='tbtn';cancel.textContent='Cancel feedback'
  layer.append(cancel);document.body.append(layer);layer.focus()
  const rect=document.createElement('div');rect.className='feedback-box';layer.append(rect)
  const elementAt=(x:number,y:number)=>document.elementsFromPoint(x,y).find(el=>!layer.contains(el)) || null
  let start: {x:number;y:number;element:Element|null} | null=null
  const draw=(x:number,y:number,w:number,h:number)=>Object.assign(rect.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
  layer.onpointerdown=e=>{
    if(e.target===cancel)return
    start={x:e.clientX,y:e.clientY,element:elementAt(e.clientX,e.clientY)}
    layer.setPointerCapture(e.pointerId)
  }
  layer.onpointermove=e=>{
    if(start)draw(Math.min(e.clientX,start.x),Math.min(e.clientY,start.y),Math.abs(e.clientX-start.x),Math.abs(e.clientY-start.y))
    else{const r=elementAt(e.clientX,e.clientY)?.getBoundingClientRect(); if(r)draw(r.x,r.y,r.width,r.height)}
  }
  cancel.onclick=()=>layer.remove()
  layer.onkeydown=e=>{if(e.key==='Escape')layer.remove()}
  layer.onpointercancel=()=>{start=null}
  layer.onpointerup=e=>{
    if(!start)return
    const {x,y,element}=start;start=null
    const dragged=Math.hypot(e.clientX-x,e.clientY-y)>8
    const area=dragged?{x:Math.min(x,e.clientX),y:Math.min(y,e.clientY),width:Math.abs(x-e.clientX),height:Math.abs(y-e.clientY)}:element?.getBoundingClientRect()
    if(!area)return
    draw(area.x,area.y,area.width,area.height)
    layer.onpointermove=layer.onpointerdown=layer.onpointerup=null
    const form=document.createElement('form');form.className='feedback-form'
    const input=document.createElement('textarea');input.required=true;input.maxLength=2000;input.setAttribute('aria-label','Feedback');input.placeholder='What should improve here?'
    const save=document.createElement('button');save.className='tbtn';save.textContent='Save comment'
    form.append(input,save);layer.append(form);input.focus()
    form.onsubmit=e=>{e.preventDefault();if(!input.value.trim())return
      const note={kind:'comment',at:Date.now(),target:identify(element),x:Math.round(area.x),y:Math.round(area.y),w:Math.round(area.width),h:Math.round(area.height),comment:input.value.trim()}
      if(!db){save.textContent='Storage unavailable';return}
      const tx=db.transaction('notes','readwrite')
      tx.objectStore('notes').add(note);save.disabled=true
      tx.oncomplete=()=>{write(note);void flush();layer.remove();void showNotes()}
      tx.onabort=()=>{save.disabled=false;save.textContent='Retry saving'}}
  }
}

async function showNotes() {
  const list=document.getElementById('feedbackNotes')
  if(!db || !list)return
  const request=db.transaction('notes').objectStore('notes').openCursor(null,'prev')
  list.replaceChildren()
  request.onsuccess=()=>{
    const cursor=request.result
    if(!cursor || list.children.length>=10)return
    const item=document.createElement('li'),note=cursor.value as UsageEvent
    item.textContent=note.target+' — '+note.comment
    list.append(item);cursor.continue()
  }
}

export function startUsage(headers: () => Record<string,string>) {
  const settings=document.getElementById('usageTools')
  if(!settings)return
  settings.hidden=false
  status=document.getElementById('usageStatus')
  let open: IDBOpenDBRequest
  try { open=indexedDB.open('paloma-usage-'+location.pathname.replace(/index\.html$/,''),2) }
  catch { if(status)status.textContent='Device storage unavailable';return }
  open.onupgradeneeded=()=>{
    if(!open.result.objectStoreNames.contains('batches'))open.result.createObjectStore('batches',{keyPath:'id'}).createIndex('at','at')
    if(!open.result.objectStoreNames.contains('notes'))open.result.createObjectStore('notes',{autoIncrement:true})
  }
  open.onsuccess=()=>{db=open.result;void flush();void showNotes()}
  open.onerror=()=>{if(status)status.textContent='Device storage unavailable'}
  let lastMove=-Infinity
  for(const kind of ['pointermove','pointerdown','pointerup','click','change','input','scroll','wheel','focusin','keydown']) {
    document.addEventListener(kind,e=>{
      if (!(e.target instanceof Element) || e.target.closest('.feedback-picker'))return
      if (kind==='pointermove' || kind==='wheel' || kind==='scroll'){
        if(performance.now()-lastMove<80)return
        lastMove=performance.now()
      }
      const event:UsageEvent={at:Date.now(),kind,target:identify(e.target)}
      if(e instanceof MouseEvent){event.x=Math.round(e.clientX);event.y=Math.round(e.clientY)}
      write(event)
    },{capture:true,passive:true})
  }
  let frames:number[]=[],last=0,raf=0
  const sample=(t:number)=>{
    if(document.hidden){raf=0;last=0;return}
    if(last)frames.push(Math.round(t-last))
    last=t
    if(frames.length>=600){frames.sort((a,b)=>a-b);write({kind:'frame',at:Date.now(),target:'screen',p95:frames[Math.floor(frames.length*.95)]});frames=[]}
    raf=requestAnimationFrame(sample)
  }
  raf=requestAnimationFrame(sample)
  document.addEventListener('visibilitychange',()=>{write({kind:document.hidden?'hidden':'visible',at:Date.now(),target:'page'});if(document.hidden){cancelAnimationFrame(raf);raf=0;last=0;void flush()}else if(!raf)raf=requestAnimationFrame(sample)})
  window.addEventListener('pagehide',()=>void flush())
  setInterval(()=>{void flush();void sync(headers)},5000)
  const probe=async()=>{try{const r=await fetch(endpoint+'/status',{headers:headers(),redirect:'error',signal:AbortSignal.timeout(3000)});collector=r.ok && (await r.json()).collector==='paloma-usage-local'}catch{collector=false}
    if(status)status.textContent=collector?'Saved on device and synced to this Signal K server':'Saved on this device'
    void sync(headers)}
  void probe();setInterval(probe,60000);window.addEventListener('online',probe)
  document.getElementById('addFeedback')!.onclick=beginAnnotation
  document.getElementById('exportUsage')!.onclick=async()=>{
    await flush();const rows=await readBatches();const url=URL.createObjectURL(new Blob([JSON.stringify(rows)],{type:'application/json'}))
    const link=document.createElement('a');link.href=url;link.download='paloma-usage.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
  }
}
