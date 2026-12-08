export type Bounds = [number,number,number,number]
export type LayerId = 'wind'|'gust'|'wave'|'current'|'pressure'|'precip'|'radar'|'lightning'
export const layerIds: LayerId[] = ['wind','gust','wave','current','pressure','precip','radar','lightning']
export type Frame = {valid:number;url:string}
export type Layer = {id:LayerId;kind:'forecast'|'observed';run:number|null;bounds:Bounds;width:number;height:number;frames:Frame[]}
export type Manifest = {source:string;maxAgeMinutes:number;layers:Partial<Record<LayerId,Layer>>;preview:boolean}
export type Grid = {values:Float32Array;north?:Float32Array}
export type Lightning = {points:[number,number,number][]}
export type WeatherFrame = Grid | Lightning
const fail = (message:string):never => { throw new Error(message) }
function record(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Invalid weather object')
  return value as Record<string,unknown>
}
function time(value:unknown):number {
  const t = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) ? Date.parse(value) : NaN
  if (!Number.isFinite(t)) return fail('Invalid weather timestamp; expected UTC')
  return t
}
function integer(value:unknown,min:number,max:number):number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return fail('Invalid weather grid or count')
  return value
}
export function weatherUrl(value:unknown,base:string):string {
  if (typeof value !== 'string' || !value || value.length > 2048) return fail('Invalid weather URL')
  const u = new URL(value,base)
  const b = new URL(base)
  if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && u.origin === b.origin)) || u.username || u.password || u.hash) return fail('Weather URLs must use HTTPS or same-origin HTTP')
  return u.href
}
function bounds(value:unknown):Bounds {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(n=>typeof n==='number' && Number.isFinite(n))) return fail('Invalid weather bounds')
  const [w,s,e,n] = value
  if(w < -180 || w >= 180 || e <= w || e > w+360 || s < -85 || n > 85 || n <= s) return fail('Invalid weather bounds')
  return [w,s,e,n]
}
const isFlow = (id:LayerId) => id==='wind'||id==='current'
export function parseManifest(value:unknown,base:string):Manifest {
  const r=record(value), raw=record(r.layers), layers:Manifest['layers']={}
  if(r.v!==1 || typeof r.source!=='string' || !r.source.trim() || r.source.length>80) return fail('Invalid weather manifest version or source')
  const maxAgeMinutes=integer(r.maxAgeMinutes,1,10080)
  for(const key of Object.keys(raw)) if(!layerIds.includes(key as LayerId)) fail('Unknown weather layer')
  for(const id of layerIds) {
    if(!Object.hasOwn(raw,id)) continue
    const def=record(raw[id])
    const kind=id==='radar'||id==='lightning'?'observed':'forecast'
    const run=kind==='forecast'?time(def.run):null
    const width=id==='lightning'?0:integer(def.width,2,512), height=id==='lightning'?0:integer(def.height,2,512)
    if(!Array.isArray(def.frames)||!def.frames.length||def.frames.length>144) return fail('Invalid weather frame count')
    let previous=-Infinity
    const frames=def.frames.map(entry=>{
      const f=record(entry), valid=time(f.valid)
      if(valid<=previous || (run!==null && valid<run)) fail('Non-increasing or pre-run weather timestamp')
      previous=valid
      return {valid,url:weatherUrl(f.url,base)}
    })
    layers[id]={id,kind,run,bounds:bounds(def.bounds),width,height,frames}
  }
  if(!Object.keys(layers).length) return fail('No weather layers supplied')
  return { source:r.source.trim(), maxAgeMinutes, layers, preview:false }
}
function wrapLon(lon:number,w:number) { return ((lon-w)%360+360)%360+w }
export function coverage(layer:Layer,view:Bounds):boolean {
  const [w,s,e,n]=layer.bounds
  const [vw,vs,ve,vn]=view
  if(vn<s||vs>n) return false
  const span=ve>=vw?ve-vw:ve-vw+360
  if(span>=360) return true
  const a=wrapLon(vw,w)
  return a<=e || a+span>=w+360
}
export function parseFrame(value:unknown,layer:Layer,valid=0):WeatherFrame {
  const r=record(value)
  if(layer.id==='lightning') {
    if(!Array.isArray(r.points)||r.points.length>3000) return fail('Invalid lightning records')
    const [w,s,e,n]=layer.bounds
    return {points:r.points.map(row=>{
      if(!Array.isArray(row)||row.length!==3||!Number.isFinite(row[0])||!Number.isFinite(row[1])) return fail('Invalid strike')
      const [lon,lat,t]=[wrapLon(row[0],w),row[1],time(row[2])]
      if(lon>e||lat<s||lat>n||t>valid||t<valid-15*60000) return fail('Strike outside frame bounds or 15-minute observation window')
      return [lon,lat,t]
    })}
  }
  function component(value:unknown, min:number,max:number) {
    if(!Array.isArray(value)||value.length!==layer.width*layer.height) return fail('Weather frame has wrong grid size')
    return Float32Array.from(value.map(n=>{
      if(n===null) return NaN
      if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max) return fail('Invalid weather grid value')
      return n
    }))
  }
  // Pressure is mean-sea-level hPa, precip is mm/h. Both bands are deliberately
  // wide so a real frame is never rejected on a rare reading; the grid is still
  // bounded so a corrupt frame cannot produce absurd contours.
  const max=layer.id==='pressure'?1100:layer.id==='precip'?200:layer.id==='current'?20:layer.id==='wave'?45:layer.id==='radar'?100:150
  const min=layer.id==='pressure'?870:isFlow(layer.id)?-max:layer.id==='radar'?-40:0
  const values=component(r.values,min,max)
  return isFlow(layer.id)?{values,north:component(r.north,min,max)}:{values}
}
export function sample(layer:Layer,frame:Grid,lon:number,lat:number):[number,number]|null {
  const [w,s,e,n]=layer.bounds
  // 360° grids use identical seam values at both edges.
  lon=wrapLon(lon,w)
  if(lon>e||lat<s||lat>n) return null
  const x=(lon-w)/(e-w)*(layer.width-1), y=(n-lat)/(n-s)*(layer.height-1)
  const ix=Math.floor(x),iy=Math.floor(y), fx=x-ix,fy=y-iy
  let u=0,v=0
  for(let dy=0;dy<2;dy++) for(let dx=0;dx<2;dx++) {
    const weight=(dx?fx:1-fx)*(dy?fy:1-fy)
    if(!weight) continue
    const index=(iy+dy)*layer.width+ix+dx
    const a=frame.values[index],b=frame.north?.[index]??0
    if(!Number.isFinite(a)||!Number.isFinite(b)) return null
    u+=a*weight;v+=b*weight
  }
  return [u,v]
}
export function timeline(layer:Layer,position:number) {
  const {frames}=layer, first=frames[0].valid, last=frames[frames.length-1].valid
  const target=Math.round(first+(last-first)*Math.max(0,Math.min(1,position)))
  let a=0
  while(a+1<frames.length && frames[a+1].valid<=target) a++
  const right=frames[a+1]
  if(right && layer.kind==='forecast' && right.valid-frames[a].valid<=6*3600000 && target>frames[a].valid) {
    return {a,b:a+1,mix:(target-frames[a].valid)/(right.valid-frames[a].valid),valid:target}
  }
  return {a,b:a,mix:0,valid:frames[a].valid}
}
export function status(m:Manifest,l:Layer,now=Date.now()) {
  if(m.preview) return 'Synthetic preview'
  const age=l.run??l.frames[l.frames.length-1].valid
  if(age>now+5*60000) return 'Feed time is ahead of device'
  if(now-age>m.maxAgeMinutes*60000) return l.kind==='forecast'?'Stale forecast':'Stale observations'
  return l.kind==='forecast'?'Forecast':'Observed'
}
export function preview():Manifest {
  const layers:Manifest['layers']={}
  const run=Date.UTC(2026,11,1,12)
  for(const id of ['wind','gust','wave','current','pressure','precip'] as const) {
    layers[id]={id,kind:'forecast',run,width:57,height:37,bounds:[-100,-5,-48,29],frames:Array.from({length:13},(_,i)=>({valid:run+i*3*3600000,url:''}))}
  }
  return {preview:true,source:'Caribbean demo',maxAgeMinutes:1,layers}
}
export function previewFrame(l:Layer,index:number):Grid {
  const values=new Float32Array(l.width*l.height)
  const north=isFlow(l.id)?new Float32Array(values.length):undefined
  for(let y=0;y<l.height;y++) for(let x=0;x<l.width;x++) {
    const p=y*l.width+x,t=index*.26,cx=.52+index*.013,cy=.54-index*.009
    const dx=x/(l.width-1)-cx,dy=y/(l.height-1)-cy
    const d=Math.hypot(dx,dy),angle=Math.atan2(dy,dx)+Math.PI*.54
    const ripple=.5+.5*Math.sin(x*.27+y*.29+t),band=.5+.5*Math.cos(y*.24-t)
    const mass=Math.exp(-10*d*d)
    if(l.id==='wind') { values[p]=-3+Math.cos(angle)*(9+10*mass)*(.35+.65*band);north![p]=-Math.sin(angle)*(8+7*mass)*(.4+.6*band) }
    if(l.id==='gust') values[p]=4+18*mass+8*ripple
    if(l.id==='wave') values[p]=.4+3*mass+1.7*band*ripple
    if(l.id==='current') { values[p]=-1.2*mass+.8*ripple;north![p]=.55*Math.sin(x*.18-y*.15+t) }
    // A synthetic synoptic pattern: a trough to the south-west and a ridge to
    // the north-east, so the preview always carries real extrema for isobars.
    if(l.id==='pressure') values[p]=1013+11*Math.sin((x/(l.width-1)-.3)*Math.PI*1.4)*Math.cos((y/(l.height-1)-.55)*Math.PI*1.1)-6*(1-Math.min(1,d*3))
    if(l.id==='precip') values[p]=Math.max(0,3.5*mass*ripple+.6*band)
  }
  return {values,north}
}
