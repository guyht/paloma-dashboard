const dayMonth = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });

export function cursorUTC(instant: number) {
  const iso = new Date(instant).toISOString();
  return { iso, day: dayMonth.format(instant), clock: iso.slice(11, 16) + ' UTC' };
}

/** Keep pointer and wheel gestures on the native range's input path. */
export function attachScrubbing(bar: HTMLElement, range: HTMLInputElement, pause: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  let pointer: number | undefined;
  let clientX = 0;
  let frame: number | undefined;
  let wheel: { position: number; target: number; pixels: number; time: number } | undefined;
  let scrubInput: Event | undefined;

  function reset() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    pointer = undefined;
    wheel = undefined;
  }

  function schedule() {
    if (frame !== undefined) return;
    const id = requestAnimationFrame(() => {
      if (frame !== id) return;
      frame = undefined;
      if (pointer !== undefined) seekPointer();
      else if (wheel) {
        // Back to now and other jumps can change the range without an input event.
        if (range.valueAsNumber !== wheel.position) return reset();
        wheel.target = clamp(wheel.target);
        wheel.position = wheel.target;
        seek(wheel.position);
      }
    });
    frame = id;
  }

  function clamp(hour: number) {
    return Math.max(Number(range.min), Math.min(Number(range.max), hour));
  }

  function seek(next: number) {
    if (next === range.valueAsNumber) return;
    range.valueAsNumber = next;
    scrubInput = new Event('input', { bubbles: true });
    range.dispatchEvent(scrubInput);
    scrubInput = undefined;
  }

  // Keyboard and assistive input take precedence over any outstanding gesture.
  range.addEventListener('input', event => {
    if (event !== scrubInput) reset();
  }, { signal });

  // A native range with step="any" otherwise chooses an arbitrary arrow step.
  range.addEventListener('keydown', event => {
    if (range.step !== 'any') return;
    const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 :
      event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    reset();
    pause();
    seek(clamp(range.valueAsNumber + step));
  }, { signal });

  function seekPointer() {
    const { left, width } = range.getBoundingClientRect();
    // The thumb centre travels between the two inset ends of the track.
    const thumb = 16;
    if (width <= thumb) return;
    const x = (clientX - left - thumb / 2) / (width - thumb);
    const min = Number(range.min);
    const hours = x * (Number(range.max) - min);
    seek(clamp(min + (range.step === 'any' ? hours : Math.round(hours))));
  }

  function drag(event: PointerEvent) {
    if (pointer !== event.pointerId) return;
    clientX = event.clientX;
    schedule();
  }

  range.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || pointer !== undefined) return;
    event.preventDefault();
    reset();
    pause();
    range.focus({ preventScroll: true });
    range.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    drag(event);
  }, { signal });
  range.addEventListener('pointermove', drag, { signal });
  function finish(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    reset();
    if (event.type === 'pointerup') {
      clientX = event.clientX;
      seekPointer();
    }
  }
  range.addEventListener('pointerup', finish, { signal });
  range.addEventListener('pointercancel', finish, { signal });
  range.addEventListener('lostpointercapture', finish, { signal });

  const pixelsPerHour = 48;
  bar.addEventListener('wheel', event => {
    event.stopPropagation();
    if (event.ctrlKey) return; // Leave browser magnification alone.
    event.preventDefault();
    if (pointer !== undefined) return;
    pause();
    const { deltaMode, deltaX, deltaY } = event;
    const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? pixelsPerHour : 1;
    const position = range.valueAsNumber;
    if (!wheel || event.timeStamp - wheel.time > 300 || wheel.position !== position) {
      reset();
      wheel = { position, target: position, pixels: 0, time: event.timeStamp };
    }
    wheel.time = event.timeStamp;
    if (wheel.pixels * delta < 0) wheel.pixels = 0;
    wheel.pixels += delta * unit;
    const continuous = range.step === 'any';
    const hours = continuous ? wheel.pixels / pixelsPerHour : Math.trunc(wheel.pixels / pixelsPerHour);
    wheel.pixels = continuous ? 0 : wheel.pixels % pixelsPerHour;
    if (hours) {
      // Clamp each step so reversing at a boundary works within the same frame.
      wheel.target = clamp(wheel.target + hours);
      schedule();
    }
  }, { passive: false, signal });

  return () => {
    reset();
    controller.abort();
  };
}
