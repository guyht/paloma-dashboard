import './weather.css'
import { advanceThroughField, flowBudget, traceTail, type FlowPoint } from './weather-flow'
import { TimeAxis } from './time-axis'
import { HOUR } from './time-axis-model'
import type * as GeoJSON from 'geojson'
import type { Map as MapLibre, CanvasSource, GeoJSONSource } from 'maplibre-gl'
import { type Bounds, type Grid, type Layer, type LayerId, type Manifest, type WeatherFrame, coverage, layerIds, parseFrame, parseManifest, preview, previewFrame, sample, status, timeline, weatherUrl } from './weather-data'
import { type FieldMode, type OverlayId, type OverlayState, availability, defaultOverlays, fieldStorageKey, layerGroups, layerTiles, modeFromMap, overlayAvailability, overlayLabels, readOverlays, resolveField } from './weather-layers'
import { FieldCanvas, landMask, paintField, sampleChart, type ChartTiles, type Texture } from './weather-field'
import { clipSegment, isobarCentres, isobars, placeIsobarLabels, type IsobarCentre, type IsobarLevel } from './weather-isobars'

const fillId='paloma-weather-field', glyphId='paloma-weather-vectors', strikeId='paloma-weather-lightning', flowId='paloma-weather-flow'
const isobarId='paloma-weather-isobars'
export const isWeatherLayer = (id?:string) => id===fillId||id===glyphId||id===strikeId||id===flowId||id===isobarId
export function weatherAboveBasemap(map:MapLibre,id:string) {
  const first=[fillId,isobarId,glyphId,strikeId].find(candidate=>map.getLayer(candidate))
  if(first&&map.getLayer(id)) map.moveLayer(id,first)
}
// Icons are the approved set: a drawn mark per layer, no font glyphs.
const icons:Record<string,string>={
  wind:'<path d="M3.4 8.6h11.2a2.9 2.9 0 1 0-2.9-2.9"/><path d="M3.4 13h14.4a2.9 2.9 0 1 1-2.9 2.9"/><path d="M3.4 17.4h6.4"/>',
  gust:'<path d="M3.4 8.6h11.2a2.9 2.9 0 1 0-2.9-2.9"/><path d="M3.4 13h14.4a2.9 2.9 0 1 1-2.9 2.9"/>',
  pressure:'<circle cx="12" cy="12" r="8"/><path d="M8 12h8M12 8v8"/>',
  wave:'<path d="M12 2.8v9.6"/><path d="M8.2 8.8 12 12.6l3.8-3.8"/><path d="M3.2 16.6c1.5-1.5 3-1.5 4.4 0s3 1.5 4.4 0 3-1.5 4.4 0 3 1.5 4.4 0"/>',
  wavePeriod:'<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  waveDirection:'<path d="M3 12h12"/><path d="M15 8l4 4-4 4"/>',
  swell:'<path d="M2.6 10.4c1.6-1.6 3.2-1.6 4.8 0s3.2 1.6 4.8 0 3.2-1.6 4.8 0 3.2 1.6 4.8 0"/><path d="M2.6 16c1.6-1.6 3.2-1.6 4.8 0s3.2 1.6 4.8 0 3.2-1.6 4.8 0 3.2 1.6 4.8 0"/><path d="M12 2.2v3.6M9.7 4.1 12 6.4l2.3-2.3"/>',
  swellPeriod:'<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  swellDirection:'<path d="M3 12h12"/><path d="M15 8l4 4-4 4"/>',
  current:'<path d="M2.6 12c3-3 6-3 9 0s6 3 9 0"/><path d="M4 7.6c2.6-2.2 5.4-2.2 8 0"/>',
  precip:'<path d="M7.4 14.8a3.9 3.9 0 0 1 .5-7.8 5.2 5.2 0 0 1 9.8 1.5 3.2 3.2 0 0 1-.6 6.3H7.4Z"/><path d="M7.6 19.2h2.2M12.4 19.2h4.4"/>',
  radar:'<path d="M12 3.4 17.6 15.2H6.4L12 3.4Z"/><path d="M12 18.2v2.4"/>',
  lightning:'<path d="M13 2.6 6.6 13.4h4.6L10.4 21.4 17.4 10.2h-4.8l.4-7.6Z"/>'
}
function iconMark(id:LayerId) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','18');svg.setAttribute('height','18')
  svg.setAttribute('aria-hidden','true');svg.classList.add('weather-ic')
  svg.innerHTML=icons[id]??icons.wind
  return svg
}
const scales:Record<LayerId,{stops:number[];colors:string[];unit:string}>={
  wind:{stops:[0,10,20,30,40,55],colors:['#205b79','#23b9ab','#c6d756','#ffad52','#ee6269','#a85ccd'],unit:'kn'},
  gust:{stops:[0,15,25,35,45,60],colors:['#205b79','#23b9ab','#c6d756','#ffad52','#ee6269','#a85ccd'],unit:'kn'},
  wave:{stops:[0,1,2,3,5,8],colors:['#205b79','#258aaa','#36c4ba','#bcda75','#ffaf67','#e46491'],unit:'m'},
  current:{stops:[0,.5,1,2,3,4],colors:['#2c547d','#347ec1','#4db9e0','#66d9d4','#d2d97d','#ffab77'],unit:'kn'},
  pressure:{stops:[980,996,1012,1028,1044],colors:['#4b3f8f','#2b7fb8','#8fbf8a','#d9a24a','#a8483f'],unit:'hPa'},
  precip:{stops:[0,1,4,10,25],colors:['#a9d5e8','#5aa7d6','#2f74b5','#5c4b9e','#8e2f6b'],unit:'mm/h'},
  wavePeriod:{stops:[3,6,9,12,18],colors:['#205b79','#258aaa','#36c4ba','#bcda75','#e46491'],unit:'s'},
  waveDirection:{stops:[0,90,180,270,360],colors:['#205b79','#23b9ab','#c6d756','#ee6269','#a85ccd'],unit:'°'},
  swell:{stops:[0,1,2,3,5,8],colors:['#205b79','#258aaa','#36c4ba','#bcda75','#ffaf67','#e46491'],unit:'m'},
  swellPeriod:{stops:[3,6,9,12,18],colors:['#205b79','#258aaa','#36c4ba','#bcda75','#e46491'],unit:'s'},
  swellDirection:{stops:[0,90,180,270,360],colors:['#205b79','#23b9ab','#c6d756','#ee6269','#a85ccd'],unit:'°'},
  radar:{stops:[5,15,25,35,45,55],colors:['#559ed2','#32c99a','#90d453','#efd959','#f08a4e','#c95088'],unit:'dBZ'},
  lightning:{stops:[0,5,10,15],colors:['#fff0a0','#ffad5b','#e47c8b','#a77cb6'],unit:'min old'}
}
const hex = (s:string):[number,number,number] => [parseInt(s.slice(1,3),16),parseInt(s.slice(3,5),16),parseInt(s.slice(5,7),16)]
// A tile's strip is the real scale the field is drawn with, not a new palette.
const paletteGradient = (id:LayerId) => 'linear-gradient(90deg,'+scales[id].colors.join(',')+')'
const xyz = (lon:number,lat:number)=>[lon,lat] as [number,number]
const yMerc = (lat:number) => Math.log(Math.tan(Math.PI/4 + lat*Math.PI/360))
const yLat = (y:number) => (Math.atan(Math.exp(y))-Math.PI/4)*360/Math.PI
// Vector edges meet at local tangent normals. A single, subpixel ribbon
// avoids the bright rectangular stamps that accumulate with canvas feedback.
function paintStreamline(ctx:CanvasRenderingContext2D,trail:FlowPoint[],size:number,opacity:number) {
  if(trail.length<2 || opacity<.02)return
  const tail=trail[trail.length-1],head=trail[0]
  if(Math.hypot(head[0]-tail[0],head[1]-tail[1])<1)return
  const gradient=ctx.createLinearGradient(tail[0],tail[1],head[0],head[1])
  gradient.addColorStop(0,'rgba(236,250,230,0)')
  gradient.addColorStop(.29,'rgba(236,250,230,'+(.16*opacity)+')')
  gradient.addColorStop(.8,'rgba(238,252,231,'+(.80*opacity)+')')
  gradient.addColorStop(1,'rgba(249,253,233,'+(.96*opacity)+')')
  const left:FlowPoint[]=[],right:FlowPoint[]=[]
  for(let i=0;i<trail.length;i++){
    const [x,y]=trail[i],near=trail[Math.max(0,i-1)],far=trail[Math.min(trail.length-1,i+1)]
    const dx=near[0]-far[0],dy=near[1]-far[1],distance=Math.hypot(dx,dy)||1
    const progress=i/(trail.length-1)
    const width=size*(.12+.88*Math.sin(Math.PI*(.36+.64*progress)))
    const nx=dy/distance*width,ny=-dx/distance*width
    left.push([x+nx,y+ny]);right.push([x-nx,y-ny])
  }
  ctx.beginPath();ctx.moveTo(...left[0])
  for(let i=1;i<left.length;i++)ctx.lineTo(...left[i])
  for(let i=right.length-1;i>=0;i--)ctx.lineTo(...right[i])
  ctx.closePath()
  ctx.fillStyle=gradient;ctx.fill()
}
const normalize = (lon:number) => ((lon+180)%360+360)%360-180
const toKn=1.94384449
function clearLayer(map:MapLibre,id:string) {
  if(map.getLayer(id)) map.removeLayer(id)
  if(map.getSource(id)) map.removeSource(id)
}
function element<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string):HTMLElementTagNameMap[K] {
  const el=document.createElement(tag)
  if(text) el.textContent=text
  return el
}
function button(label:string) { const el=element('button',label);el.type='button';return el }
const utcText=(stamp:number)=>new Date(stamp).toISOString().slice(0,16).replace('T',' ')+' UTC'
const lastValid=(layer:Layer)=>layer.frames[layer.frames.length-1].valid
const motion=window.matchMedia('(prefers-reduced-motion: reduce)')
const reduced=()=>motion.matches

