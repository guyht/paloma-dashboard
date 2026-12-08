import { mount } from 'svelte';
import DepthCard from './DepthCard.svelte';
import { depthHistory, type DepthReading, type DepthHour } from './depth';

const props = $state<{ reading: DepthReading; history: DepthHour[] }>({
  reading: { belowKeel: null, waterline: null, keel: null, bow: null, waterCelsius: null, min1h: null, seconds: null, depthAge: 1, temperatureAge: 1 },
  history: []
});

export function mountDepth(target: HTMLElement) {
  mount(DepthCard, { target, props });
  return {
    update(reading: DepthReading) { props.reading = reading; },
    history(buckets: Parameters<typeof depthHistory>[0], now: number) {
      props.history = depthHistory(buckets, now);
    }
  };
}
