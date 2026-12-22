<script lang="ts">
  let { line, label }: { line: string; label: string } = $props();
</script>

<svg
  class="instrument-trend"
  viewBox="0 0 100 18"
  preserveAspectRatio="none"
  role="img"
  aria-label={label}
>
  <title>{label}</title>
  <path
    d={line}
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    vector-effect="non-scaling-stroke"
  />
</svg>
