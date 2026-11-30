/* Reusable, dependency-free energy charts. All timestamps are milliseconds. */
(function (root) {
  'use strict';
  var COLORS = ['var(--cy, #55d9e8)', 'var(--am, #f5ba62)'];
  function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function num(n) { return finite(n) ? Number(n.toFixed(2)).toString() : 'unavailable'; }
  function text(x, y, s, anchor, extra) {
    return '<text class="ctxt" x="' + x + '" y="' + y + '" text-anchor="' + (anchor || 'start') + '" ' + (extra || '') + '>' + esc(s) + '</text>';
  }
  function frame(svg, right) {
    var old = (svg.getAttribute('viewBox') || '').split(/\s+/).map(Number);
    var w = Math.max(240, svg.clientWidth || old[2] || 640);
    var h = Math.max(150, svg.clientHeight || old[3] || 220);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('data-interactive-chart', 'true');
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('role', 'img');
    svg.style.touchAction = 'pan-y';
    return {w:w,h:h,l:48,r:w-(right ? 52 : 14),t:40,b:h-30};
  }
  function time(t, zone, full) {
    return new Intl.DateTimeFormat('en-GB', {timeZone:zone || 'America/Panama',
      month:full ? 'short' : undefined, day:full ? 'numeric' : undefined,
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
  }
  function axis(f, domain, side, unit) {
    var x = side === 'right' ? f.r+5 : f.l-6;
    var a = side === 'right' ? 'start' : 'end';
    var out = '<g data-axis="' + side + '">' + text(x,30,unit,a);
    for (var i=0;i<3;i++) {
      var y=f.b-(f.b-f.t)*i/2;
      if (side !== 'right') out += '<path d="M'+f.l+' '+y+'H'+f.r+'" stroke="var(--sub)" opacity=".16"/>';
      out += text(x,y+3,num(domain[0]+(domain[1]-domain[0])*i/2),a);
    }
    return out+'</g>';
  }
  function nearest(points, t) {
    if (!points.length) return null;
    var lo=0,hi=points.length;
    while(lo<hi) { var mid=(lo+hi)>>1; if(points[mid][0]<t) lo=mid+1; else hi=mid; }
    if (!lo) return points[0];
    if (lo===points.length) return points[lo-1];
    return t-points[lo-1][0] <= points[lo][0]-t ? points[lo-1] : points[lo];
  }
  function interaction(svg, f, entries, draw) {
    var current=-1, pressed=false;
    var overlay=svg.querySelector('[data-chart-inspection]');
    function show(i) {
      if (!entries.length) return;
      current=Math.max(0,Math.min(entries.length-1,i));
      var e=entries[current], rows=draw(e), lines=rows.map(function(r){return typeof r==='string'?r:r.text;}), width=Math.min(f.w-8,Math.max(180,...lines.map(function(s){return s.length*6.4+18;})));
      var bx=Math.max(4,Math.min(f.w-width-4,e.x+10));
      var out='<path d="M'+e.x+' '+f.t+'V'+f.b+'" stroke="var(--ink, #fff)" opacity=".65"/>';
      out+='<rect x="'+bx+'" y="4" width="'+width+'" height="'+(lines.length*16+10)+'" rx="4" fill="var(--panel, #15202b)" stroke="var(--sub, #8b98a5)"/>';
      lines.forEach(function(s,i){var color=rows[i]&&rows[i].color;out+=text(bx+8,20+i*16,s,'start',color?'style="fill:'+esc(color)+'"':'');});
      overlay.innerHTML=out;
      svg.setAttribute('aria-label',lines.join('; ')+'. Use left and right arrows to inspect history.');
    }
    function move(e) {
      if (e.pointerType==='touch' && !pressed) return;
      var rect=svg.getBoundingClientRect(), x=(e.clientX-rect.left)*f.w/(rect.width||f.w);
      var best=0;
      entries.forEach(function(p,i){if(Math.abs(p.x-x)<Math.abs(entries[best].x-x)) best=i;});
      show(best);
    }
    svg.onpointerdown=function(e){pressed=true;move(e);};
    svg.onpointermove=move;
    svg.onpointerup=function(){pressed=false;};
    svg.onpointercancel=function(){pressed=false;};
    svg.onpointerleave=function(){if(!pressed) overlay.innerHTML='';};
    svg.onkeydown=function(e){
      if(e.key==='Escape'){overlay.innerHTML='';return;}
      if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight') return;
      e.preventDefault(); show(current<0 ? 0 : current+(e.key==='ArrowRight'?1:-1));
    };
  }
  function finish(svg, f, out, entries, draw, description) {
    svg.setAttribute('aria-label',description+' Use left and right arrows to inspect history.');
    svg.innerHTML='<desc>'+esc(description)+'</desc>'+out+'<g data-chart-inspection="true" pointer-events="none"></g>';
    interaction(svg,f,entries,draw);
  }
  function line(svg, opts) {
    opts=opts||{};
    var from=finite(opts.from)?opts.from:0, to=finite(opts.to)&&opts.to>from?opts.to:from+1;
    var resolution=finite(opts.resolutionMs)&&opts.resolutionMs>0?opts.resolutionMs:60000;
    var series=(opts.series||[]).map(function(s,i){return Object.assign({},s,{
      axis:s.axis==='right'?'right':'left', color:s.color||COLORS[i%2],
      points:(s.points||[]).filter(function(p){return Array.isArray(p)&&finite(p[0])&&p[0]>=from&&p[0]<=to;})
        .map(function(p){return [p[0],finite(p[1])?p[1]:null];}).sort(function(a,b){return a[0]-b[0];})
    });});
    var f=frame(svg,series.some(function(s){return s.axis==='right';}));
    var domains={},out='',any=false;
    ['left','right'].forEach(function(side){
      var members=series.filter(function(s){return s.axis===side;}); if(!members.length)return;
      var values=members.flatMap(function(s){return s.points.filter(function(p){return finite(p[1]);}).map(function(p){return p[1];});});
      var low=values.length?Math.min.apply(null,values):0,high=values.length?Math.max.apply(null,values):1;
      var span=Math.max(high-low, ...members.map(function(s){return finite(s.minSpan)&&s.minSpan>0?s.minSpan:0;}), Math.abs(high)*0.02,1);
      var center=(low+high)/2;
      domains[side]=[center-span*.55,center+span*.55];
      if(low>=0&&domains[side][0]<0) domains[side]=[0,span*1.1];
      out+=axis(f,domains[side],side,Array.from(new Set(members.map(function(s){return s.unit||'';}))).join(' / '));
    });
    function x(t){return f.l+(t-from)/(to-from)*(f.r-f.l);}
    (opts.nightRanges||[]).forEach(function(range){
      if(!finite(range[0])||!finite(range[1])||range[1]<=from||range[0]>=to)return;
      var a=x(Math.max(from,range[0])),b=x(Math.min(to,range[1]));
      if(b>a)out+='<rect data-night="true" x="'+a+'" y="'+f.t+'" width="'+(b-a)+'" height="'+(f.b-f.t)+'" fill="var(--sub, #8193a4)" opacity=".12"/>';
    });
    series.forEach(function(s,i){
      var d='',previous=null,domain=domains[s.axis];
      s.points.forEach(function(p){
        if(!finite(p[1])) {previous=null;return;}
        any=true;
        var y=f.b-(p[1]-domain[0])/(domain[1]-domain[0])*(f.b-f.t);
        d+=(previous&&p[0]-previous[0]<=resolution*1.5?'L':'M')+x(p[0]).toFixed(2)+' '+y.toFixed(2)+' ';
        previous=p;
      });
      // A round line cap makes an isolated true sample visible, too.
      out+='<path data-series="'+i+'" d="'+d.trim()+'" fill="none" stroke="'+esc(s.color)+'" stroke-width="2" stroke-linecap="round"/>';
      s.points.forEach(function(p){if(finite(p[1])) out+='<circle cx="'+x(p[0])+'" cy="'+(f.b-(p[1]-domain[0])/(domain[1]-domain[0])*(f.b-f.t))+'" r="1.5" fill="'+esc(s.color)+'"/>';});
      out+=text(f.l+i*(f.r-f.l)/Math.max(series.length,1),14,s.name+(s.unit?' ('+s.unit+')':''),'start','style="fill:'+esc(s.color)+'"');
    });
    for(var i=0;i<3;i++){var stamp=from+(to-from)*i/2;out+=text(x(stamp),f.h-8,time(stamp,opts.timeZone,false),i===0?'start':i===2?'end':'middle');}
    if(!any)out+=text((f.l+f.r)/2,(f.t+f.b)/2,'No history available','middle');
    var stamps=Array.from(new Set(series.flatMap(function(s){return s.points.map(function(p){return p[0];});}))).sort(function(a,b){return a-b;});
    finish(svg,f,out,stamps.map(function(t){return {t:t,x:x(t)};}),function(e){
      return [time(e.t,opts.timeZone,true)].concat(series.map(function(s){
        var p=nearest(s.points,e.t),v=p&&Math.abs(p[0]-e.t)<=resolution*.75?p[1]:null;
        return {text:s.name+': '+(finite(v)?num(v)+(s.unit?' '+s.unit:''):'unavailable'),color:s.color};
      }));
    },'History chart: '+series.map(function(s){return s.name+' '+(s.unit||'');}).join(', ')+(any?'':'. No history available.'));
  }
  function bars(svg, opts) {
    opts=opts||{};
    var days=opts.days||[],f=frame(svg,false),values=[];
    var sources=[{key:'production',name:'Solar',id:'solar',color:COLORS[0]},
      {key:'engineCharging',name:'Engine',id:'engine',color:'var(--engine-charge, #8b5cf6)'},
      {key:'generatorCharging',name:'Gen/shore',id:'generator',color:'var(--generator-charge, #2580d8)'}];
    function amount(d,key) { var v=d[key+'KWh']; return finite(v)?v:d['recorded'+key[0].toUpperCase()+key.slice(1)+'KWh']; }
    function knownTotal(d) {
      var v=sources.map(function(s){return amount(d,s.key);}).filter(finite);
      return v.length?v.reduce(function(a,b){return a+b;},0):null;
    }
    function incomplete(d,key) { return finite(amount(d,key)) && (!finite(d[key+'KWh']) || finite(d[key+'Coverage']) && d[key+'Coverage']<1-1e-6); }
    days.forEach(function(d){[knownTotal(d),amount(d,'consumption')].forEach(function(v){if(finite(v)&&v>=0)values.push(v);});});
    var max=Math.max(1,...values)*1.1,out=axis(f,[0,max],'left','kWh'),slot=(f.r-f.l)/Math.max(days.length,1);
    // Two short rows keep all four legend entries readable on phones.
    sources.concat([{name:'Consumption',color:COLORS[1]}]).forEach(function(s,i){
      out+=text(f.l+(i%2)*(f.r-f.l)/2,12+14*Math.floor(i/2),s.name,'start','style="fill:'+s.color+'"');
    });
    days.forEach(function(d,i){
      var center=f.l+slot*(i+.5),bw=Math.min(28,slot*.32),base=f.b;
      sources.forEach(function(s){
        var v=amount(d,s.key);
        if(finite(v)&&v>0){var h=v/max*(f.b-f.t);base-=h;
          out+='<rect data-bar="'+i+'-0" data-source="'+s.id+'" x="'+(center-bw-2)+'" y="'+base+'" width="'+bw+'" height="'+h+'" fill="'+s.color+'"/>';}
      });
      var consumption=amount(d,'consumption');
      if(finite(consumption)&&consumption>=0){var h=consumption/max*(f.b-f.t);out+='<rect data-bar="'+i+'-1" x="'+(center+2)+'" y="'+(f.b-h)+'" width="'+bw+'" height="'+h+'" fill="'+COLORS[1]+'"/>';}
      else out+=text(center+bw/2+2,f.b-4,'—','middle');
      if(!finite(knownTotal(d)))out+=text(center-bw/2-2,f.b-4,'—','middle');
      var missing=sources.some(function(s){return !finite(amount(d,s.key)) || incomplete(d,s.key);}) || incomplete(d,'consumption');
      out+=text(center,f.h-15,d.label||'','middle');
      if(d.partial || missing)out+=text(center,f.h-3,d.partial?'(partial)':'(recorded)','middle');
    });
    if(!values.length)out+=text((f.l+f.r)/2,(f.t+f.b)/2,'No history available','middle');
    finish(svg,f,out,days.map(function(d,i){return {d:d,x:f.l+slot*(i+.5)};}),function(e){
      var d=e.d;
      function energy(key){
        var v=amount(d,key),coverage=d[key+'Coverage'];
        if(!finite(v)||v<0)return 'unavailable';
        return num(v)+' kWh'+(finite(coverage)?' ('+num(Math.round(coverage*1000)/10)+'% coverage)':key==='production'&&d.productionSource==='counter'?' (controllers)':'');
      }
      return [(d.label||'Day')+(d.partial?' (partial)':''),{text:'Known production: '+(finite(knownTotal(d))?num(knownTotal(d))+' kWh':'unavailable'),color:COLORS[0]}]
        .concat(sources.map(function(s){return {text:s.name+': '+energy(s.key),color:s.color};}),[{text:'Consumption: '+energy('consumption'),color:COLORS[1]}],
          finite(d.batteryNetKWh)||finite(d.recordedBatteryNetKWh)?['Epoch net: '+num(finite(d.batteryNetKWh)?d.batteryNetKWh:d.recordedBatteryNetKWh)+' kWh'+(finite(d.batteryCoverage)?' · '+num(Math.round(d.batteryCoverage*1000)/10)+'% coverage':'')]:[],
          finite(d.socStart)&&finite(d.socEnd)?['Primary SOC: '+num(d.socStart*100)+'% → '+num(d.socEnd*100)+'%']:[]);
    },'Daily stacked solar, engine and generator/shore charger DC production versus consumption in kWh. Known production excludes unavailable sources. Current day is partial; recorded bars have incomplete coverage. Missing bars are unavailable.');
  }
  root.PalomaCharts=Object.freeze({line:line,bars:bars});
})(globalThis);
