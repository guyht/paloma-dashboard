<script lang="ts">
  import { formatPosition } from './navigation';
  import type { Target } from './traffic';

  let {
    contacts,
    now,
    onclear,
  }: {
    contacts: Target[];
    now: number;
    onclear: () => void;
  } = $props();
</script>

{#if contacts.length}
  <details class="lost-contacts">
    <summary>Lost contacts <span>{contacts.length}</span></summary>
    <ul aria-label="Lost contacts">
      {#each contacts as target (target.id)}
        <li>
          <strong>{target.name}</strong>
          <span>
            Last reported {Math.floor((now - target.time) / 60_000)} min ago
          </span>
          <span>{formatPosition(target.position)}</span>
        </li>
      {/each}
    </ul>
    <button onclick={onclear}>Clear lost contacts</button>
  </details>
{/if}

<style>
  .lost-contacts {
    margin: 8px 0;
    padding-bottom: 6px;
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
    display: grid;
    gap: 2px;
    padding: 5px 8px;
    border-left: 3px dashed #b87c1e;
  }
  li span {
    font-size: 0.78rem;
  }
</style>
