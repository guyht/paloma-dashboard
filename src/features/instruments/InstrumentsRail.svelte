<script lang="ts">
  import { signalk } from '../../lib/signalk/client';
  import WindCard from './cards/WindCard.svelte';
  import DepthCourseCard from './cards/DepthCourseCard.svelte';
  import PowerCard from './cards/PowerCard.svelte';
  import ClimateCard from './cards/ClimateCard.svelte';
  import WaypointCard from './cards/WaypointCard.svelte';

  /** Snapshot mirrored into a rune so cards re-render on every delta. */
  let snap = $state<Record<string, unknown>>({});
  signalk.subscribe((s) => { snap = s; });

  const n = (path: string) => signalk.num(path);
</script>

<div class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
  <WindCard
    speed={n('environment.wind.speedTrue')}
    angle={n('environment.wind.angleTrueWater')}
  />
  <DepthCourseCard
    depth={n('environment.depth.belowKeel') ?? n('environment.depth.belowTransducer')}
    course={n('navigation.courseOverGroundTrue')}
    sog={n('navigation.speedOverGround')}
  />
  <PowerCard
    soc={n('electrical.batteries.house.capacity.stateOfCharge')}
    volts={n('electrical.batteries.house.voltage')}
    amps={n('electrical.batteries.house.current')}
  />
  <ClimateCard
    air={n('environment.outside.temperature')}
    water={n('environment.water.temperature')}
    humidity={n('environment.outside.humidity')}
  />
  <WaypointCard
    name={signalk.get<string>('navigation.courseGreatCircle.activeRoute.name') ?? null}
    distance={n('navigation.courseGreatCircle.nextPoint.distance')}
    bearingTrue={n('navigation.courseGreatCircle.nextPoint.bearingTrue')}
  />
</div>
