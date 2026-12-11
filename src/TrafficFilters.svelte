<script lang="ts">
  import { trafficRanges, type TrafficFilterSettings } from './traffic-filters';

  let {
    filters,
    onfilters,
    shown,
    received,
  }: {
    filters: TrafficFilterSettings;
    onfilters: (filters: TrafficFilterSettings) => void;
    shown: number;
    received: number;
  } = $props();
</script>

<details class="traffic-filters">
  <summary>Filters <span>{shown} of {received} contacts</span></summary>
  <div class="traffic-filter-options">
    <label>
      Range limit
      <select
        value={filters.range}
        onchange={(event) => {
          const range = trafficRanges.find(
            (value) => value === Number(event.currentTarget.value),
          );
          if (range !== undefined) onfilters({ ...filters, range });
        }}
      >
        {#each trafficRanges as range}
          <option value={range}>{range ? `${range} nm` : 'All ranges'}</option>
        {/each}
      </select>
    </label>
    <label>
      <input
        type="checkbox"
        checked={filters.movingOnly}
        onchange={(event) =>
          onfilters({ ...filters, movingOnly: event.currentTarget.checked })}
      />Moving only
    </label>
    <label>
      <input
        type="checkbox"
        checked={filters.threatsOnly}
        onchange={(event) =>
          onfilters({ ...filters, threatsOnly: event.currentTarget.checked })}
      />Threats only
    </label>
  </div>
</details>

<style>
  .traffic-filters {
    margin: 4px 0 8px;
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
    font-size: 0.8rem;
    font-weight: 400;
  }
  .traffic-filter-options {
    display: grid;
    padding: 0 0 8px;
  }
  label {
    display: flex;
    gap: 8px;
    min-height: 44px;
    align-items: center;
  }
  select {
    margin-left: auto;
    min-height: 40px;
  }
  input {
    width: 18px;
    height: 18px;
    accent-color: #2f746d;
  }
</style>
