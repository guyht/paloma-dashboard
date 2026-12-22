export type WatchTone = 'advisory' | 'dragging' | 'blind';

export function playWatchTone(
  context: AudioContext,
  tone: WatchTone,
  elapsedSeconds: number,
) {
  const blindPattern = tone === 'blind' && elapsedSeconds < 120;
  const alarm = tone !== 'advisory';
  const frequency = alarm
    ? 640 + Math.min(8, Math.floor(elapsedSeconds / 30)) * 40
    : 520;
  const offsets = blindPattern ? [0, 0.4] : [0];
  const duration = alarm && !blindPattern ? 1 : 0.17;
  return playNotes(context, offsets, duration, frequency);
}

export function playTrafficTone(context: AudioContext) {
  return playNotes(context, [0, 0.33, 0.66], 0.16, 780);
}

function playNotes(
  context: AudioContext,
  offsets: number[],
  duration: number,
  frequency: number,
) {
  const current = context.currentTime;
  const notes = offsets.map((offset) => {
    const start = current + offset;
    const end = start + duration;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(0.12, start + 0.02);
    envelope.gain.setValueAtTime(0.12, end - 0.03);
    envelope.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(envelope);
    envelope.connect(context.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(end);
    return oscillator;
  });
  return () => {
    if (context.state === 'closed') return;
    for (const note of notes) note.stop();
  };
}
