<script lang="ts">
  import { Play, Pause, History, CloudSun } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import { weatherTime } from './weather';
  let {session,now,lightning=false,close}: {
    session: ChartSession; now: number; lightning?: boolean; close:()=>void;
  }=$props();
  const name=$derived(lightning?'Lightning':'Radar');
  const times=$derived(lightning ? session.lightningScans : session.scans.map(s=>s.time));
  const last=$derived(times.length-1);
  const index=$derived(lightning ? times.indexOf(session.lightningScan ?? -1) : session.scanIndex);
  let playing=$state(false);
  function seek(i:number, play=false){
    playing=play;
    if(lightning) session.lightningCursor=i===last?undefined:times[i];
    else session.scanIndex=i;
  }
  $effect(()=>{
    if(!playing || last<1 || index<0)return;
    const next=(index+1)%times.length;
    const timer=setTimeout(()=>seek(next,true),next===0?1300:700);
    return ()=>clearTimeout(timer);
  });
</script>
<section class="time-axis radar-axis flex! items-center gap-1 p-1! bg-(--ink)! text-white! [&_button]:size-11! [&_button]:rounded-xl! [&_button]:text-white! [&_button]:bg-white/10! [&_button]:border-0! [&_button]:grid! [&_button]:place-items-center! [&_button:disabled]:opacity-50" aria-label={name+' history'}>
  <button aria-label={(playing?'Pause ':'Play ')+name.toLowerCase()} disabled={last<1} onclick={()=>playing=!playing}>
    {#if playing}<Pause size={19}/>{:else}<Play size={19}/>{/if}
  </button>
  <div class="relative flex-1 min-w-0 h-11">
    <span class="absolute left-0 inset-x-0 top-0 text-xs font-semibold truncate pointer-events-none">{index<0?'Scan expired':(index===last?'Latest':'Past scan')+' · '+Math.max(0,Math.floor((now-times[index])/60000))+' min ago'}</span>
    <input class="absolute inset-0 m-0! h-11! w-full! pt-3! bg-transparent! accent-(--mint) border-0!" type="range" min="0" max={last} value={Math.max(0,index)} disabled={last<1}
      aria-label={name+' scan'} aria-valuetext={weatherTime(times[index])??'Expired'} onpointerdown={()=>playing=false} oninput={e=>seek(e.currentTarget.valueAsNumber)}/>
  </div>
  <button title="Latest" aria-label="Latest" disabled={index===last&&!playing} onclick={()=>seek(last)}><History size={19}/></button>
  <button title="Return to forecast" aria-label="Forecast" onclick={close}><CloudSun size={20}/></button>
</section>
