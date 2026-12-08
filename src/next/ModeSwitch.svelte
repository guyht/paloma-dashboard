<script lang="ts">
import { ToggleGroup } from 'bits-ui';
import { cn } from '../lib/utils';

type Mode = 'plan' | 'sail' | 'anchor';

let {
  value = $bindable('sail' as Mode),
  onchange
}: { value?: Mode; onchange?: (mode: Mode) => void } = $props();

const item = cn(
  'inline-flex h-9 min-w-11 items-center justify-center rounded-lg px-3',
  'text-[13px] font-medium text-chrome-ink/55 transition-colors',
  'hover:text-chrome-ink/90',
  'data-[state=on]:bg-white data-[state=on]:text-chrome data-[state=on]:font-semibold',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
);

$effect(() => { onchange?.(value); });
</script>

<ToggleGroup.Root
  type="single"
  bind:value
  class="flex items-center gap-1 rounded-xl border border-white/20 bg-white/5 p-1"
  aria-label="Helm mode"
>
  <ToggleGroup.Item value="plan" class={item}>Plan</ToggleGroup.Item>
  <ToggleGroup.Item value="sail" class={item}>Sail</ToggleGroup.Item>
  <ToggleGroup.Item value="anchor" class={item}>Anchor</ToggleGroup.Item>
</ToggleGroup.Root>
