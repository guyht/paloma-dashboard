<script lang="ts">
  import { Popover } from 'bits-ui';
  import { X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';

  let { title, closeLabel = `Close ${title.toLowerCase()}`, class: variant = '',
    leading, subtitle, actions, children, focusSelected = false, onCloseAutoFocus, onkeydown }: {
    title: string;
    closeLabel?: string;
    class?: string;
    leading?: Snippet;
    subtitle?: string;
    actions?: Snippet;
    children: Snippet;
    focusSelected?: boolean;
    onCloseAutoFocus?: (event: Event) => void;
    onkeydown?: (event: KeyboardEvent) => void;
  } = $props();
  let panel = $state<HTMLElement | null>(null);
  let close = $state<HTMLButtonElement | null>(null);
</script>

<!-- A workspace menu lives below the safety band, not in the chart or dock.
     Do not trap focus: the live safety actions are deliberately still available. -->
<Popover.Portal to="main">
  <Popover.ContentStatic bind:ref={panel} aria-label={title} trapFocus={false}
    class={['helm-menu', variant]} {onCloseAutoFocus} {onkeydown}
    onOpenAutoFocus={event => {
      event.preventDefault();
      const target = (focusSelected && panel?.querySelector<HTMLButtonElement>('[aria-pressed=true]')) || close;
      target?.focus({ preventScroll: true });
      if (target && target !== close) target.scrollIntoView({ block: 'nearest' });
    }}>
    <div class="helm-menu-head bg-(--ink) text-white">
      {@render leading?.()}
      <div class="min-w-0 flex-1">
        <div class="text-base font-bold leading-5 tracking-tight">{title}</div>
        {#if subtitle}<div class="text-xs leading-tight text-[#bdd6da]">{subtitle}</div>{/if}
      </div>
      {@render actions?.()}
      <Popover.Close bind:ref={close} aria-label={closeLabel}
        class="grid place-items-center size-11 shrink-0 rounded-xl border-0 bg-white/10 text-white cursor-pointer"><X size={19} aria-hidden="true"/></Popover.Close>
    </div>
    <div class="helm-menu-scroll">
      <div class="helm-menu-body">
        {@render children()}
      </div>
    </div>
  </Popover.ContentStatic>
</Popover.Portal>