class WeatherPane {
  private map:MapLibre|null=null
  private manifest:Manifest|null=null
  private manifestUrl:string|null=null
  private custom=false
  private frameAbort:AbortController|null=null
  private manifestAbort:AbortController|null=null
  private visible=false
  private position=0
  private active:LayerId='wind'
  private displayValid:number|null=null
  private frames=new Map<string,WeatherFrame>()
  private frameFault=''
  private panTimer=0
  private pending=false
  private flowRaf=0
  private flowBlocked=false
  private flowTier=0
  private flowCtx:CanvasRenderingContext2D|null=null
  private flowLast=0
  private flowSlow=0
  private flowKey=''
  private flowBounds:Bounds|null=null
  private particles:{x:number;y:number;age:number;life:number;phase:number}[]=[]
  private field:{layer:Layer;a:Grid;b:Grid;mix:number}|null=null
  // The wind arrows are an overlay, not a property of the field: this is the
  // wind layer at the current time, whatever field is being drawn underneath.
  private flowData:{layer:Layer;a:Grid;b:Grid;mix:number}|null=null
  private strikesAbort:AbortController|null=null
  private strikeFrames=new Map<string,WeatherFrame>()
  private overlayState:OverlayState={...defaultOverlays}
  private chart:ChartTiles|null=null
  private fieldTexture:Texture|null=null
  private fieldKey=''
  private decode=0
  private chartMs=0
  private maskSamples=0
  private lastView=''
  private scrub=false
  private scrubRaf=0
  private retryTimer=0
  private scrubTimer=0
  private chartCache=new Map<string,{texture:Texture;mask:Uint8Array;land:number}>()
  private fieldCanvas=new FieldCanvas()
  private opacity=55
  private fadeRaf=0
  private opacityInput=element('input')
  private opacityOut=element('output')
  private panel=element('section')
  private heading=element('strong','Weather')
  private closeButton=button('Close')
  private change=button('Feed')
  private layersButton=button('Layers')
  private sheet=element('section')
  private sheetScroll=element('div')
  private sheetBody=element('div')
  private sheetOverlays=element('div')
  private sheetScrim=element('div')
  private sheetDone=button('Done')
  private sheetClose=button('Close the layer sheet')
  private sourceNote=element('div')
  private freshness=element('span')
  private viewport=element('span')
  private legend=element('div')
  private sourceForm=element('form')
  private input=element('input')
  private feedMessage=element('p')
  private previewButton=button('Use preview')
  private lastFocus:HTMLElement|null=null
  private axisHost=element('div')
  private axis:TimeAxis
  private playWindow:number[]=[]
  private isobarCanvas:HTMLCanvasElement|null=null
  private isobarAbort:AbortController|null=null
  private isobarFrames=new Map<string,Grid>()
  private isobarKey=''
  private isobarLevels:IsobarLevel[]=[]
  private isobarCentresData:IsobarCentre[]=[]

