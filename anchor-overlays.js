/* Read-only session/history collection plus explicit, guarded correction review.
 * This controller never drops/raises an anchor or changes equipment. */
var PalomaAnchorOverlays = (function () {
  'use strict';
  var finite=Number.isFinite;
  function create(options) {
    var path = key => BoatProfile.bindings[key]?.path;
    var SPEED=path('trueWind'), DIRECTION=path('trueWindDirection'), DEPTH=path('depth'), HEADING=path('hdg');
    var o=options||{},now=o.now||Date.now,fetcher=o.fetcher||fetch;
    var generation=0,identityKey='',inflight=null,activeFlags='',lastLoad=0,fitVersion=0,fitBinding=null,lastCalculate=0;
    var controllers=[],windSamples=[],positionSamples=[],supports={},authority='',reviewed=null;
    var s={windOn:false,fitOn:false,loading:false,session:null,rose:null,fit:null,proposal:null,error:'',message:'',
      geometry:{known:false,forward:null,starboard:null,rode:null},loadedAt:null};
    function current(){return o.current();}
    function key(c){return c.server+'|'+c.vessel;}
    function changed(){if(o.onChange)o.onChange(s);}
    function get(k,d){try{return o.cache?o.cache.get(k,d):d;}catch(_){return d;}}
    function put(k,v){try{if(o.cache)o.cache.set(k,v);}catch(_){/* Device cache is optional. */}}
    function cacheKey(){return 'anchor-analysis-v1:'+identityKey+':'+s.session.id;}
    function signature(c){return JSON.stringify([c.snapshot.position,c.snapshot.zone]);}
    function reset(){generation++;controllers.forEach(function(c){c.abort();});controllers=[];inflight=null;
      s.windOn=false;s.fitOn=false;s.loading=false;s.session=null;s.rose=null;s.fit=null;s.proposal=null;s.error='';s.message='';s.loadedAt=null;
      s.geometry={known:false,forward:null,starboard:null,rode:null};windSamples=[];positionSamples=[];supports={};fitBinding=null;reviewed=null;authority='';lastLoad=0;changed();}
    s.reset=reset;
    s.check=function(){var c=current(),k=key(c);if(identityKey&&identityKey!==k||s.session&&c.snapshot.on!==true)reset();identityKey=k;
      if(s.proposal && (signature(c)!==authority||!c.usable||alarm(c))){s.proposal=null;reviewed=null;s.message='Watch changed; recalculate and review again.';changed();}
      return c;
    };
    function alarm(c){return !c.snapshot.notification||c.snapshot.notification.state!=='normal';}
    async function read(path,epoch,c){
      var controller=new AbortController();controllers.push(controller);var timer;
      var deadline=new Promise(function(_,reject){timer=setTimeout(function(){controller.abort();reject(Error('Analysis request timed out'));},15000);});
      try{
        var data=fetcher(c.server+path,{method:'GET',credentials:'include',headers:typeof o.headers==='function'?o.headers():{},cache:'no-store',signal:controller.signal})
          .then(function(r){if(!r.ok)throw Error(r.status===401||r.status===403?'Sign in to SignalK to read anchoring history.':'Anchoring history HTTP '+r.status);return r.json();});
        var value=await Promise.race([data,deadline]);
        if(epoch!==generation||key(current())!==key(c)||current().snapshot.on!==true)throw Error('Analysis context changed');return value;
      }finally{clearTimeout(timer);controllers=controllers.filter(function(x){return x!==controller;});}
    }
    function history(data,paths,from,to){
      if(!data||!Array.isArray(data.values)||!Array.isArray(data.data)||data.data.length>100000)throw Error('Invalid anchoring history');
      var columns={};
      paths.forEach(function(path){var required=o.sourceFor?o.sourceFor(path):null;
        var matches=data.values.map(function(v,i){return {v:v,i:i};}).filter(function(x){return x.v.path===path&&x.v.method==='last'&&required!==false&&(!required||x.v.$source===required);});
        if(matches.length===1)columns[path]=matches[0].i+1;
      });
      var result={};paths.forEach(function(p){result[p]=[];});
      data.data.forEach(function(row){if(!Array.isArray(row))return;var t=typeof row[0]==='string'?Date.parse(row[0]):NaN;if(!finite(t)||t<from||t>to)return;
        paths.forEach(function(p){var i=columns[p],v=i===undefined?null:row[i];if(finite(v))result[p].push([t,v]);});
      });
      paths.forEach(function(p){result[p].sort(function(a,b){return a[0]-b[0];});});return result;
    }
    function nearest(rows,t){if(!rows||!rows.length)return null;var lo=0,hi=rows.length;while(lo<hi){var m=(lo+hi)>>1;if(rows[m][0]<t)lo=m+1;else hi=m;}
      var a=rows[Math.max(0,lo-1)],b=rows[Math.min(rows.length-1,lo)],v=Math.abs(a[0]-t)<Math.abs(b[0]-t)?a:b;return Math.abs(v[0]-t)<=15000?v:null;}
    function mergeWind(rows){var map=new Map();windSamples.concat(rows).forEach(function(p){if(p&&finite(p.t)&&finite(p.speed)&&p.speed>=0&&(finite(p.direction)||p.speed<2/1.943844492))map.set(p.t,p);});windSamples=Array.from(map.values()).sort(function(a,b){return a.t-b.t;}).slice(-65000);}
    function rose(){if(s.session)s.rose=PalomaAnchoring.windRose(windSamples,Date.parse(s.session.droppedAt),now());}
    function alignPositions(segments){
      var all=[];segments.forEach(function(segment){segment.forEach(function(row){var p={t:row[0],lat:row[1],lon:row[2]};
        [[DEPTH,'depth'],[HEADING,'heading'],[SPEED,'windSpeed'],[DIRECTION,'windDirection']].forEach(function(pair){var n=nearest(supports[pair[0]],p.t);if(n){var v=n[1];if(pair[0]===DEPTH){var offset=o.bowOffset?o.bowOffset():null;if(!finite(offset))return;v+=offset;}p[pair[1]]=v;p[pair[1]+'T']=n[0];}});all.push(p);});});return all;
    }
    s.refresh=function(force){
      var c=s.check();if(!s.windOn&&!s.fitOn||!c.vessel||!c.usable||c.snapshot.on!==true)return Promise.resolve(false);
      var flags=String(s.windOn)+'/'+s.fitOn;
      if(inflight&&flags===activeFlags)return inflight;
      if(inflight){controllers.forEach(function(c){c.abort();});controllers=[];inflight=null;}activeFlags=flags;
      if(!force&&now()-lastLoad<60000)return Promise.resolve(true);
      var epoch=++generation;s.loading=true;s.error='';changed();
      inflight=(async function(){try{
        var payload=await read('/plugins/hoekens-anchor-alarm/sessions',epoch,c),session=PalomaAnchoring.activeSession(payload,now());
        if(!session)throw Error('Active anchoring session unavailable');
        if(!s.session||String(s.session.id)!==String(session.id)){
          s.session=session;s.geometry={known:false,forward:null,starboard:null,rode:null};windSamples=[];positionSamples=[];s.fit=null;s.proposal=null;fitBinding=null;reviewed=null;
          var cached=get(cacheKey(),null);
          if(cached&&cached.id===session.id&&cached.droppedAt===session.droppedAt&&cached.savedAt<=now()){
            if(Array.isArray(cached.wind))mergeWind(cached.wind.slice(-10000));
            if(cached.geometry)s.geometry=cleanGeometry(cached.geometry);
          }rose();changed();
        }
        var end=now(),start=Math.max(Date.parse(session.droppedAt),end-7*86400000),fitStart=Math.max(Date.parse(session.droppedAt),end-7200000);
        var paths=s.fitOn?[SPEED,DIRECTION,DEPTH,HEADING]:[SPEED,DIRECTION];
        paths=paths.filter(Boolean);
        if (!paths.length) throw Error('No configured history signals');
        var from=s.windOn?start:fitStart;
        var q=new URLSearchParams({paths:paths.map(function(p){return p+':last';}).join(','),from:new Date(from).toISOString(),to:new Date(end).toISOString(),resolution:'10',provider:'signalk-to-influxdb2',context:'vessels.self',sourcePolicy:'all'});
        var results=await Promise.all([read('/signalk/v2/api/history/values?'+q,epoch,c),s.fitOn?read('/signalk/v1/api/vessels/self/track?'+new URLSearchParams({from:new Date(fitStart).toISOString(),to:new Date(end).toISOString(),times:'true',resolution:'5'}),epoch,c):Promise.resolve(null)]);
        if(epoch!==generation)return false;
        supports=history(results[0],paths,from,end);
        var wind=[];(supports[SPEED]||[]).forEach(function(p){var direction=nearest(supports[DIRECTION],p[0]);if(p[1]>=0&&(direction||p[1]<2/1.943844492))wind.push({t:p[0],speed:p[1],direction:direction?direction[1]:null});});mergeWind(wind);rose();
        if(results[1]){
          // Use the same strict, bounded own-recording parser as the main track.
          var parser=PalomaTracks.create({now:function(){return end;},baseUrl:c.server,fetcher:function(){return Promise.resolve({ok:true,json:function(){return Promise.resolve(results[1]);}});}});
          await parser.load(end-fitStart,c.vessel);
          if(parser.error)throw Error(parser.error);
          positionSamples=alignPositions(parser.segments);
        }
        s.loadedAt=now();lastLoad=now();s.calculate();
        put(cacheKey(),{id:session.id,droppedAt:session.droppedAt,savedAt:now(),wind:windSamples.slice(-10000),geometry:s.geometry});return true;
      }catch(e){if(epoch===generation)s.error=e.message||'Anchoring history unavailable';return false;}
      finally{if(epoch===generation){s.loading=false;inflight=null;changed();}}})();return inflight;
    };
    function cleanGeometry(value){return {known:value.known===true,forward:finite(value.forward)&&Math.abs(value.forward)<=50?value.forward:null,starboard:finite(value.starboard)&&Math.abs(value.starboard)<=50?value.starboard:null,rode:finite(value.rode)&&value.rode>0&&value.rode<=1000?value.rode:null};}
    s.setGeometry=function(value){s.geometry=cleanGeometry(value||{});s.proposal=null;reviewed=null;if(s.session)put(cacheKey(),{id:s.session.id,droppedAt:s.session.droppedAt,savedAt:now(),wind:windSamples.slice(-10000),geometry:s.geometry});s.calculate();};
    function binding(c){return {server:c.server,vessel:c.vessel,sessionId:s.session&&s.session.id,zoneRevision:signature(c),geometryRevision:JSON.stringify([s.geometry,o.bowOffset?o.bowOffset():null]),measurementTime:s.fit&&s.fit.to,watchTime:c.watchTime,gpsTime:c.fix&&c.fix.t,alarm:alarm(c),drift:!s.fit||!s.fit.canApply,fitVersion:fitVersion};}
    s.calculate=function(){
      if(!s.fitOn||!s.session)return null;var c=current(),g=s.geometry,tide=o.tideRange?o.tideRange():null;
      s.fit=PalomaAnchoring.fit(positionSamples,{now:now(),from:Date.parse(s.session.droppedAt),gpsForward:g.forward,gpsStarboard:g.starboard,geometryKnown:g.known,rode:g.rode,anchor:c.snapshot.position,tideLowDelta:tide&&tide.low,tideHighDelta:tide&&tide.high});
      authority=signature(c);fitVersion++;fitBinding=binding(c);s.proposal=null;reviewed=null;lastCalculate=now();changed();return s.fit;
    };
    function safe(c){
      if(!(s.fit&&s.fit.canApply&&s.session&&c.usable&&c.snapshot.on===true&&c.fix&&finite(c.fix.lat)&&finite(c.fix.lon)&&now()-c.fix.t<=15000&&c.fix.t<=now()&&!alarm(c)))return false;
      var distance=Math.hypot((c.fix.lat-s.fit.center.lat)*111195,(c.fix.lon-s.fit.center.lon)*111195*Math.cos(c.fix.lat*Math.PI/180));
      var allowance=Math.hypot(s.geometry.forward,s.geometry.starboard)+Math.max(3,2*s.fit.uncertaintyM);
      return Math.abs(distance-s.fit.radiusM)<=allowance;
    }
    function radiusInputs(){
      var g=s.geometry,depth=o.bowDepth?o.bowDepth():null,tide=o.tideRange?o.tideRange():null;
      var dm=o.depthBinding?o.depthBinding():null,tm=o.tideBinding?o.tideBinding():null;
      if(!s.fit||!s.fit.canApply||!finite(g.rode)||!finite(depth)||!tide||!finite(tide.low)||!finite(tide.high)||!dm||!finite(dm.t)||now()-dm.t>15000||dm.t>now()||!tm||!tm.station||!tm.datum||!finite(tm.coverageEnd)||tm.coverageEnd<now()+86400000||depth+tide.low<=0||g.rode<depth+tide.low)return null;
      var radius=Math.ceil(Math.sqrt(Math.max(0,g.rode*g.rode-Math.pow(depth+tide.low,2)))+Math.hypot(g.forward,g.starboard)+Math.max(5,s.fit.uncertaintyM*2));
      // Timestamps are freshness clocks. The actual depth, source, forecast identity
      // and centimetre tide deltas bind the reviewed physical radius inputs.
      return {radius:radius,signature:JSON.stringify([depth,dm.source,dm.draft,dm.bowHeight,tm.station,tm.datum,tm.coverageEnd,tm.fetchedAt,Math.round(tide.low*100)/100,Math.round(tide.high*100)/100])};
    }
    s.review=function(resize){
      var c=s.check();if(!safe(c)||!fitBinding||signature(c)!==authority){s.message='Correction unavailable: '+(s.fit&&s.fit.applyReason||'watch or position changed');changed();return null;}
      var guard=PalomaAnchoring.guardProposal({canApply:true,fingerprint:PalomaAnchoring.proposalFingerprint(fitBinding)},binding(c),now());
      if(!guard.valid){s.message=guard.reason;changed();return null;}
      var zone=JSON.parse(JSON.stringify(c.snapshot.zone)),radius=null,g=s.geometry,tide=o.tideRange?o.tideRange():null;
      var physical=resize?radiusInputs():null;
      if(resize){
        if(zone.type!=='circle'||!physical){s.message='Radius needs fresh known rode, geometry, depth and tide coverage.';changed();return null;}
        radius=physical.radius;zone.radius=radius;
      }
      var position={latitude:s.fit.center.lat,longitude:s.fit.center.lon};
      // Recheck latest fix against the proposed boundary. The server performs its own containment check too.
      var metres=Math.hypot((c.fix.lat-s.fit.center.lat)*111195,(c.fix.lon-s.fit.center.lon)*111195*Math.cos(c.fix.lat*Math.PI/180));
      if(zone.type==='circle'&&metres>zone.radius){s.message='Proposed watch would exclude the boat.';changed();return null;}
      reviewed={radiusSignature:physical&&physical.signature,canApply:true,fingerprint:PalomaAnchoring.proposalFingerprint(binding(c)),body:{position:position,zone:zone}};
      s.proposal={body:reviewed.body,displacementM:s.fit.displacementM,radius:radius,measurementTime:s.fit.to,fitVersion:fitVersion};s.message='Review the proposed anchor and watch boundary before applying.';changed();return s.proposal;
    };
    s.apply=async function(){
      var c=s.check(),p=reviewed;
      if(!p||!s.proposal||!safe(c)){s.message='Correction is no longer valid; recalculate and review.';s.proposal=null;reviewed=null;changed();return false;}
      try {
        var session=PalomaAnchoring.activeSession(await read('/plugins/hoekens-anchor-alarm/sessions',generation,c),now());
        if(!session||String(session.id)!==String(s.session.id))throw Error('Anchoring session changed; recalculate and review.');
        if(o.beforeApply&&await o.beforeApply()!==true)throw Error('Fresh authoritative watch unavailable; correction cancelled.');
        c=current();
        var check=PalomaAnchoring.guardProposal(p,binding(c),now());
        if(!safe(c)||!s.proposal||!check.valid)throw Error(check.reason||'Watch changed; recalculate and review.');
        if(p.radiusSignature){var latestRadius=radiusInputs();if(!latestRadius||latestRadius.signature!==p.radiusSignature)throw Error('Depth or tide inputs changed; review the proposed radius again.');}
        reviewed=null;s.proposal=null;s.message='Sending reviewed correction…';changed();
        var accepted=await o.command(p.body);s.message=accepted?'Correction confirmed by SignalK.':'Correction not confirmed; check the server watch.';changed();return !!accepted;
      }catch(error){reviewed=null;s.proposal=null;s.message=error.message||'Correction unavailable; review again.';changed();return false;}
    };
    s.toggle=function(which){s.check();if(which==='wind')s.windOn=!s.windOn;else if(which==='fit')s.fitOn=!s.fitOn;else throw Error('Unknown overlay');
      s.proposal=null;reviewed=null;changed();return s.refresh(true);};
    s.observe=function(sample){
      if(!s.session||!s.windOn&&!s.fitOn)return;var from=Date.parse(s.session.droppedAt),w=sample.wind,p=sample.position;
      if(w&&finite(w.t)&&w.t>=from&&w.t<=now()&&now()-w.t<=15000&&finite(w.speed)&&(finite(w.direction)||w.speed<2/1.943844492)&&(!windSamples.length||w.t>windSamples[windSamples.length-1].t)){
        mergeWind([{t:w.t,speed:w.speed,direction:w.direction}]);if(s.windOn)rose();
      }
      if(p&&finite(p.t)&&p.t>=from&&p.t<=now()&&now()-p.t<=15000&&finite(p.lat)&&finite(p.lon)&&(!positionSamples.length||p.t>positionSamples[positionSamples.length-1].t)){
        var row={t:p.t,lat:p.lat,lon:p.lon};[['depth','depth'],['heading','heading']].forEach(function(pair){var v=sample[pair[0]];if(v&&finite(v.t)&&Math.abs(v.t-p.t)<=15000&&finite(v.v)){row[pair[1]]=v.v;row[pair[1]+'T']=v.t;}});
        if(w&&Math.abs(w.t-p.t)<=15000){row.windSpeed=w.speed;row.windDirection=w.direction;row.windSpeedT=w.t;row.windDirectionT=w.t;}
        positionSamples.push(row);positionSamples=positionSamples.filter(function(r){return r.t>=now()-7200000;}).slice(-1800);
      }
      if(s.fitOn&&!s.proposal&&now()-lastCalculate>=10000)s.calculate();
    };
    s.points=function(){return positionSamples;};
    return s;
  }
  return {create:create};
}());
