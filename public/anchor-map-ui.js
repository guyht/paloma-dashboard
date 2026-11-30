/* SVG observation overlays. Coordinates supplied by the existing chart engine. */
var PalomaAnchorMapUI=(function(){
 'use strict';
 var COLORS=['#718096','#64d9e8','#49c1ac','#ffc247','#ff924c','#f16b77','#d891ed'];
 function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function mount(controller){
  var s=controller,$=function(id){return document.getElementById(id);},sessionKey='',roseHTML='',fitHTML='';
  $('windRoseBtn').onclick=function(){s.toggle('wind');};
  var fitButton=$('anchorFitBtn');if(fitButton)fitButton.onclick=function(){s.toggle('fit');};
  $('analysisRefresh').onclick=function(){s.refresh(true);};
  $('analysisCollapse').onclick=function(){var collapsed=$('anchorAnalysis').classList.toggle('minimized');this.textContent=collapsed?'DETAILS':'MINIMIZE';this.setAttribute('aria-expanded',String(!collapsed));};
  $('fitGeometryForm').onsubmit=function(e){e.preventDefault();var number=function(id){var input=$(id);return input.value.trim()&&input.checkValidity()?Number(input.value):null;};
   if(!$('fitGeometryForm').reportValidity())return;
   s.setGeometry({known:$('fitKnown').checked,forward:number('fitForward'),starboard:number('fitStarboard'),rode:number('fitRode')});$('fitGeometryDetails').open=false;$('anchorAnalysis').scrollTop=0;
  };
  $('fitReview').onclick=function(){var p=s.review($('fitResize').checked);if(!p)return;
   $('fitReviewDescription').textContent='Move the estimated anchor '+(p.displacementM||0).toFixed(1)+' metres. '+(p.radius!==null?'Change circular watch radius to '+p.body.zone.radius+' m.':'Keep the existing '+p.body.zone.type+' watch geometry; it moves with the anchor.')+' This is an advisory estimate. Confirm the proposed position and boundary on the chart.';
   $('fitReviewDialog').showModal();
  };
  $('fitReviewCancel').onclick=function(){$('fitReviewDialog').close();};
  $('fitReviewApply').onclick=async function(){this.disabled=true;try{await s.apply();}finally{this.disabled=false;$('fitReviewDialog').close();}};
  function inspect(event){var target=event.target.closest('[data-sector]');if(!target||!s.rose)return;var row=s.rose.sectors[+target.dataset.sector];if(event.type==='pointerdown')event.stopPropagation();
   $('windRoseInspect').textContent=Math.round(row.direction*180/Math.PI)+'° from · '+(row.fraction*100).toFixed(1)+'% of observed time · '+row.bands.slice(1).map(function(v,i){return ['2–5','5–10','10–15','15–20','20–30','30+'][i]+' kn '+(s.rose.observedMs?v/s.rose.observedMs*100:0).toFixed(1)+'%';}).join(' / ');
  }
  $('windRoseG').addEventListener('pointerdown',inspect);$('windRoseG').addEventListener('pointerover',inspect);$('windRoseG').addEventListener('focusin',inspect);
  function setHTML(element,value,old){if(value!==old)element.innerHTML=value;return value;}
  function polar(r,a){return [r*Math.sin(a),-r*Math.cos(a)];}
  function wedge(a,r0,r1){var d=.16,p0=polar(r1,a-d),p1=polar(r1,a+d),p2=polar(r0,a+d),p3=polar(r0,a-d);return 'M'+p0.join(' ')+'A'+r1+' '+r1+' 0 0 1 '+p1.join(' ')+'L'+p2.join(' ')+'A'+r0+' '+r0+' 0 0 0 '+p3.join(' ')+'Z';}
  function rose(){var r=s.rose;if(!r||!r.observedMs)return '';var max=Math.max.apply(null,r.sectors.map(function(p){return p.fraction;})),out='<circle r="92" class="rose-back"/>';
   [30,60,88].forEach(function(v){out+='<circle r="'+v+'" class="rose-grid"/>';});
   r.sectors.forEach(function(row,i){var sum=0;row.bands.forEach(function(ms,j){if(!ms)return;var r0=10+77*Math.sqrt(sum/r.observedMs/max);sum+=ms;var r1=10+77*Math.sqrt(sum/r.observedMs/max);out+='<path data-sector="'+i+'" tabindex="0" role="img" aria-label="'+Math.round(row.direction*180/Math.PI)+' degrees from, '+(row.fraction*100).toFixed(1)+' percent" d="'+wedge(row.direction,r0,r1)+'" fill="'+COLORS[j]+'" opacity=".8"><title>'+Math.round(row.direction*180/Math.PI)+'° FROM · '+(row.fraction*100).toFixed(1)+'%</title></path>';});});
   [['N',0,-96],['E',100,4],['S',0,105],['W',-100,4]].forEach(function(a){out+='<text x="'+a[1]+'" y="'+a[2]+'" text-anchor="middle" class="rose-label">'+a[0]+'</text>';});
   out+='<text y="121" text-anchor="middle" class="rose-label">WIND FROM · petal max '+(max*100).toFixed(0)+'%</text>';return out;
  }
  function drawing(project,ppm,c){var fit=s.fit;if(!fit||!fit.valid||!project)return '';var p=project(fit.center),a=project(c.snapshot.position),r=fit.radiusM*ppm,u=fit.uncertaintyM*ppm,out='';
   out+='<path d="M'+a.x+' '+a.y+'L'+p.x+' '+p.y+'" class="fit-line"/><circle cx="'+p.x+'" cy="'+p.y+'" r="'+r+'" class="fit-envelope"/>';
   out+='<circle cx="'+p.x+'" cy="'+p.y+'" r="'+u+'" class="fit-uncertainty"/><g data-fit-center transform="translate('+p.x+' '+p.y+')"><path d="M-7 0H7M0 -7V7" class="fit-line"/><text x="10" y="-9" class="fit-label">CANDIDATE ±'+fit.uncertaintyM.toFixed(1)+' m</text></g>';
   s.points().filter(function(_,i){return i%5===0;}).forEach(function(row){var q=project(row);out+='<circle cx="'+q.x+'" cy="'+q.y+'" r="1.3" class="fit-observation"/>';});
   if(s.proposal){var zone=s.proposal.body.zone;
    if(zone.type==='circle')out+='<circle cx="'+p.x+'" cy="'+p.y+'" r="'+zone.radius*ppm+'" class="fit-proposed-zone"/>';
    else {var points=PalomaAnchor.zonePoints(zone);if(points)out+='<polygon points="'+points.map(function(q){return (p.x+q[0]*ppm)+','+(p.y-q[1]*ppm);}).join(' ')+'" class="fit-proposed-zone"/>';}

   }return out;
  }
  function render(c,view){s.check();var active=c.snapshot.on===true&&!view.underway;
   ['windRoseBtn','anchorFitBtn'].forEach(function(id){if($(id)){$(id).hidden=!!view.underway;$(id).disabled=!active||!c.usable;}});
   $('windRoseBtn').classList.toggle('on',s.windOn);if(fitButton)fitButton.classList.toggle('on',s.fitOn);$('windRoseBtn').setAttribute('aria-pressed',String(s.windOn));if(fitButton)fitButton.setAttribute('aria-pressed',String(s.fitOn));
   $('anchorAnalysis').hidden=!active||!s.windOn&&!s.fitOn;$('windRoseSection').hidden=!s.windOn;$('anchorFitSection').hidden=!s.fitOn;
   $('analysisRefresh').disabled=s.loading;$('anchorOverlayMessage').textContent=s.message||s.error||(s.loading?'Loading source-qualified anchoring history…':'');
   var session=s.session&&s.session.id;
   if(session!==sessionKey){sessionKey=session;var g=s.geometry;$('fitKnown').checked=g.known;$('fitForward').value=g.forward===null?'':g.forward;$('fitStarboard').value=g.starboard===null?'':g.starboard;$('fitRode').value=g.rode===null?'':g.rode;}
   if(s.rose){var z=s.rose;$('windRoseInfo').textContent='Since '+new Date(z.from).toLocaleString()+' · '+(z.coverage*100).toFixed(0)+'% observed · max '+(z.maxKnots===null?'—':z.maxKnots.toFixed(1))+' kn · calm '+(z.observedMs?z.calmMs/z.observedMs*100:0).toFixed(0)+'%';}
   else $('windRoseInfo').textContent=s.session?'Waiting for source-qualified true wind history':'Waiting for the active server anchoring session';
   var out='',fit=s.fit;
   if(fit){$('fitInfo').textContent=fit.valid?'Candidate '+(fit.displacementM===null?'':fit.displacementM.toFixed(1)+' m from current anchor · ')+'swing '+fit.radiusM.toFixed(1)+' m · uncertainty ±'+fit.uncertaintyM.toFixed(1)+' m · '+fit.sampleCount+' fixes':'No reliable fit: '+fit.reason;
    var scope=fit.scope;$('fitScope').textContent=scope&&scope.minRodeM!==null?'Minimum possible rode '+scope.minRodeM.toFixed(1)+' m (taut lower bound)'+(scope.actualScope!==null?' · entered rode scope '+scope.actualScope.toFixed(1)+':1':'')+(scope.futureMinScope!==null?' · tide range '+scope.futureMinScope.toFixed(1)+'–'+scope.futureMaxScope.toFixed(1)+':1':''):'Physical scope needs aligned depth and known GPS-to-bow geometry.';
    $('fitValidity').textContent=fit.canApply?'A correction is available for review. This is an estimated swing centre, not proof of anchor position.':fit.applyReason||fit.reason;
   }else{$('fitInfo').textContent='Collecting this session’s recent position history…';$('fitScope').textContent='';$('fitValidity').textContent='';}
   $('fitReview').disabled=!fit||!fit.canApply||!c.usable||!c.snapshot.notification||c.snapshot.notification.state!=='normal';
   var rd=s.geometry.rode,dep=view.depth,tide=view.tide;$('fitResize').disabled=!fit||!fit.canApply||c.snapshot.zone.type!=='circle'||!Number.isFinite(rd)||!Number.isFinite(dep)||!tide;
   if($('fitResize').disabled)$('fitResize').checked=false;
   if(active&&s.windOn&&view.project&&s.session){var origin=view.project(c.snapshot.position);$('windRoseG').setAttribute('transform','translate('+origin.x+' '+origin.y+')');out=rose();}roseHTML=setHTML($('windRoseG'),out,roseHTML);
   fitHTML=setHTML($('anchorFitG'),active&&s.fitOn?drawing(view.project,view.ppm,c):'',fitHTML);
   if($('fitReviewDialog').open&&!s.proposal)$('fitReviewDialog').close();
  }
  return {render:render};
 }
 return {mount:mount};
}());