  constructor() {
    this.panel.className='weather-drawer'
    this.panel.hidden=true
    this.panel.setAttribute('aria-label','Weather')
    const bar=element('div')
    bar.className='weather-head'
    const left=element('div')
    this.heading.className='weather-title'
    this.freshness.className='weather-freshness'
    left.append(this.heading,this.freshness)
    this.layersButton.className='weather-layers-btn'
    this.layersButton.id='weatherLayersBtn'
    this.layersButton.setAttribute('aria-haspopup','dialog')
    this.layersButton.setAttribute('aria-expanded','false')
    bar.append(left,this.layersButton,this.change,this.closeButton)
    try { const saved=localStorage.getItem('paloma-weather-overlays');this.overlayState=readOverlays(saved) } catch {}
    this.buildSheet()
    // Field opacity: the design's one control over the wash. 0 % leaves the
    // bare chart, 100 % is a full multiply; 55 % is the approved default.
    const fieldRow=element('div')
    fieldRow.className='weather-field'
    const fieldLabel=element('label','Opacity')
    this.opacityInput.type='range';this.opacityInput.min='0';this.opacityInput.max='100';this.opacityInput.step='1'
    this.opacityInput.id='weatherFieldOpacity'
    this.opacityInput.setAttribute('aria-label','Field opacity')
    this.opacityOut.className='weather-marker'
    try { const saved=localStorage.getItem('paloma-weather-opacity'),value=Number(saved);if(saved!==null&&Number.isFinite(value)&&value>=0&&value<=100)this.opacity=value } catch {}
    this.opacityInput.value=String(this.opacity);this.opacityOut.textContent=this.opacity+' %'
    this.opacityInput.oninput=()=>{
      this.opacity=Number(this.opacityInput.value);this.opacityOut.textContent=this.opacity+' %'
      this.fieldCanvas.setOpacity(this.opacity/100)
      try { localStorage.setItem('paloma-weather-opacity',String(this.opacity)) } catch {}
    }
    fieldLabel.append(this.opacityInput);fieldRow.append(fieldLabel,this.opacityOut)
    this.legend.className='weather-legend'
    this.sourceNote.className='weather-meta'
    this.viewport.className='weather-viewport'
    this.viewport.setAttribute('role','status')
    this.sourceForm.className='weather-source-form'
    this.sourceForm.hidden=true
    const label=element('label','Weather manifest URL')
    this.input.type='text';this.input.inputMode='url';this.input.autocomplete='off';this.input.spellcheck=false
    this.input.placeholder='/weather/manifest.json'
    label.append(this.input)
    const submit=element('button','Load feed');submit.type='submit'
    this.feedMessage.className='weather-feed-message'
    this.sourceForm.append(label,submit,this.previewButton,this.feedMessage)
    this.panel.append(bar,fieldRow,this.legend,this.sourceNote,this.viewport,this.sourceForm)
    this.axisHost.className='weather-axis-host'
    this.axis=new TimeAxis(this.axisHost,{host:'weather',allowPast:false,onTime:time=>{
      if(!this.visible) return
      const layer=this.manifest?.layers[this.active]
      if(!layer) return
      this.position=this.positionFor(time,layer)
      // A finger on the rail is changing the view faster than a full bake can
      // keep up with (WX-2): half resolution, flow parked, one bake per
      // animation frame. Playback is already paced, so it paints directly.
      if(this.axis.isPlaying){ void this.paint(); return }
      this.scrub=true
      clearTimeout(this.scrubTimer)
      this.scrubTimer=window.setTimeout(()=>{this.scrub=false;if(this.visible) void this.paint()},260)
      if(this.scrubRaf) return
      this.scrubRaf=requestAnimationFrame(()=>{this.scrubRaf=0;if(this.visible) void this.paint()})
    }})
    this.closeButton.onclick=()=>this.close()
    this.layersButton.onclick=()=>this.sheetOpen?this.closeSheet():this.openSheet()
    this.sheetClose.onclick=()=>this.closeSheet()
    this.sheetDone.onclick=()=>this.closeSheet()
    this.sheetScrim.onclick=()=>this.closeSheet()
    this.sheet.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.closeSheet()}})
    // The helm switches between anchor and underway; the field follows the
    // choice remembered for that mode rather than resetting to a default.
    window.addEventListener('paloma-map-mode',()=>{if(this.visible)this.applyModeField()})
    this.change.onclick=()=>{
      this.sourceForm.hidden=!this.sourceForm.hidden
      this.change.setAttribute('aria-expanded',String(!this.sourceForm.hidden))
      if(!this.sourceForm.hidden) this.input.focus()
    }
    this.sourceForm.onsubmit=(e)=>{e.preventDefault();this.configure(this.input.value.trim())}
    this.previewButton.onclick=()=>this.configure(null)
    this.panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close()}})
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){this.stop();this.endFlow()}
      else if(this.field) this.refreshFlow()
    })
    motion.addEventListener('change',()=>this.refreshFlow())
    window.addEventListener('online',()=>{if(this.visible&&this.manifestUrl) void this.load()})
    window.addEventListener('offline',()=>{this.refreshCoverage();this.refreshFlow()})
    try { const saved=localStorage.getItem('paloma-weather-feed');if(saved){this.manifestUrl=weatherUrl(saved,location.href);this.custom=true} } catch {}
  }

  open(returnTo?: HTMLElement) {
    const stage=document.getElementById('chartWrap')??document.body
    if(!this.panel.isConnected) stage.append(this.panel)
    if(!this.sheet.isConnected) document.body.append(this.sheetScrim,this.sheet)
    if(this.axisHost.parentElement!==stage) stage.append(this.axisHost)
    this.axis.mount(this.axisHost)
    if(this.visible) {this.close();return}
    this.lastFocus=returnTo ?? (document.activeElement instanceof HTMLElement?document.activeElement:null)
    this.visible=true;this.panel.hidden=false;this.panel.id='chartWeatherDrawer'
    this.broadcastOverlays()
    this.axis.show()
    window.dispatchEvent(new CustomEvent('paloma-weather-change',{detail:true}))
    this.input.value=this.manifestUrl??''
    this.closeButton.focus({preventScroll:true})
    void this.load()
  }
  close(restore=true) {
    if(!this.visible) return
    this.visible=false;this.panel.hidden=true;this.sourceForm.hidden=true;this.change.setAttribute('aria-expanded','false')
    this.closeSheet()
    this.stop();this.frameAbort?.abort();this.manifestAbort?.abort();this.strikesAbort?.abort();this.pending=false;clearTimeout(this.panTimer)
    this.axis.hide();this.axisHost.remove()
    this.clear();this.clearIsobars();if(restore)this.lastFocus?.focus({preventScroll:true});this.lastFocus=null
    window.dispatchEvent(new CustomEvent('paloma-weather-change',{detail:false}))
  }
  setMap(map:MapLibre|null) {
    if(map===this.map) return
    if(this.map){
      this.map.off('moveend',this.onMove)
      this.map.off('pitchend',this.onMove)
      this.map.off('movestart',this.onMoveStart)
      this.map.off('webglcontextlost',this.onContextLost)
      this.map.off('webglcontextrestored',this.onContextRestored)
      clearTimeout(this.panTimer)
      this.frameAbort?.abort()
      this.pending=false
      this.clear()
      this.clearIsobars()
    }
    this.map=map
    this.flowBlocked=false
    this.flowTier=0
    map?.on('moveend',this.onMove)
    map?.on('pitchend',this.onMove)
    map?.on('movestart',this.onMoveStart)
    map?.on('webglcontextlost',this.onContextLost)
    map?.on('webglcontextrestored',this.onContextRestored)
    if(this.visible) void this.paint()
  }
  detach(map:MapLibre){if(map===this.map)this.setMap(null)}
  configure(url:string|null) {
    try {
      this.manifestUrl=url?weatherUrl(url,location.href):null
      this.custom=Boolean(this.manifestUrl)
      try{if(this.manifestUrl) localStorage.setItem('paloma-weather-feed',this.manifestUrl);else localStorage.removeItem('paloma-weather-feed')}catch{}
      this.input.value=this.manifestUrl??''
      this.feedMessage.textContent=''
      this.manifest=null
      if(this.visible) void this.load()
    } catch { this.feedMessage.textContent='Enter an HTTPS or same-origin manifest URL.' }
  }
  private async load() {
    this.stop();this.clear();this.frameAbort?.abort();this.manifestAbort?.abort();this.pending=false
    const controller=new AbortController()
    this.manifestAbort=controller
    this.manifest=null;this.frames.clear();this.position=0;this.displayValid=null
    this.frameFault=this.custom?'Loading weather feed…':''
    this.redrawControls()
    if(!this.manifestUrl) this.manifest=preview()
    else try {
      const url=this.manifestUrl
      const value=await this.fetchJSON(url,controller.signal,128*1024)
      if(controller.signal.aborted) return
      this.manifest=parseManifest(value,url)
    } catch (error) {
      if(controller.signal.aborted) return
      this.frameFault=typeof navigator!=='undefined'&&!navigator.onLine?'Offline. Weather feed unavailable.':'Weather feed unavailable or invalid.'
      this.feedMessage.textContent=error instanceof Error?error.message:'Could not load weather feed.'
      this.redrawControls();return
    }
    this.active=resolveField(this.mode(),this.manifest,this.storedField(this.mode()))
    this.frameFault=''
    const layer=this.manifest.layers[this.active]
    if(layer) this.syncAxis(layer)
    else {this.position=0;this.axis.setFrames([])}
    this.redrawControls()
    await this.paint()
    if(this.overlayState.isobars) void this.refreshIsobars()
    this.refreshStrikes()
  }
  private async fetchJSON(url:string,signal:AbortSignal,limit:number):Promise<unknown> {
    const deadline=new AbortController()
    const cancel=()=>deadline.abort()
    if(signal.aborted) cancel()
    signal.addEventListener('abort',cancel,{once:true})
    const timer=setTimeout(cancel,12_000)
    try {
    const result=await fetch(url,{signal:deadline.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
    if(!result.ok) throw new Error('Weather server returned HTTP '+result.status)
    const length=Number(result.headers.get('content-length'))
    if(length>limit || !result.body) throw new Error('Invalid or oversized weather payload')
    const reader=result.body.getReader(), chunks:Uint8Array[]=[]
    let size=0
    while(true){
      const {value,done}=await reader.read()
      if(done) break
      size+=value.length
      if(size>limit){await reader.cancel();throw new Error('Weather payload too large')}
      chunks.push(value)
    }
    const bytes=new Uint8Array(size)
    let offset=0
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
    } finally { clearTimeout(timer);signal.removeEventListener('abort',cancel) }
  }
  private async getFrame(layer:Layer,i:number,signal:AbortSignal) {
    const key=layer.id+':'+i
    const cached=this.frames.get(key)
    if(cached){this.frames.delete(key);this.frames.set(key,cached);return cached}
    const f=layer.frames[i]
    const result=this.custom?parseFrame(await this.fetchJSON(f.url,signal,12*1024*1024),layer,f.valid):previewFrame(layer,i)
    if(signal.aborted) throw new DOMException('Weather request cancelled','AbortError')
    this.frames.set(key,result)
    if(this.frames.size>4) this.frames.delete(this.frames.keys().next().value!)
    return result
  }
  private positionFor(time:number,layer:Layer) {
    const first=layer.frames[0].valid,last=lastValid(layer)
    return last>first?Math.min(1,Math.max(0,(time-first)/(last-first))):0
  }
  // Real forecasts use the wall clock. A stale synthetic preview is anchored
  // on the frame it opens with, so the fixed −24…+48 window still shows its
  // own run instead of clamping the cursor to a wall clock years later.
  private syncAxis(layer:Layer) {
    const initial=layer.kind==='observed'?lastValid(layer):layer.frames[0].valid
    const anchor=Date.now()>lastValid(layer)+6*HOUR ? initial : Date.now()
    this.axis.setAnchor(anchor)
    this.playWindow=layer.frames.map(f=>f.valid)
    this.axis.setFrames(this.playWindow,{allowPast:false})
    this.axis.setTime(initial,{emit:false,snap:false})
    this.position=this.positionFor(this.axis.time,layer)
  }
  private async paint() {
    if(!this.visible) return
    this.frameAbort?.abort();this.pending=false
    const layer=this.manifest?.layers[this.active]
    const map=this.map
    const stamp=layer?timeline(layer,this.position):null
    if(stamp) this.axis.setTime(stamp.valid,{emit:false,snap:false})
    this.updateClock(stamp?.valid??null)
    if(!layer||!stamp||!map){this.refreshCoverage();return}
    this.frameFault=''
    if(!this.inView(layer,map)) {this.clear();this.refreshCoverage();return}
    const ctrl=new AbortController()
    this.frameAbort=ctrl;this.pending=true
    this.refreshCoverage()
    try{
      const pair=await Promise.all([this.getFrame(layer,stamp.a,ctrl.signal),stamp.a===stamp.b?null:this.getFrame(layer,stamp.b,ctrl.signal)])
      if(ctrl.signal.aborted||map!==this.map) return
      if('points' in pair[0]) this.drawStrikes(map,pair[0].points,stamp.valid)
      else {
        const a=pair[0], b=pair[1]&&'values' in pair[1]?pair[1]:a
        // While scrubbing, snap to the nearest frame: interpolating every step
        // would rebake a texture per pointer event for a picture nobody reads.
        const mix=this.scrub?(stamp.mix<.5?0:1):stamp.mix
        await this.drawField(map,layer,a,b,mix,stamp.a+'-'+stamp.b+'-'+mix.toFixed(3))
      }
      await this.drawArrows(map,ctrl.signal)
      this.displayValid=stamp.valid
    }catch {
      if(ctrl.signal.aborted) return
      this.clear()
      this.frameFault=navigator.onLine?'Weather frame unavailable.':'Offline. Weather frame unavailable.'
      this.stop()
    } finally { if(this.frameAbort===ctrl)this.pending=false }
    this.refreshCoverage()
    if(this.overlayState.isobars) void this.refreshIsobars()
    this.refreshStrikes()
  }
  /**
   * Wind arrows are an overlay, not the field: they read the wind layer at the
   * current time whatever field is drawn underneath. Missing wind leaves the
   * field alone instead of taking the picture down with it.
   */
  private async drawArrows(map:MapLibre,signal:AbortSignal) {
    this.flowData=null
    const layer=this.manifest?.layers.wind
    if(this.overlayState.arrows&&layer&&this.inView(layer,map)) try {
      const stamp=timeline(layer,this.position)
      const [a,b]=await Promise.all([this.getFrame(layer,stamp.a,signal),stamp.a===stamp.b?null:this.getFrame(layer,stamp.b,signal)])
      if(signal.aborted||map!==this.map) return
      if(!('points' in a)) {
        const mix=this.scrub?(stamp.mix<.5?0:1):stamp.mix
        this.flowData={layer,a,b:b&&'values' in b?b:a,mix}
      }
    } catch { this.flowData=null }
    // No particle flow while a finger is on the timeline: it would compete with
    // the per-step bake for the frame budget. The settle repaint restarts it.
    if(this.scrub) this.endFlow(); else this.refreshFlow()
  }
  /** The chart tiles the field is clipped against. */
  setChart(tiles:ChartTiles) {
    this.chart=tiles
    this.chartCache.clear()
    this.fieldTexture=null;this.fieldKey=''
  }
  /** Padded axis-aligned bounds of the current view, in WGS84. */
  private view(map:MapLibre,scale=1):{bounds:Bounds;width:number;height:number;key:string} {
    const area=map.getBounds(),canvas=map.getCanvas()
    const w=area.getWest(),e=area.getEast()
    const s=Math.max(-85,area.getSouth()),n=Math.min(85,area.getNorth())
    const padX=(e-w)*.02,padY=(n-s)*.02
    const bounds:[number,number,number,number]=[w-padX,s-padY,e+padX,n+padY]
    const width=Math.min(1600,Math.max(64,Math.round((canvas.width||canvas.clientWidth)/scale)))
    const height=Math.min(1600,Math.max(64,Math.round((canvas.height||canvas.clientHeight)/scale)))
    return {bounds,width,height,key:width+'x'+height+'/'+bounds.map(v=>v.toFixed(5)).join(',')}
  }
  /** The chart raster under the view, sampled once per (view, chart) pair. */
  private async chartUnder(view:{bounds:Bounds;width:number;height:number;key:string},signal:AbortSignal) {
    const cached=this.chartCache.get(view.key)
    if(cached) { this.maskSamples=cached.land; return cached.texture }
    const tiles=this.chart
    if(!tiles) return null
    const sampled=await sampleChart(tiles,view.bounds,view.width,view.height,signal)
    if(!sampled) return null
    const mask=landMask(sampled)
    let land=0
    for(let i=0;i<mask.length;i++) if(mask[i]) land++
    if(this.chartCache.size>3) this.chartCache.delete(this.chartCache.keys().next().value!)
    this.chartCache.set(view.key,{texture:sampled,mask,land})
    this.maskSamples=land
    return sampled
  }
  private scalarAt(l:Layer,a:Grid,b:Grid,mix:number,lon:number,lat:number) {
    const v=this.vectorAt(l,a,b,mix,lon,lat)
    if(!v) return null
    return l.id==='wind'||l.id==='current'?Math.hypot(...v)*toKn:l.id==='gust'?v[0]*toKn:v[0]
  }
  /**
   * The field is baked, not blended by the GPU: `chart x tint` per pixel with
   * alpha 0 on land. Drawing that texture over the chart at opacity a is
   * exactly a multiply at a, so the chart's own ink (contours, soundings) stays
   * dark through the wash and land is never tinted.
   */
  private async drawField(map:MapLibre,l:Layer,a:Grid,b:Grid,mix:number,frameKey:string) {
    const view=this.view(map,this.scrub?3:1)
    this.lastView=this.view(map).key
    const ctrl=new AbortController()
    const sampledAt=performance.now()
    let chart
    try { chart=await this.chartUnder(view,ctrl.signal) }
    catch { chart=null }
    const mask=this.chartCache.get(view.key)?.mask??null
    this.chartMs=Math.round(performance.now()-sampledAt)
    if(!chart||!mask) {
      this.frameFault='Waiting for the chart underneath the field.'
      this.refreshCoverage()
      // Tile servers hiccup: one bounded retry, never a loop.
      if(!this.retryTimer) this.retryTimer=window.setTimeout(()=>{this.retryTimer=0;if(this.visible) void this.paint()},2500)
      return
    }
    if(this.retryTimer) {clearTimeout(this.retryTimer);this.retryTimer=0}
    if(map!==this.map) return
    const key=l.id+'/'+frameKey+'/'+view.key
    let texture=this.fieldTexture&&this.fieldKey===key?this.fieldTexture:null
    const bakeAt=performance.now()
    if(!texture) {
      const {stops,colors}=scales[l.id]
      texture=paintField({
        width:view.width,height:view.height,bounds:view.bounds,
        valueAt:(lon,lat)=>this.scalarAt(l,a,b,mix,lon,lat),
        stops,palette:colors.map(hex),mask,chart,
        floor:l.id==='radar'?stops[0]:undefined
      })
    }
    this.decode=Math.round(performance.now()-bakeAt)
    const previous=this.fieldTexture
    this.fieldTexture=texture;this.fieldKey=key
    this.fieldCanvas.attach(map).setOpacity(this.opacity/100)
    if(previous&&previous!==texture&&!reduced()&&previous.width===texture.width) this.crossFade(previous,texture,view.bounds)
    else this.fieldCanvas.draw(texture,view.bounds,null,1)
    this.panel.dataset.clip='water'
    this.field={layer:l,a,b,mix}
  }
  /** Swap two baked textures over 200 ms so a time change never flashes. */
  private crossFade(from:Texture,to:Texture,bounds:Bounds) {
    if(this.fadeRaf) cancelAnimationFrame(this.fadeRaf)
    const started=performance.now()
    const step=(now:number)=>{
      const t=Math.min(1,(now-started)/200)
      if(this.map) this.fieldCanvas.draw(to,bounds,from,t)
      this.fadeRaf=t<1?requestAnimationFrame(step):0
    }
    this.fadeRaf=requestAnimationFrame(step)
  }
  private vectorAt(l:Layer,a:Grid,b:Grid,mix:number,lon:number,lat:number) {
    const u=sample(l,a,lon,lat)
    if(!u||!mix) return u
    const v=sample(l,b,lon,lat)
    return v?[u[0]+(v[0]-u[0])*mix,u[1]+(v[1]-u[1])*mix] as const:null
  }
  private onContextLost=()=>{
    this.endFlow(false)
    this.flowBlocked=true
  }
  private onContextRestored=()=>{
    this.flowBlocked=false
    this.flowTier=0
    if(this.visible) void this.paint()
  }
  private onMoveStart=()=>{
    clearTimeout(this.panTimer)
    this.endFlow()
    if(this.map?.getLayer(glyphId)) clearLayer(this.map,glyphId)
  }
  private flatFlow(map:MapLibre) {
    return Math.abs(map.getPitch())<.01 && Math.abs(map.getBearing())<.01 && !map.getTerrain()
  }
  private canFlow(){
    return Boolean(this.map&&this.flatFlow(this.map)) && this.visible && !document.hidden && !this.flowBlocked && !reduced() && navigator.onLine &&
      Boolean(this.manifest && this.flowData && !/^(Stale|Feed time)/.test(status(this.manifest,this.flowData.layer)))
  }
  private endFlow(remove=true) {
    if(this.flowRaf)cancelAnimationFrame(this.flowRaf)
    this.flowRaf=0;this.flowCtx=null;this.flowKey='';this.flowBounds=null;this.particles=[]
    this.flowLast=0;this.flowSlow=0
    if(remove && this.map?.getStyle() && this.map.getSource(flowId))clearLayer(this.map,flowId)
    if(this.panel.dataset.flow)delete this.panel.dataset.flow
  }
  private refreshFlow() {
    const map=this.map
    if(!map||!this.visible||!this.flowData)return
    if(!this.flatFlow(map)){
      this.endFlow()
      clearLayer(map,glyphId)
      this.panel.dataset.flow='terrain-paused'
      this.refreshCoverage()
      return
    }
    try {
      if(this.canFlow()&&!map.isMoving()&&this.startFlow(map))return
    }catch { this.flowBlocked=true }
    this.endFlow()
    // Build fallback glyphs once per settled view and updated dataset only.
    this.drawVectors()
    this.panel.dataset.flow='static'
  }
  private startFlow(map:MapLibre) {
    const pane=map.getCanvas()
    const budget=flowBudget(pane.clientWidth,pane.clientHeight,this.flowTier?1:Math.min(window.devicePixelRatio||1,pane.width/Math.max(1,pane.clientWidth)))
    if(!budget || budget.width<16||budget.height<16)return false
    const area=map.getBounds()
    const [w,s,e,n]=[area.getWest(),area.getSouth(),area.getEast(),area.getNorth()]
    // MapLibre ImageSource is a single quad. Near a wrapped seam or global
    // view use the vector fallback instead of stretching a rendered trail.
    if(w< -180||e>180||e-w>120||s<=-85||n>=85||w>=e||s>=n)return false
    const key=[w,s,e,n,budget.width,budget.height].join('/')
    if(this.flowRaf&&this.flowKey===key)return true
    this.endFlow()
    clearLayer(map,glyphId)
    const c=element('canvas')
    c.width=budget.width;c.height=budget.height
    const ctx=c.getContext('2d')
    if(!ctx)return false
    map.addSource(flowId,{type:'canvas',canvas:c,animate:false,coordinates:[xyz(w,n),xyz(e,n),xyz(e,s),xyz(w,s)]})
    map.addLayer({id:flowId,type:'raster',source:flowId,paint:{'raster-opacity':1,'raster-fade-duration':0}})
    this.flowCtx=ctx;this.flowKey=key;this.flowBounds=[w,s,e,n]
    this.particles=Array.from({length:this.flowTier?Math.ceil(budget.count*.66):budget.count},(_,i)=>({x:0,y:0,age:0,life:0,phase:(i*.618)%1}))
    this.panel.dataset.flow='animated'
    this.flowRaf=requestAnimationFrame(this.flowTick)
    return true
  }
  private flowTick=(now:number)=>{
    if(!this.canFlow()||!this.flowCtx||!this.flowBounds||!this.flowData||!this.map) {
      this.endFlow()
      if(!document.hidden&&this.flowData){
        this.updateClock(this.displayValid)
        this.refreshFlow()
      }
      return
    }
    const elapsed=this.flowLast?now-this.flowLast:34
    this.flowRaf=requestAnimationFrame(this.flowTick)
    if(elapsed<(this.flowTier?47:30))return // about 30 fps, or 20 fps on slower devices
    const first=!this.flowLast
    this.flowLast=now
    this.flowSlow=elapsed>(this.flowTier?150:97)?this.flowSlow+1:Math.max(0,this.flowSlow-1)
    if(this.flowSlow>=6) {
      if(this.flowTier)this.flowBlocked=true
      else this.flowTier=1
      this.endFlow()
      this.refreshFlow()
      return
    }
    const flow=this.flowData
    if(!flow) return
    const ctx=this.flowCtx,{layer,a,b,mix}=flow
    const [w,s,e,n]=this.flowBounds,width=ctx.canvas.width,height=ctx.canvas.height
    const yNorth=yMerc(n),ySouth=yMerc(s)
    const scale=width/Math.max(1,this.map.getCanvas().clientWidth)
    const isWind=layer.id==='wind',minSpeed=isWind?.5:.08
    const value=(x:number,y:number)=>{
      if(x<0||y<0||x>=width||y>=height)return null
      const v=this.vectorAt(layer,a,b,mix,w+(e-w)*x/width,yLat(yNorth+(ySouth-yNorth)*y/height))
      return v&&Math.hypot(...v)>=minSpeed?v:null
    }
    ctx.clearRect(0,0,width,height)
    for(const p of this.particles) {
      if(p.age>=p.life){
        p.x=Math.random()*width;p.y=Math.random()*height
        p.life=1450+1250*p.phase
        p.age=first?p.life*(.18+.57*p.phase):0
      }
      const v=value(p.x,p.y)
      if(!v){p.age=p.life;continue}
      const next=advanceThroughField(p.x,p.y,value,elapsed,width,height,(isWind?.52:4.2)*scale)
      if(next){[p.x,p.y]=next}
      else p.age=Math.max(p.age,p.life-155)
      const alpha=Math.min(1,p.age/250,(p.life-p.age)/440)
      const speed=Math.hypot(...v)
      const length=scale*(15+13*p.phase+Math.min(9,speed/(isWind?2:.24)))
      const trail=traceTail(p.x,p.y,value,length,8)
      paintStreamline(ctx,trail,Math.max(.38,.65*scale),alpha)
      p.age+=elapsed
    }
    const source=this.map.getSource<CanvasSource>(flowId)
    source?.play();source?.pause();this.map.triggerRepaint()
  }
  private drawVectors() {
    const map=this.map, field=this.flowData
    if(!map||!field) return
    const {layer,a,b,mix}=field
    const c=map.getCanvas(), width=c.clientWidth, height=c.clientHeight
    const paths:GeoJSON.Feature<GeoJSON.LineString>[]=[]
    const spacing=width<600?64:76
    for(let x=spacing*.5;x<width;x+=spacing) for(let y=spacing*.55;y<height;y+=spacing){
      const point=map.unproject([x,y]), v=this.vectorAt(layer,a,b,mix,point.lng,point.lat)
      if(!v || Math.hypot(...v)<(layer.id==='wind'?.5:.08))continue
      const heading=Math.atan2(-v[1],v[0]), length=Math.min(13,7+Math.hypot(...v)*(layer.id==='wind'?.35:2.5))
      const head=[x+Math.cos(heading)*length,y+Math.sin(heading)*length]
      const back=(side:number)=>[head[0]-4*Math.cos(heading+side*.6),head[1]-4*Math.sin(heading+side*.6)]
      const pts=[[x-Math.cos(heading)*3,y-Math.sin(heading)*3],head,back(1),head,back(-1)]
      const coordinates=pts.map(p=>{const loc=map.unproject([p[0],p[1]]);return [normalize(loc.lng),loc.lat]})
      paths.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates}})
    }
    this.drawGeo(map,glyphId,paths)
  }
  private drawGeo(map:MapLibre,id:string,features:GeoJSON.Feature[]) {
    const data:GeoJSON.FeatureCollection={type:'FeatureCollection',features}
    const existing=map.getSource<GeoJSONSource>(id)
    if(existing){existing.setData(data);return}
    map.addSource(id,{type:'geojson',data})
    if(id===glyphId)map.addLayer({id,type:'line',source:id,layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#f1f8ef','line-width':1.15,'line-opacity':.72}})
    else map.addLayer({id,type:'circle',source:id,paint:{'circle-color':['interpolate',['linear'],['get','age'],0,'#fff0a0',5,'#ffad5b',10,'#e47c8b',15,'#a77cb6'],'circle-radius':['interpolate',['linear'],['zoom'],3,2,8,4],'circle-stroke-width':.7,'circle-stroke-color':'#172126'}})
  }
  private drawStrikes(map:MapLibre,points:[number,number,number][],valid:number){
    if(map.getLayer(fillId)||map.getLayer(glyphId)) this.clear()
    this.drawGeo(map,strikeId,points.map(([lon,lat,time])=>({type:'Feature',geometry:{type:'Point',coordinates:[normalize(lon),lat]},properties:{age:(valid-time)/60000}})))
  }
  private clear() {
    this.endFlow()
    const map=this.map
    if(map?.isStyleLoaded()||map?.getStyle()) for(const id of [glyphId,strikeId]) clearLayer(map,id)
    if(this.fadeRaf){cancelAnimationFrame(this.fadeRaf);this.fadeRaf=0}
    this.fieldCanvas.detach()
    this.displayValid=null;this.field=null;this.flowData=null
    this.fieldTexture=null;this.fieldKey=''
    this.chartCache.clear();this.lastView=''
    this.maskSamples=0
    delete this.panel.dataset.clip
  }
  private start(){ this.axis.play() }
  private stop(){ this.axis.pause() }
  private setIsobars(on:boolean) {
    this.overlayState.isobars=on
    if(on) void this.refreshIsobars()
    else this.clearIsobars()
  }
  // Isobars read the pressure layer directly, so their frame fetch, cache and
  // draw are independent of whichever field is active. Toggling them never
  // reaches drawField()/putImageData.
  private async refreshIsobars() {
    const map=this.map,manifest=this.manifest
    if(!this.overlayState.isobars||!this.visible||!map||!manifest){this.clearIsobars();return}
    // While a finger is on the timeline the field is redrawn at half resolution;
    // the overlay is re-added once the scrub settles.
    if(this.scrub){
      // Take the overlay out of the composite entirely while a finger is on the
      // timeline; it is redrawn from cache when the scrub settles.
      if(map.getLayer(isobarId)){clearLayer(map,isobarId);this.isobarCanvas=null}
      return
    }
    const layer=manifest.layers.pressure
    if(!layer){this.clearIsobars();this.panel.dataset.isobars='unavailable';return}
    const stamp=timeline(layer,this.position)
    if(!this.inView(layer,map)){this.clearIsobars();return}
    const view=map.getBounds()
    const key=[layer.id,layer.run,layer.bounds.join(','),layer.width,layer.height,stamp.a,view.getWest(),view.getSouth(),view.getEast(),view.getNorth()].join('|')
    if(key===this.isobarKey&&map.getLayer(isobarId)){
      this.panel.dataset.isobars='on'
      return
    }
    this.isobarAbort?.abort()
    const ctrl=new AbortController()
    this.isobarAbort=ctrl
    try {
      const grid=await this.isobarFrame(layer,stamp.a,ctrl.signal)
      if(ctrl.signal.aborted||map!==this.map||!this.overlayState.isobars) return
      this.isobarKey=key
      this.drawIsobars(map,layer,grid)
    } catch { /* aborted or unavailable: keep the previous overlay */ }
  }
  private async isobarFrame(layer:Layer,index:number,signal:AbortSignal):Promise<Grid> {
    const key=layer.id+':'+index+':'+(layer.frames[index]?.url??'')
    const cached=this.isobarFrames.get(key)
    if(cached) return cached
    const f=layer.frames[index]
    const frame=this.custom?parseFrame(await this.fetchJSON(f.url,signal,12*1024*1024),layer,f.valid):previewFrame(layer,index)
    if(signal.aborted) throw new DOMException('Weather request cancelled','AbortError')
    if('points' in frame) throw new Error('Not a pressure grid')
    this.isobarFrames.set(key,frame)
    if(this.isobarFrames.size>4) this.isobarFrames.delete(this.isobarFrames.keys().next().value!)
    return frame
  }
  private drawIsobars(map:MapLibre,layer:Layer,grid:Grid) {
    const levels=isobars(layer,grid,4)
    const centres=isobarCentres(layer,grid)
    if(!levels.length){this.clearIsobars();return}
    const view=map.getBounds()
    const w=view.getWest(),s=view.getSouth(),e=view.getEast(),n=view.getNorth()
    if(!(e>w&&n>s)) return
    const pane=map.getCanvas()
    const width=Math.min(1280,Math.max(320,Math.round(pane.clientWidth||1024)))
    const height=Math.min(1024,Math.max(240,Math.round(pane.clientHeight||768)))
    const canvas=this.isobarCanvas??element('canvas')
    this.isobarCanvas=canvas
    canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d')
    if(!ctx) return
    ctx.clearRect(0,0,width,height)
    // The canvas source is stretched over [w,n]..[e,s], which is the same
    // Mercator rectangle the field canvas uses, so screen positions are read
    // straight off the view bounds rather than map.project().
    const yN=yMerc(n),yS=yMerc(s)
    const project=(lon:number,lat:number):[number,number]=>[(lon-w)/(e-w)*width,(yN-yMerc(lat))/(yN-yS)*height]
    ctx.strokeStyle='rgba(13,26,34,.78)'
    ctx.lineWidth=1.1
    ctx.lineCap='round'
    ctx.lineJoin='round'
    for(const level of levels){
      ctx.beginPath()
      for(const [[aLon,aLat],[bLon,bLat]] of level.lines){
        const segment=clipSegment(project(aLon,aLat),project(bLon,bLat),width,height)
        if(!segment) continue
        ctx.moveTo(segment[0][0],segment[0][1])
        ctx.lineTo(segment[1][0],segment[1][1])
      }
      ctx.stroke()
    }
    const monospace='600 11px "Chivo Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.font=monospace
    ctx.textBaseline='middle'
    ctx.textAlign='center'
    const labels=placeIsobarLabels(levels,centres,project,text=>ctx.measureText(text).width,width,height)
    for(const label of labels){
      if(label.kind==='centre'){
        const cx=label.x+label.width/2,cy=label.y+label.height/2
        ctx.fillStyle='rgba(255,245,239,.92)'
        ctx.strokeStyle='rgba(141,30,30,.55)'
        ctx.lineWidth=1
        ctx.beginPath();ctx.arc(cx,cy,10,0,Math.PI*2);ctx.fill();ctx.stroke()
        ctx.fillStyle='#8d1e1e'
        ctx.font='700 14px "Chivo Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
        ctx.fillText(label.text,cx,cy+1)
        ctx.font=monospace
      } else {
        ctx.fillStyle='rgba(244,246,238,.88)'
        ctx.beginPath();ctx.roundRect(label.x,label.y,label.width,label.height,3);ctx.fill()
        ctx.fillStyle='#0d1a20'
        ctx.fillText(label.text,label.x+label.width/2,label.y+label.height/2+1)
      }
    }
    const before=map.getLayer(glyphId)?glyphId:map.getLayer(strikeId)?strikeId:undefined
    const coordinates:[[number,number],[number,number],[number,number],[number,number]]=[xyz(w,n),xyz(e,n),xyz(e,s),xyz(w,s)]
    const source=map.getSource<CanvasSource>(isobarId)
    const boundCanvas=(source as unknown as {canvas?:HTMLCanvasElement}|undefined)?.canvas
    if(source&&boundCanvas===canvas){source.setCoordinates(coordinates);source.play();source.pause()}
    else {
      // A canvas source keeps the canvas it was created with, so a redraw on a
      // fresh canvas must replace the layer/source rather than update coords.
      if(map.getLayer(isobarId)||source) clearLayer(map,isobarId)
      map.addSource(isobarId,{type:'canvas',canvas,animate:false,coordinates})
      map.addLayer({id:isobarId,type:'raster',source:isobarId,paint:{'raster-opacity':1,'raster-fade-duration':0}},before)
    }
    map.setLayoutProperty(isobarId,'visibility','visible')
    this.isobarLevels=levels
    this.isobarCentresData=centres
    map.triggerRepaint()
    this.panel.dataset.isobars='on'
    this.panel.dataset.isobarlevels=String(levels.length)
    this.panel.dataset.isobarlabels=String(labels.filter(label=>label.kind==='value').length)
    this.panel.dataset.isobarcentres=String(labels.filter(label=>label.kind==='centre').length)
    this.panel.dataset.isobarvalues=labels.filter(label=>label.kind==='value').map(label=>label.text).join(',')
  }
  private clearIsobars() {
    this.isobarAbort?.abort();this.isobarAbort=null
    this.isobarKey='';this.isobarLevels=[];this.isobarCentresData=[];this.isobarCanvas=null
    const map=this.map
    if(map?.getStyle()) clearLayer(map,isobarId)
    delete this.panel.dataset.isobars
    delete this.panel.dataset.isobarlevels
    delete this.panel.dataset.isobarlabels
    delete this.panel.dataset.isobarcentres
    delete this.panel.dataset.isobarvalues
  }
  private inView(layer:Layer,map:MapLibre) {
    const b=map.getBounds()
    return coverage(layer,[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()] as Bounds)
  }
  private onMove=()=>{
    clearTimeout(this.panTimer)
    this.panTimer=window.setTimeout(()=>{
      const layer=this.manifest?.layers[this.active], map=this.map
      if(!layer||!map||!this.visible)return
      if(!this.inView(layer,map)) {
        this.stop();this.frameAbort?.abort();this.pending=false;this.clear()
      } else if(this.displayValid===null&&!this.pending) void this.paint()
      // The baked texture only covers the view it was sampled for.
      else if(this.field&&this.view(map).key!==this.lastView&&!this.pending) void this.paint()
      else if(this.flowData) this.refreshFlow()
      if(this.overlayState.isobars) void this.refreshIsobars()
      this.refreshStrikes()
      this.refreshCoverage()
    },140)
  }
  /** Debug/proof surface: what the renderer is actually showing. */
  timeAxis() { return this.axis }
  fieldState() {
    return {
      layer:this.active,
      mode:this.mode(),
      overlays:{...this.overlayState},
      sheetOpen:this.sheetOpen,
      opacity:this.opacity,
      decode:this.decode,
      chartMs:this.chartMs,
      clip:this.panel.dataset.clip??null,
      mix:this.panel.dataset.clip?1:0,
      mask:this.maskSamples,
      debug:this.fieldCanvas.debug,
      view:this.lastView,
      bounds:this.map?(()=>{const b=this.map!.getBounds();return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]})():null,
      width:this.fieldTexture?.width??0,
      height:this.fieldTexture?.height??0
    }
  }
  /** The baked texture, for pixel proof in the browser test. */
  texture() {
    const texture=this.fieldTexture
    if(!texture) return null
    const canvas=element('canvas')
    canvas.width=texture.width;canvas.height=texture.height
    const ctx=canvas.getContext('2d')
    if(!ctx) return null
    ctx.putImageData(new ImageData(new Uint8ClampedArray(texture.data),texture.width,texture.height),0,0)
    return canvas.toDataURL('image/png')
  }
  private refreshCoverage=()=>{
    const layer=this.manifest?.layers[this.active]
    let note=this.frameFault
    if(!note&&layer) {
      if(!this.map)note='Waiting for the MapLibre chart.'
      else if(!this.inView(layer,this.map))note='No coverage in this view.'
      else if(this.field&&!this.flatFlow(this.map))note='Flow animation is paused in 3D. Return to 2D to resume.'
      else if(this.pending)note=this.displayValid===null?'Loading frame…':'Loading frame. Map still shows '+utcText(this.displayValid)+'.'
      else if(!navigator.onLine&&this.custom)note='Offline. Showing only loaded data.'
      else if(this.manifest?.preview)note='Simulated colors and flow. Not for navigation.'
      else if(layer.id==='lightning')note='No dots means no detections in this frame, not no lightning.'
      else note='Blank areas may be outside coverage or have no data.'
    }
    if(this.viewport.textContent!==note)this.viewport.textContent=note
    const display=this.displayValid
    if(display===null) delete this.panel.dataset.frame
    else this.panel.dataset.frame=new Date(display).toISOString()
  }
  private updateClock(valid:number|null) {
    const l=this.manifest?.layers[this.active], m=this.manifest
    if(!m||!l||valid===null){this.sourceNote.textContent='';return}
    const reference=l.run??lastValid(l)
    this.freshness.textContent=status(m,l)
    this.freshness.dataset.kind=m.preview?'preview':this.freshness.textContent.startsWith('Stale')||this.freshness.textContent.includes('ahead')?'stale':l.kind
    const age=Math.max(0,Math.floor((Date.now()-reference)/60000))
    const duration=age<60?age+' min':age<1440?Math.floor(age/60)+' h':Math.floor(age/1440)+' d'
    this.sourceNote.textContent=m.source+' · '+(l.run===null?'Observed ':'Valid ')+utcText(valid)+(m.preview?'':' · '+(l.run===null?'Latest: ':'Run: ')+utcText(reference)+' ('+duration+' old)')
  }
  private redrawControls() {
    const l=this.manifest?.layers[this.active]
    const tile=layerTiles.find(t=>t.id===this.active)
    this.layersButton.textContent='Field · '+(tile?.label??'—')
    this.layersButton.dataset.layer=this.active
    this.layersButton.title='Choose the weather field'
    window.dispatchEvent(new CustomEvent('paloma-weather-field',{detail:{layer:this.active,label:this.layersButton.textContent}}))
    this.renderSheet()
    this.legend.replaceChildren()
    if(l){
      const {stops,colors,unit}=scales[this.active]
      const rail=element('div')
      rail.className='weather-swatches'
      for(let i=0;i<stops.length;i++){
        const cell=element('span',String(stops[i]))
        cell.style.setProperty('--weather-swatch',colors[i])
        rail.append(cell)
      }
      const meaning:Partial<Record<LayerId,string>>={wind:'kn · direction of flow',gust:'kn · peak gust',wave:'m · significant height',current:'kn · direction of flow',lightning:'min since detection'}
      this.legend.append(rail,element('span',meaning[this.active]??unit))
    }
    this.freshness.textContent=l&&this.manifest?status(this.manifest,l):'No feed'
    this.updateClock(l?timeline(l,this.position).valid:null)
    this.refreshCoverage()
  }
  private buildSheet() {
    this.sheet.className='weather-sheet'
    this.sheet.id='weatherLayerSheet'
    this.sheet.hidden=true
    this.sheet.setAttribute('role','dialog')
    this.sheet.setAttribute('aria-modal','true')
    this.sheet.setAttribute('aria-label','Weather layers')
    const head=element('div')
    head.className='weather-sheet-head'
    const title=element('div')
    title.innerHTML='<h2>Weather layers</h2><p>One field at a time, with overlays on top — not fourteen things competing.</p>'
    this.sheetClose.className='weather-sheet-close'
    this.sheetClose.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M6 6 18 18M18 6 6 18"/></svg>'
    this.sheetClose.setAttribute('aria-label','Close the layer sheet')
    head.append(title,this.sheetClose)
    this.sheetBody.className='weather-sheet-body'
    this.sheetOverlays.className='weather-sheet-overlays'
    this.sheetScroll.className='weather-sheet-scroll'
    this.sheetScroll.append(this.sheetBody,this.sheetOverlays)
    const foot=element('div')
    foot.className='weather-sheet-foot'
    const note=element('p')
    note.innerHTML='<b>One field, many overlays.</b> The field is the colour fill — it can only be one thing at a time or you cannot read it. Everything else is a toggle drawn on top. Field choice is remembered per mode: Sail shows wind, Anchor shows swell.'
    this.sheetDone.className='weather-sheet-done'
    foot.append(note,this.sheetDone)
    this.sheet.append(head,this.sheetScroll,foot)
    this.sheetScrim.className='weather-sheet-scrim'
    this.sheetScrim.hidden=true
  }
  /** Rebuild the sheet from the manifest and the current field/overlay state. */
  private renderSheet() {
    this.sheetBody.replaceChildren()
    for(const group of layerGroups){
      const column=element('div')
      column.className='weather-sheet-group'
      column.append(element('h3',group))
      for(const tile of layerTiles.filter(entry=>entry.group===group)){
        const state=availability(this.manifest,tile.id)
        const on=this.active===tile.id
        const row=button('')
        row.className='weather-tile'+(on?' on':'')+(state.available?'':' off')
        row.dataset.layer=tile.id
        row.dataset.available=String(state.available)
        row.dataset.reason=state.reason
        row.disabled=!state.available
        row.setAttribute('aria-pressed',String(on))
        row.title=state.available?tile.label+' · '+state.reason:state.reason
        const copy=element('span')
        copy.className='weather-tile-copy'
        const name=element('span',tile.label)
        name.className='weather-tile-name'
        const sub=element('span',state.available?tile.sub:state.reason)
        sub.className='weather-tile-sub'
        copy.append(name,sub)
        const swatch=element('span')
        swatch.className='weather-tile-swatch'
        swatch.style.background=paletteGradient(tile.id)
        const badge=element('span',state.badge)
        badge.className='weather-tile-badge'+(state.warn?' warn':'')
        row.append(iconMark(tile.id),copy,swatch,badge)
        if(state.available) row.onclick=()=>this.selectLayer(tile.id)
        column.append(row)
      }
      this.sheetBody.append(column)
    }
    this.sheetOverlays.replaceChildren(element('h3','Always available, on top of any field'),this.overlayRow())
  }
  private overlayRow() {
    const row=element('div')
    row.className='weather-sheet-ovrow'
    for(const id of Object.keys(overlayLabels) as OverlayId[]){
      const state=overlayAvailability(this.manifest,id)
      const on=this.overlayState[id]&&state.available
      const sw=button('')
      sw.className='weather-ov'+(on?' on':'')
      sw.dataset.overlay=id
      sw.setAttribute('role','switch')
      sw.setAttribute('aria-checked',String(on))
      sw.setAttribute('aria-label',overlayLabels[id])
      sw.disabled=!state.available
      sw.title=state.available?'On top of any field':state.reason
      const knob=element('span')
      knob.className='weather-switch'
      knob.append(element('i'))
      const label=element('span',overlayLabels[id])
      label.className='weather-ov-label'
      sw.append(knob,label)
      if(!state.available){
        const reason=element('span',state.reason)
        reason.className='weather-ov-reason'
        sw.append(reason)
      }
      if(state.available) sw.onclick=()=>this.setOverlay(id,!this.overlayState[id])
      row.append(sw)
    }
    return row
  }
  private get sheetOpen() { return !this.sheet.hidden }
  /** One tap from outside the drawer: open it (without toggling it shut) and
      land straight on the field sheet. Used by the phone's Field tool. */
  openFieldSheet(returnTo?:HTMLElement) {
    if(!this.visible) this.open(returnTo)
    this.openSheet()
  }
  private openSheet() {
    if(!this.visible) return
    this.renderSheet()
    this.sheet.hidden=false
    this.sheetScrim.hidden=false
    this.layersButton.setAttribute('aria-expanded','true')
    this.sheet.querySelector<HTMLElement>('.weather-tile.on')?.focus({preventScroll:true})
  }
  private closeSheet() {
    if(this.sheet.hidden) return
    this.sheet.hidden=true
    this.sheetScrim.hidden=true
    this.layersButton.setAttribute('aria-expanded','false')
    if(this.visible) this.layersButton.focus({preventScroll:true})
  }
  private selectLayer(id:LayerId) {
    if(id===this.active) return
    this.stop()
    this.clear()
    this.clearIsobars()
    this.clearStrikes()
    this.active=id
    const next=this.manifest?.layers[id]
    if(next) this.syncAxis(next)
    else {this.position=0;this.axis.setFrames([])}
    try { localStorage.setItem(fieldStorageKey(this.mode()),id) } catch {}
    this.redrawControls()
    void this.paint()
    this.sheet.querySelector<HTMLElement>('.weather-tile.on')?.focus({preventScroll:true})
  }
  private mode():FieldMode { return modeFromMap(document.documentElement.dataset.mapMode) }
  private storedField(mode:FieldMode):string|null { try { return localStorage.getItem(fieldStorageKey(mode)) } catch { return null } }
  /** The helm changed mode: show the field that mode remembers. */
  private applyModeField() {
    if(!this.manifest) return
    const next=resolveField(this.mode(),this.manifest,this.storedField(this.mode()))
    if(next!==this.active) this.selectLayer(next)
    else this.redrawControls()
  }
  private persistOverlays() { try { localStorage.setItem('paloma-weather-overlays',JSON.stringify(this.overlayState)) } catch {} }
  private broadcastOverlays() {
    const detail={route:this.overlayState.route,waypoints:this.overlayState.waypoints,ais:this.overlayState.ais}
    window.dispatchEvent(new CustomEvent('paloma-overlay-change',{detail}))
  }
  private setOverlay(id:OverlayId,on:boolean) {
    this.overlayState[id]=on
    this.persistOverlays()
    if(id==='isobars') this.setIsobars(on)
    else if(id==='arrows'){
      if(on) void this.paint()
      else {
        this.flowData=null
        this.endFlow()
        if(this.map?.getStyle()) clearLayer(this.map,glyphId)
        this.refreshCoverage()
      }
    }
    else if(id==='strikes'){ if(on) this.refreshStrikes(); else this.clearStrikes() }
    else this.broadcastOverlays()
    this.renderSheet()
    this.sheet.querySelector<HTMLElement>('[data-overlay="'+id+'"]')?.focus({preventScroll:true})
  }
  /**
   * Strikes are their own layer: on top of any field, or nowhere. They never
   * touch the field texture.
   */
  private refreshStrikes() {
    const map=this.map,layer=this.manifest?.layers.lightning
    if(!this.overlayState.strikes||!this.visible||!map||!layer||this.active==='lightning'){this.clearStrikes();return}
    if(!this.inView(layer,map)){this.clearStrikes();return}
    const stamp=timeline(layer,this.position)
    const frameRef=layer.frames[stamp.a]
    const key=layer.id+':'+stamp.a+':'+(frameRef?.url??'')
    const cached=this.strikeFrames.get(key)
    this.strikesAbort?.abort()
    const ctrl=new AbortController()
    this.strikesAbort=ctrl
    void (async()=>{
      try {
        const frame=cached??(this.custom?parseFrame(await this.fetchJSON(frameRef.url,ctrl.signal,4*1024*1024),layer,frameRef.valid):previewFrame(layer,stamp.a))
        if(ctrl.signal.aborted||map!==this.map||!this.overlayState.strikes) return
        if(!cached){this.strikeFrames.set(key,frame);if(this.strikeFrames.size>4)this.strikeFrames.delete(this.strikeFrames.keys().next().value!)}
        if('points' in frame) this.drawGeo(map,strikeId,frame.points.map(([lon,lat,t])=>({type:'Feature',geometry:{type:'Point',coordinates:[normalize(lon),lat]},properties:{age:(stamp.valid-t)/60000}})))
      } catch { /* aborted or unavailable: keep the previous strikes */ }
    })()
  }
  private clearStrikes() {
    this.strikesAbort?.abort()
    this.strikesAbort=null
    const map=this.map
    if(map?.getStyle()) clearLayer(map,strikeId)
  }
}

const pane=new WeatherPane()
export function attachWeatherMap(map:MapLibre) {pane.setMap(map)}
export function detachWeatherMap(map:MapLibre) {pane.detach(map)}
/** Chart tiles the field is water-clipped and multiplied against. */
export function setWeatherChart(tiles:ChartTiles) {pane.setChart(tiles)}
Object.assign(window,{PalomaWeather:{open:(returnTo?:HTMLElement)=>pane.open(returnTo),close:(restore?:boolean)=>pane.close(restore),fieldSheet:(returnTo?:HTMLElement)=>pane.openFieldSheet(returnTo),configure:(options:{manifestUrl:string|null})=>pane.configure(options.manifestUrl),field:()=>pane.fieldState(),texture:()=>pane.texture(),axis:()=>pane.timeAxis()}})
