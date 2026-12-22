<script lang="ts">
  import { updateTrip, type RecordPoint } from './records';
  let {
    rows,
    onupdated,
    canPlan,
    planLabel,
    onplan,
  }: {
    rows: RecordPoint[];
    onupdated: () => Promise<void>;
    canPlan: boolean;
    planLabel: string;
    onplan: () => void;
  } = $props();
  let action = $state<'rename' | 'delete'>(),
    original = $state.raw<RecordPoint[]>([]),
    name = $state(''),
    status = $state(''),
    busy = $state(false);
  function begin(next: typeof action) {
    original = rows;
    name = rows.at(-1)?.trackName ?? '';
    status = '';
    action = next;
  }
  async function save() {
    if (!action || busy) return;
    busy = true;
    try {
      await updateTrip(original, action === 'rename' ? name : null);
      await onupdated();
      status = action === 'rename' ? 'Track renamed' : 'Track deleted';
      action = undefined;
    } catch (e) {
      status = e instanceof Error ? e.message : 'Unable to update the track';
    } finally {
      busy = false;
    }
  }
</script>

{#if action}
  <form
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <fieldset disabled={busy}>
      {#if action === 'rename'}<label>
          Track name<input required maxlength="100" bind:value={name} />
        </label>
      {:else}<p>
          Delete {original.length} recorded {original.length === 1
            ? 'fix'
            : 'fixes'} from this device?
        </p>{/if}
      <div class="plan-actions">
        <button type="submit" disabled={action === 'rename' && !name.trim()}>
          {action === 'rename' ? 'Save name' : 'Confirm delete'}
        </button>
        <button type="button" onclick={() => begin(undefined)}>Cancel</button>
      </div>
    </fieldset>
  </form>
{:else}
  <div class="plan-actions">
    <button disabled={!canPlan} onclick={onplan}>{planLabel}</button>
    <button onclick={() => begin('rename')}>Rename track</button>
    <button onclick={() => begin('delete')}>Delete track</button>
  </div>
{/if}
{#if status}<p role="status">{status}</p>{/if}
