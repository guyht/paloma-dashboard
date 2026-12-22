<script lang="ts">
  import PanelHeading, { sheet } from './PanelHeading.svelte';
  import { NotebookPen as SheetIcon } from '@lucide/svelte';
  import { resourceId } from './resource-id';
  import { onDestroy } from 'svelte';
  import type { ChartNotes, ChartNote } from './chart-notes.svelte';
  import type { Point } from './traffic';
  let {
    notes,
    editing = $bindable(false),
    selected = $bindable(),
    onpickrequest,
    onfocus,
  }: {
    notes: ChartNotes;
    selected: string;
    editing: boolean;
    onpickrequest: (fn?: (p: Point) => void) => void;
    onfocus: (p?: Point) => void;
  } = $props();
  const note = $derived(notes.entries.find((n) => n.id === selected));
  let picking = $state(false),
    confirming = $state(false);
  let title = $state(''),
    body = $state(''),
    position = $state.raw<Point>(),
    original = $state.raw<ChartNote>(),
    message = $state('');
  onDestroy(() => {
    editing = false;
  });
  function edit(current?: ChartNote) {
    original = current;
    title = current?.title ?? '';
    body = current?.text ?? '';
    position = current?.position;
    editing = true;
    picking = !current;
    confirming = false;
    message = '';
  }
  export function createAt(point: Point) { edit(); position = point; picking = false; }
  $effect(() => {
    onpickrequest(
      editing && picking
        ? (p) => {
            position = p;
            picking = false;
          }
        : undefined,
    );
    return () => onpickrequest(undefined);
  });
  $effect(() => {
    onfocus(editing ? position : note?.position);
    return () => onfocus(undefined);
  });
  let busy = $state(false);
  async function commit(remove = false) {
    if (busy) return;
    busy = true;
    try {
      if (remove) {
        if (!confirming || !original) return;
        await notes.change(original, undefined);
        selected = '';
      } else {
        if (!position || !title.trim()) return;
        const id = original?.id ?? resourceId();
        await notes.change(original, {
          id,
          title: title.trim(),
          text: body.trim(),
          position,
        });
        selected = id;
      }
      editing = false;
      confirming = false;
      message = remove ? 'Note deleted' : 'Note saved';
    } catch (e) {
      message = e instanceof Error ? e.message : 'Unable to update local notes';
    } finally {
      busy = false;
    }
  }
</script>

<aside class={[sheet, 'plan-panel waypoint-panel']} aria-label="Chart notes">
  <PanelHeading title="Chart notes" icon={SheetIcon}>
    {#if !editing}<button class="primary" onclick={() => edit()}>New note</button>{/if}
  </PanelHeading>
  <p>Saved on this device</p>
  {#if notes.unavailable}<p role="status">Local storage unavailable</p>{/if}
  {#if editing}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <fieldset disabled={busy}>
        <label>Title<input required bind:value={title} /></label>
        <label>Note text<textarea rows="3" bind:value={body}></textarea></label>
        {#if position}<p>
            {position[1].toFixed(5)}° latitude · {position[0].toFixed(5)}°
            longitude
          </p>{/if}
        {#if picking}<p>Tap the chart to place the note.</p>{:else}<button
            type="button"
            onclick={() => (picking = true)}
          >
            Move on chart
          </button>{/if}
        <div class="plan-actions">
          <button
            type="submit"
            disabled={!position || !title.trim() || picking}
          >
            Save note
          </button>
          <button
            type="button"
            onclick={() => {
              editing = false;
              message = '';
            }}
          >
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  {:else}
    {#if notes.entries.length}
      <label>
        Saved notes<select
          bind:value={selected}
          onchange={() => {
            confirming = false;
            message = '';
          }}
        >
          <option value="">Choose a note</option>
          {#each notes.entries as n}<option value={n.id}>
              {n.title}
            </option>{/each}
        </select>
      </label>
    {:else}<p>No saved chart notes.</p>{/if}
    {#if note}
      <h2>{note.title}</h2>
      <p class="waypoint-notes">{note.text}</p>
      <p>
        {note.position[1].toFixed(5)}° latitude · {note.position[0].toFixed(5)}°
        longitude
      </p>
      <div class="plan-actions">
        {#if confirming && original?.id === note.id}<button
            disabled={busy}
            onclick={() => commit(true)}
          >
            Confirm delete
          </button><button onclick={() => (confirming = false)}>Cancel</button>
        {:else}<button onclick={() => edit(note)}>Edit note</button><button
            onclick={() => {
              original = note;
              confirming = true;
            }}
          >
            Delete note
          </button>{/if}
      </div>
    {/if}
  {/if}
  <p role="status">{message}</p>
</aside>
