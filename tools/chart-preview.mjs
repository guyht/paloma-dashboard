/** Local-only demonstration of the integrated chart build, without a boat connection. */
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const app = fileURLToPath(new URL('../public/', import.meta.url));
const data = process.env.PALOMA_RELIEF_DIR;
if (!data) throw new Error('Set PALOMA_RELIEF_DIR to the generated relief tile pack');
const port = Number(process.env.PALOMA_PREVIEW_PORT || 4187);
const mount = '/paloma-dashboard/';
const pos = {latitude:9.56, longitude:-78.86};
const pack = JSON.parse(await fs.readFile(path.join(data, 'provenance.json'), 'utf8'));
const context = 'vessels.urn:mrn:signalk:uuid:chart-preview';
const chartIds = ['navionics-sonar', 'satellite-esri-world-imagery-online'];
const mime = {'.css':'text/css','.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json',
  '.webmanifest':'application/manifest+json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const reading = value => ({value,timestamp:new Date().toISOString(),$source:'preview.fixture'});
const server = http.createServer(async (req,res) => {
  const p = new URL(req.url,'http://127.0.0.1').pathname;
  const reply = (body,type='application/json') => res.writeHead(200,{'content-type':type}).end(body);
  const json = v => reply(JSON.stringify(v));
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (p === '/') return res.writeHead(302,{location:mount}).end();
  if (p === '/signalk/v2/api/resources/charts') return json(Object.fromEntries(chartIds.map((id,i)=>[id,{
    name:['Demo coastal raster · not for navigation','Demo topographic raster · not for navigation'][i],
    type:'tilelayer',format:'png',scheme:'xyz',url:'/signalk/chart-tiles/'+id+'/{z}/{x}/{y}.png?v=preview1',
    bounds:pack.relief.bounds,minzoom:pack.relief.minzoom,maxzoom:pack.relief.maxzoom
  }])));
  if (p === '/signalk/v2/api/resources/routes') return json({});
  if (p === '/signalk/v2/api/resources/waypoints') return json({});
  if (p === '/signalk/v1/api/vessels/self') return json({name:'Paloma demo (not connected)',navigation:{position:reading(pos),headingTrue:reading(.78),speedOverGround:reading(0)},environment:{depth:{belowKeel:reading(7.2)}}});
  if (p === '/signalk/v1/api') return json({self:context});
  if (p === mount+'boat.json') {
    const cfg = JSON.parse(await fs.readFile(path.join(app,'boat.json'),'utf8')
      .catch(() => fs.readFile(path.join(app,'boat.default.json'),'utf8')));
    cfg.relief = pack.relief;
    return json(cfg);
  }
  const dem = p.match(/^\/paloma-dashboard\/relief\/panama-etopo-2022-v1\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/);
  const raster = p.match(/^\/signalk\/chart-tiles\/(navionics-sonar|satellite-esri-world-imagery-online)\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/);
  try {
    if (dem) return reply(await fs.readFile(path.join(data,...dem.slice(1,3),dem[3]+'.png')),'image/png');
    if (raster) {
      const bytes = await fs.readFile(path.join(data,...raster.slice(2,4),raster[4]+'.png'));
      const pix = PNG.sync.read(bytes);
      const atlas = raster[1]===chartIds[0];
      for(let i=0;i<pix.data.length;i+=4){
        const [r,g,b] = pix.data.subarray(i,i+3), z = r*256+g+b/256-32768;
        const [R,G,B] = z < 0 ? [31 + Math.max(0,24+z*.018), 104+Math.max(0,58+z*.028),149+Math.max(0,60+z*.021)] :
          [atlas?224-Math.min(94,z*.1):112-Math.min(48,z*.045),
            atlas?225-Math.min(67,z*.072):158-Math.min(63,z*.055),atlas?173-Math.min(62,z*.065):112-Math.min(42,z*.045)];
        pix.data.set([R,G,B,255],i);
      }
      return reply(PNG.sync.write(pix),'image/png');
    }
    if (p.startsWith(mount)) {
      const rel=p.slice(mount.length)||'index.html';
      if (!/^[a-zA-Z0-9._/\-]+$/.test(rel) || rel.split('/').some(x=>x==='..')) return res.writeHead(404).end();
      return reply(await fs.readFile(path.join(app,rel)),mime[path.extname(rel)]||'application/octet-stream');
    }
  } catch { /* missing tile or static asset */ }
  res.writeHead(404).end();
});
function wsFrame(text) {
  const body=Buffer.from(text);
  const prefix=body.length<126?Buffer.from([0x81,body.length]):Buffer.from([0x81,126,body.length>>8,body.length&255]);
  return Buffer.concat([prefix,body]);
}
server.on('upgrade',(req,socket) => {
  const key=req.headers['sec-websocket-key'];
  if (!key || !req.url.startsWith('/signalk/')) return socket.destroy();
  const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  const send=() => socket.write(wsFrame(JSON.stringify({context,updates:[{timestamp:new Date().toISOString(),$source:'preview.fixture',values:[{path:'navigation.position',value:pos},{path:'navigation.headingTrue',value:.78},{path:'environment.depth.belowKeel',value:7.2}]}]})));
  socket.write(wsFrame(JSON.stringify({self:context})));
  const timer=setInterval(send,2000);
  socket.on('close',()=>clearInterval(timer));
  socket.on('error',()=>clearInterval(timer));
});
server.listen(port,'127.0.0.1',()=>console.log('Local-only chart and relief preview: http://127.0.0.1:'+port+mount));
