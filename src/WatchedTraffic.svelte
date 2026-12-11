<script lang="ts">
  import { Star } from '@lucide/svelte';
  import type { TrafficContact, Target } from './traffic';
  import type { WatchedContact } from './watched-traffic';

  let {
    watched,
    contacts,
    lost,
    onselect,
    onremove,
  }: {
    watched: WatchedContact[];
    contacts: TrafficContact[];
    lost: Target[];
    onselect: (id: string) => void;
    onremove: (entry: WatchedContact) => void;
  } = $props();
  const rows = $derived(
    watched.map((entry) => {
      const contact = contacts.find((row) => row.target.id === entry.id);
      const lostContact = lost.find((report) => report.id === entry.id);
      return {
        entry,
        name: contact?.target.name ?? lostContact?.name ?? entry.name,
        state:
          contact?.motion ?? (lostContact ? 'Lost fix' : 'Awaiting report'),
        canSelect: Boolean(contact),
      };
    }),
  );
</script>

{#if rows.length}
  <details>
    <summary>Watched contacts <span>{rows.length}</span></summary>
    <ul aria-label="Watched contacts">
      {#each rows as { entry, name, state, canSelect } (entry.id)}
        <li>
          <div>
            {#if canSelect}
              <button onclick={() => onselect(entry.id)}>{name}</button>
            {:else}<strong>{name}</strong>{/if}
            <span>{state}</span>
          </div>
          <button
            aria-label={'Stop watching ' + name}
            onclick={() => onremove(entry)}
          >
            <Star size={20} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  </details>
{/if}

<style>
  details {
    margin: 8px 0;
    border-block: 1px solid #78939860;
  }
  summary {
    min-height: 44px;
    padding: 11px 0;
    font-weight: 650;
    cursor: pointer;
  }
  summary span {
    float: right;
  }
  ul {
    display: grid;
    gap: 8px;
    padding: 0;
    margin: 0 0 8px;
    list-style: none;
  }
  li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  li div {
    display: grid;
    gap: 4px;
  }
  li span {
    font-size: 0.78rem;
  }
  button {
    min-width: 44px;
    min-height: 44px;
  }
</style>
