/* Advisory observations only. Callers must source-filter and align telemetry,
 * and recheck authoritative watch/session/alarm state before any write.
 * Times are epoch milliseconds; headings/directions are true radians FROM north,
 * wind speeds m/s, all geometry/depth/rode values metres. `depth` already means
 * bow roller to seabed, never raw below-keel sounding. Optional <value>T fields
 * preserve support timestamps; absence means a simultaneous paired observation.
 * windT optionally binds both wind values. Host must never fill missing support
 * values with a stale/current reading from another timestamp or source. */
var PalomaAnchoring = (function () {
  'use strict';
  var TAU = 2 * Math.PI, METRES = 6371000 * Math.PI / 180, KNOTS = 1.943844492;
  function time(v) { return typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN; }
  function finite(v) { return typeof v === 'number' && Number.isFinite(v); }
  function wrap(v) { return (v % TAU + TAU) % TAU; }
  function activeSession(payload, now) {
    var list = Array.isArray(payload) ? payload : payload && payload.sessions;
    if (!Array.isArray(list) || !finite(now)) return null;
    var current = list.filter(function (s) { var t=time(s && s.droppedAt); return s && s.id != null && String(s.id).length && finite(t) && t <= now && s.raisedAt == null; });
    return current.length === 1 ? current[0] : null;
  }
  // bands[0] is reserved for calm (reported separately); bands[1..6] represent
  // 2–5, 5–10, 10–15, 15–20, 20–30 and >=30 knots. Durations are milliseconds.
  function windRose(samples, from, to) {
    var sectors = Array.from({length:16}, function (_,i) { return {direction:i*TAU/16,bands:[0,0,0,0,0,0,0],duration:0,fraction:0}; });
    var result={sectors:sectors,calmMs:0,observedMs:0,coverage:0,maxKnots:null,from:from,to:to};
    if (!finite(from) || !finite(to) || to<=from) return result;
    var unique = new Map();
    (Array.isArray(samples)?samples:[]).forEach(function(p) { if(p && finite(p.t) && p.t<=to) unique.set(p.t,p); });
    var rows=Array.from(unique.values()).sort(function(a,b){return a.t-b.t;});
    rows.forEach(function(p,i) {
      var end=Math.min(to,p.t+90000,i+1<rows.length?rows[i+1].t:to), duration=end-Math.max(from,p.t);
      if(duration<=0 || !finite(p.speed) || p.speed<0) return;
      var speed=p.speed*KNOTS;
      if(speed>=2 && !finite(p.direction)) return;
      result.observedMs+=duration; result.maxKnots=Math.max(result.maxKnots || 0,speed);
      if(speed<2) { result.calmMs+=duration; return; }
      var sector=sectors[Math.floor((wrap(p.direction)+TAU/32)%TAU/(TAU/16))];
      var band=[2,5,10,15,20,30].filter(function(edge){return speed>=edge;}).length;
      sector.bands[band]+=duration; sector.duration+=duration;
    });
    result.coverage=result.observedMs/(to-from);
    sectors.forEach(function(s){s.fraction=result.observedMs?s.duration/result.observedMs:0;});
    return result;
  }
  function solve(matrix, vector) {
    var a=matrix.map(function(row,i){return row.slice().concat(vector[i]);}),n=vector.length;
    for(var i=0;i<n;i++) {
      var pivot=i; for(var j=i+1;j<n;j++) if(Math.abs(a[j][i])>Math.abs(a[pivot][i])) pivot=j;
      if(Math.abs(a[pivot][i])<1e-9) return null;
      var tmp=a[i];a[i]=a[pivot];a[pivot]=tmp;var d=a[i][i];for(var k=i;k<=n;k++)a[i][k]/=d;
      for(j=0;j<n;j++) if(j!==i) {d=a[j][i];for(k=i;k<=n;k++)a[j][k]-=d*a[i][k];}
    }
    return a.map(function(row){return row[n];});
  }
  function circle(points) {
    var mx=points.reduce(function(s,p){return s+p.x;},0)/points.length,my=points.reduce(function(s,p){return s+p.y;},0)/points.length;
    var m=[[0,0,0],[0,0,0],[0,0,0]],v=[0,0,0];
    points.forEach(function(p){var x=p.x-mx,y=p.y-my,z=x*x+y*y,row=[2*x,2*y,1];for(var i=0;i<3;i++){v[i]+=row[i]*z;for(var j=0;j<3;j++)m[i][j]+=row[i]*row[j];}});
    var s=solve(m,v);if(!s)return null;var r=Math.sqrt(s[2]+s[0]*s[0]+s[1]*s[1]);
    return finite(r)?{x:mx+s[0],y:my+s[1],r:r}:null;
  }
  function residual(p,c) {return Math.abs(Math.hypot(p.x-c.x,p.y-c.y)-c.r);}
  function robust(points) {
    var best=null,score=-1,error=Infinity,n=points.length;
    // Deterministic bounded RANSAC: one bad GPS fix must not move the centre.
    for(var i=0;i<120;i++) {
      var ids=[i%n,(i*17+Math.floor(n/3))%n,(i*43+Math.floor(2*n/3))%n];
      var c=circle(ids.map(function(k){return points[k];}));if(!c || c.r<2 || c.r>300)continue;
      var tol=Math.max(1.5,c.r*0.04),inliers=points.filter(function(p){return residual(p,c)<=tol;}),e=inliers.reduce(function(s,p){return s+residual(p,c);},0);
      if(inliers.length>score || inliers.length===score && e<error) {best=c;score=inliers.length;error=e;}
    }
    if(!best)return null;
    var selected=points;
    for(i=0;i<3;i++) {selected=points.filter(function(p){return residual(p,best)<=Math.max(1.5,best.r*0.04);});if(selected.length<3)return null;best=circle(selected);if(!best)return null;}
    return {c:best,points:selected};
  }
  function aligned(p,key) {return finite(p[key]) && (!Object.prototype.hasOwnProperty.call(p,key+'T') || finite(p[key+'T']) && Math.abs(p[key+'T']-p.t)<=15000);}
  // `valid` means a bounded observational candidate, not a verified anchor.
  // canApply still requires a fresh guarded authoritative server watch in host.
  function fit(input, options) {
    var o=options || {},now=o.now,from=finite(o.from)?o.from:now-7200000;
    function fail(reason) {return {valid:false,canApply:false,reason:reason,applyReason:reason};}
    if(!finite(now))return fail('Current time unavailable');
    var rows=(Array.isArray(input)?input:[]).filter(function(p){return p && finite(p.t) && p.t>=Math.max(from,now-7200000) && p.t<=now && finite(p.lat)&&Math.abs(p.lat)<=85&&finite(p.lon)&&Math.abs(p.lon)<=180;}).sort(function(a,b){return a.t-b.t;});
    rows=rows.filter(function(p,i){return !i || p.t!==rows[i-1].t;});
    if(rows.length>1800) {var stride=Math.ceil(rows.length/1800);rows=rows.filter(function(_,i){return i%stride===0 || i===rows.length-1;});}
    if(rows.length<30 || rows[rows.length-1].t-rows[0].t<600000)return fail('Need 30 fixes spanning at least 10 minutes');
    var origin=rows[0],cos=Math.cos(origin.lat*Math.PI/180),forward=finite(o.gpsForward)?o.gpsForward:0,starboard=finite(o.gpsStarboard)?o.gpsStarboard:0;
    var geometryKnown=o.geometryKnown===true && finite(o.gpsForward) && finite(o.gpsStarboard) && Math.hypot(forward,starboard)<=50;
    var headingMissing=false;
    var points=rows.map(function(p){var x=(p.lon-origin.lon)*METRES*cos,y=(p.lat-origin.lat)*METRES;
      if(geometryKnown && (forward || starboard)) {if(aligned(p,'heading')) {x+=forward*Math.sin(p.heading)+starboard*Math.cos(p.heading);y+=forward*Math.cos(p.heading)-starboard*Math.sin(p.heading);}else headingMissing=true;}
      return {x:x,y:y,p:p,t:p.t};});
    var result=robust(points);if(!result)return fail('Swing circle is ill-conditioned or outside plausible radius');
    var c=result.c,kept=result.points;
    // RANSAC tolerates isolated bad fixes; a sustained departure is evidence
    // against a stationary anchor, even when it is a small fraction of history.
    var departureStart=null,departureCount=0,previousTime=null,sustainedDeparture=false;
    var departureTolerance=Math.max(1.5,c.r*0.04);
    points.forEach(function(p) {
      if(residual(p,c)>departureTolerance) {
        if(departureStart===null || previousTime!==null && p.t-previousTime>90000) {departureStart=p.t;departureCount=0;}
        departureCount++;
        if(departureCount>=3 && p.t-departureStart>=15000 || departureCount>=2 && p.t-departureStart>=30000) sustainedDeparture=true;
      } else {departureStart=null;departureCount=0;}
      previousTime=p.t;
    });
    if(sustainedDeparture)return fail('Sustained position departures suggest drift');
    if(kept.length<30 || kept.length<points.length*0.85)return fail('Changing reach, transit or excessive position outliers');
    if(kept[kept.length-1].t-kept[0].t<600000)return fail('Insufficient observed time after outlier rejection');
    var angles=kept.map(function(p){return wrap(Math.atan2(p.x-c.x,p.y-c.y));}).sort(function(a,b){return a-b;});
    var gap=0;angles.forEach(function(a,i){gap=Math.max(gap,(i+1<angles.length?angles[i+1]:angles[0]+TAU)-a);});
    var swing=(TAU-gap)*180/Math.PI;if(swing<60)return fail('Need at least 60 degrees of swing');
    var rms=Math.sqrt(kept.reduce(function(s,p){var e=residual(p,c);return s+e*e;},0)/kept.length),stability=0;
    for(var i=0;i<3;i++) {var subset=kept.slice(Math.floor(i*kept.length/3),Math.floor((i+1)*kept.length/3)),sub=circle(subset);if(!sub)return fail('Temporal subsets do not constrain a centre');stability=Math.max(stability,Math.hypot(sub.x-c.x,sub.y-c.y),Math.abs(sub.r-c.r));}
    if(stability>Math.max(3,c.r*0.12) || rms>Math.max(1.5,c.r*0.05))return fail('Migrating or unstable swing centre');
    var uncertainty=Math.max(1.5,3*rms/Math.max(0.2,1-Math.cos(Math.min(Math.PI,swing*Math.PI/180)/2)),stability);
    if(uncertainty>Math.max(5,c.r*0.2))return fail('Swing centre uncertainty is too large');
    var center={lat:origin.lat+c.y/METRES,lon:origin.lon+c.x/(METRES*cos)},depths=[],lower=[],loaded=0,consistent=0,headingCount=0,maxGap=0,loadedPoints=[];
    kept.forEach(function(p,i){var v=p.p;if(i)maxGap=Math.max(maxGap,p.t-kept[i-1].t);
      if(aligned(v,'depth') && v.depth>0) {depths.push(v.depth);lower.push(Math.hypot(Math.hypot(p.x-c.x,p.y-c.y),v.depth));}
      if(aligned(v,'heading'))headingCount++;
      if(aligned(v,'windSpeed') && aligned(v,'windDirection') && (!Object.prototype.hasOwnProperty.call(v,'windT') || finite(v.windT) && Math.abs(v.windT-v.t)<=15000) && v.windSpeed>=2.57222) {loaded++;loadedPoints.push(p);var bearing=Math.atan2(p.x-c.x,p.y-c.y),delta=Math.abs(wrap(v.windDirection+Math.PI-bearing+Math.PI)-Math.PI);if(delta<Math.PI/3)consistent++;}
    });
    // Wind is supporting evidence only: an apparent GPS circle may have a
    // changing physical reach and a different centre. Require diverse loaded
    // upwind rays to identify a centre consistent with the observed circle.
    // This is deliberately conservative under current, yaw or uncertain wind;
    // it estimates neither holding force nor catenary from wind speed.
    var rayMatrix=[[0,0],[0,0]],rayVector=[0,0];
    loadedPoints.forEach(function(p) {
      var direction=p.p.windDirection,nx=Math.cos(direction),ny=-Math.sin(direction),b=nx*p.x+ny*p.y;
      rayMatrix[0][0]+=nx*nx;rayMatrix[0][1]+=nx*ny;
      rayMatrix[1][0]+=nx*ny;rayMatrix[1][1]+=ny*ny;
      rayVector[0]+=nx*b;rayVector[1]+=ny*b;
    });
    var rayTrace=rayMatrix[0][0]+rayMatrix[1][1],rayDisc=Math.hypot(rayMatrix[0][0]-rayMatrix[1][1],2*rayMatrix[0][1]);
    var rayCondition=rayTrace>0?(rayTrace-rayDisc)/(rayTrace+rayDisc):0;
    var rayCentre=rayCondition>=0.05?solve(rayMatrix,rayVector):null,windIdentifiesCenter=false;
    if(rayCentre) {
      var rayResidual=Math.sqrt(loadedPoints.reduce(function(sum,p) {
        var direction=p.p.windDirection,cross=Math.cos(direction)*(rayCentre[0]-p.x)-Math.sin(direction)*(rayCentre[1]-p.y);
        return sum+cross*cross;
      },0)/loadedPoints.length);
      windIdentifiesCenter=rayResidual<=Math.max(2,c.r*0.1) && Math.hypot(rayCentre[0]-c.x,rayCentre[1]-c.y)<=Math.max(3,2*uncertainty);
    }
    var latest=kept[kept.length-1].p;
    var depth=geometryKnown && !headingMissing && depths.length>=kept.length*0.9 && aligned(latest,'depth') && latest.depth>0?latest.depth:null,rode=finite(o.rode)&&o.rode>0?o.rode:null;
    var scope={minRodeM:depth!==null?Math.max.apply(null,lower):null,actualScope:depth!==null&&rode!==null?rode/depth:null,futureMinScope:null,futureMaxScope:null};
    if(scope.actualScope!==null && finite(o.tideLowDelta)&&finite(o.tideHighDelta)&&o.tideLowDelta<=o.tideHighDelta && depth+o.tideLowDelta>0) {scope.futureMinScope=rode/(depth+o.tideHighDelta);scope.futureMaxScope=rode/(depth+o.tideLowDelta);}
    var applyReason=!geometryKnown?'GPS-to-bow geometry is unknown':headingMissing || headingCount<kept.length*0.9?'Aligned true heading is missing':residual(points[points.length-1],c)>departureTolerance?'Newest position departs from the stable swing':now-kept[kept.length-1].t>90000?'Position fixes are stale':maxGap>90000?'Position history has gaps':depth===null?'Aligned bow-to-seabed depth is missing':loaded<kept.length*0.8 || consistent<loaded*0.8?'Loaded wind observations are missing or inconsistent':!windIdentifiesCenter?'Wind and loaded reach do not identify the anchor centre':rode!==null && rode+uncertainty<scope.minRodeM?'Entered rode is inconsistent with observed reach':null;
    return {valid:true,canApply:applyReason===null,reason:null,applyReason:applyReason,center:center,radiusM:c.r,uncertaintyM:uncertainty,swingDegrees:swing,sampleCount:kept.length,from:kept[0].t,to:kept[kept.length-1].t,scope:scope,displacementM:o.anchor&&finite(o.anchor.lat)&&finite(o.anchor.lon)?Math.hypot((center.lat-o.anchor.lat)*METRES,(center.lon-o.anchor.lon)*METRES*cos):null};
  }
  function proposalFingerprint(binding) {
    function canonical(value) {if(Array.isArray(value))return value.map(canonical);if(value && typeof value==='object'){var sorted={};Object.keys(value).sort().forEach(function(k){sorted[k]=canonical(value[k]);});return sorted;}return value;}
    // Freshness clocks advance on confirming reads. The fit measurement identity
    // stays bound by measurementTime; any revised fit needs a reviewed preview.
    var identity={};
    Object.keys(binding || {}).forEach(function(k){if(k!=='watchTime' && k!=='gpsTime')identity[k]=binding[k];});
    return JSON.stringify(canonical(identity));
  }
  function guardProposal(proposal,current,now) {
    var reason=null;
    if(!proposal || !proposal.canApply || !current)reason='No applicable proposal';
    else if(current.alarm || current.drift)reason='Alarm or drift suspicion is active';
    else if(!current.server || !current.vessel || !current.sessionId || current.zoneRevision==null || current.geometryRevision==null)reason='Authoritative identity or revision is missing';
    else if(!finite(now) || ['measurementTime','watchTime','gpsTime'].some(function(k){return !finite(current[k]) || now-current[k]>90000 || current[k]>now;}))reason='Watch or measurements are stale';
    else if(proposal.fingerprint!==proposalFingerprint(current))reason='Proposal inputs or authoritative watch changed';
    return {valid:reason===null,reason:reason};
  }
  return {activeSession:activeSession,windRose:windRose,fit:fit,proposalFingerprint:proposalFingerprint,guardProposal:guardProposal};
}());
