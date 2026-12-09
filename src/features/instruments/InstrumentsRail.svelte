<script lang="ts">
  import { signalk } from '../../lib/signalk/client';
  import WindCard from './cards/WindCard.svelte';
  import DepthCourseCard from './cards/DepthCourseCard.svelte';
  import PowerCard from './cards/PowerCard.svelte';
  import ClimateCard from './cards/ClimateCard.svelte';
  import WaypointCard from './cards/WaypointCard.svelte';

  /** The client owns the snapshot; a revision rune makes its changes visible
   *  to Svelte, which cannot observe a mutated object. */
  let rev = $state(0);
  signalk.subscribe(() => { rev = signalk.revision; });

  const n = (path: string) => { rev; return signalk.num(path); };
</script>

<div class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
  <WindCard
    speed={n('environment.wind.speedTrue')}
    angle={n('environment.wind.angleTrueWater')}
    gust={n('environment.wind.gust')}
    apparent={n('environment.wind.speedApparent')}
    apparentAngle={n('environment.wind.angleApparent')}
  />
  <DepthCourseCard
    depth={n('environment.depth.belowKeel') ?? n('environment.depth.belowTransducer')}
    course={n('navigation.courseOverGroundTrue')}
    sog={n('navigation.speedOverGround')}
    bearingToWaypoint={n('navigation.courseGreatCircle.nextPoint.bearingTrue')}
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
    name={rev >= 0 ? (signalk.get<string>('navigation.courseGreatCircle.activeRoute.name') ?? null) : null}
    distance={n('navigation.courseGreatCircle.nextPoint.distance')}
    bearingTrue={n('navigation.courseGreatCircle.nextPoint.bearingTrue')}
    sog={n('navigation.speedOverGround')}
  />
</div>
