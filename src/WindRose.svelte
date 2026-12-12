<script lang="ts">
  let { direction, speed }: { direction:string; speed:string } = $props();
</script>
<svg viewBox="0 0 144 144" role="img" aria-label={'Wind from ' + direction + ' degrees true'}>
  <title>True wind · {speed} kn · from {direction}°T</title>
  <circle cx="72" cy="72" r="70" fill="currentColor" opacity=".045"/>
  <circle cx="72" cy="72" r="69" stroke="currentColor" opacity=".25" fill="none"/>
  {#each Array(72) as _,i}
    <path d={'M72 4v'+(i%6 ? 4 : 9)} transform={'rotate('+5*i+' 72 72)'} stroke="currentColor" opacity={i%6 ? .36 : .85}/>
  {/each}
  {#each ['N','E','S','W'] as label,i}
    <text x={72+48*Math.sin(i*Math.PI/2)} y={72-48*Math.cos(i*Math.PI/2)}>{label}</text>
  {/each}
  <path d="M72 17L62 2L72 5L82 2Z" transform={'rotate('+direction+' 72 72)'} fill="var(--needle)" stroke="currentColor" stroke-width=".65"/>
  <text x="72" y="69" class="speed">{speed}</text>
  <text x="72" y="87">kn</text>
</svg>
<style>
  svg {display:block; width:100%; --needle:#00877c}
  :global(.night) svg {--needle:#61dece}
  text {text-anchor:middle;dominant-baseline:central;fill:currentColor;font:600 12px monospace}
  .speed {font:700 23px 'Chivo Mono',monospace;letter-spacing:-1px}
</style>
