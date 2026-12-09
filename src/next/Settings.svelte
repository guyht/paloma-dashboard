<script lang="ts">
  /**
   * Settings as a modal, which is the fix for "settings appears below anchor
   * watch": a dialog is in the top layer, so it can never be tucked under a
   * band that is deliberately always visible.
   */
  import { Dialog } from 'bits-ui';
  import { helm } from './state.svelte';
  import { units, setUnits } from '../lib/units/units.svelte';

  const speeds = [{ id: 'kn', label: 'Knots' }, { id: 'kmh', label: 'km/h' }, { id: 'mps', label: 'm/s' }] as const;
  const depths = [{ id: 'm', label: 'Metres' }, { id: 'ft', label: 'Feet' }] as const;

  let open = $state(false);

  const themes = [
    { id: 'day', label: 'Day' },
    { id: 'night', label: 'Night' }
  ] as const;
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger
    class="inline-flex size-11 items-center justify-center rounded-lg border border-white/15 text-white/85 transition-colors hover:bg-white/10"
    aria-label="Settings"
  >
    <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2"></circle>
      <path d="M12 3v2.4M12 18.6V21M21 12h-2.4M5.4 12H3M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7M18.4 18.4l-1.7-1.7M7.3 7.3 5.6 5.6"></path>
    </svg>
  </Dialog.Trigger>

  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/45" />
    <Dialog.Content
      class="fixed left-1/2 top-1/2 z-50 w-[min(420px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-rule bg-panel p-5 text-ink shadow-2xl"
    >
      <div class="mb-4 flex items-baseline justify-between">
        <Dialog.Title class="text-[13px] font-semibold uppercase tracking-[.14em] text-ink-dim">Settings</Dialog.Title>
        <Dialog.Close class="rounded-lg px-2 py-1 text-[12px] text-ink-dim hover:bg-rule/40" aria-label="Close settings">
          Close
        </Dialog.Close>
      </div>

      <section class="mb-5">
        <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Display</h3>
        <div class="flex gap-1 rounded-xl border border-rule p-1">
          {#each themes as theme (theme.id)}
            <button
              type="button"
              onclick={() => (helm.theme = theme.id)}
              aria-pressed={helm.theme === theme.id}
              class="min-h-11 flex-1 rounded-lg text-[13px] font-medium text-ink-dim transition-colors aria-[pressed=true]:bg-ink aria-[pressed=true]:text-panel"
            >
              {theme.label}
            </button>
          {/each}
        </div>
      </section>

      <section class="mb-5">
        <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Speed</h3>
        <div class="flex gap-1 rounded-xl border border-rule p-1">
          {#each speeds as option (option.id)}
            <button type="button" onclick={() => setUnits({ speed: option.id })}
              aria-pressed={units.speed === option.id}
              class="min-h-11 flex-1 rounded-lg text-[13px] text-ink-dim aria-[pressed=true]:bg-ink aria-[pressed=true]:font-medium aria-[pressed=true]:text-panel">
              {option.label}
            </button>
          {/each}
        </div>
      </section>

      <section class="mb-5">
        <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Depth</h3>
        <div class="flex gap-1 rounded-xl border border-rule p-1">
          {#each depths as option (option.id)}
            <button type="button" onclick={() => setUnits({ depth: option.id })}
              aria-pressed={units.depth === option.id}
              class="min-h-11 flex-1 rounded-lg text-[13px] text-ink-dim aria-[pressed=true]:bg-ink aria-[pressed=true]:font-medium aria-[pressed=true]:text-panel">
              {option.label}
            </button>
          {/each}
        </div>
      </section>

      <section>
        <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Vessel data</h3>
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-[12px]">
          <dt class="text-ink-dim">Signal K</dt>
          <dd>{helm.connected ? 'connected' : 'no data'}</dd>
          <dt class="text-ink-dim">Mode</dt>
          <dd class="uppercase">{helm.mode}</dd>
          <dt class="text-ink-dim">Page</dt>
          <dd class="uppercase">{helm.page}</dd>
        </dl>
      </section>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
