<script lang="ts">
  /** A rail card: one label row, one hero numeral, optional unit and footer. */
  import type { Snippet } from 'svelte';
  import { cn } from '../../lib/utils';

  let {
    label,
    value,
    unit,
    sub,
    tone = 'normal',
    children,
    class: klass
  }: {
    label: string;
    value?: string;
    unit?: string;
    sub?: string;
    tone?: 'normal' | 'warn' | 'danger';
    children?: Snippet;
    class?: string;
  } = $props();

  const toneClass = {
    normal: 'text-ink',
    warn: 'text-warn',
    danger: 'text-danger'
  } as const;
</script>

<article class={cn('flex flex-col gap-1 rounded-xl border border-rule bg-panel px-3 py-2', klass)}>
  <header class="flex items-baseline justify-between">
    <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">{label}</span>
    {#if sub}<span class="font-mono text-[10px] text-ink-dim">{sub}</span>{/if}
  </header>

  {#if value !== undefined}
    <div class="flex items-baseline gap-1.5">
      <!-- An em dash at 40 px reads as a solid bar, so an unknown value drops
           to a muted weight instead of shouting that it has no data. -->
      <span class={cn(
        'font-mono font-medium leading-none tabular-nums tracking-tight',
        value === '—' ? 'text-[26px] text-ink-dim/70' : 'text-[40px]',
        toneClass[tone]
      )}>
        {value}
      </span>
      {#if unit}<span class="font-mono text-[13px] font-medium text-ink-dim">{unit}</span>{/if}
    </div>
  {/if}

  {@render children?.()}
</article>
