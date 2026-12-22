export class BrowserAudio {
  context = $state.raw<AudioContext>();
  running = $state(false);
  unavailable = $state(false);

  disable = () => {
    const previous = this.context;
    this.context = undefined;
    this.running = false;
    if (previous && previous.state !== 'closed') {
      previous.onstatechange = null;
      void previous.close().catch(() => {});
    }
  };

  resume = async () => {
    const context = this.context;
    if (!context) return;
    try {
      await context.resume();
      if (this.context === context) this.running = context.state === 'running';
    } catch {
      if (this.context !== context) return;
      this.disable();
      this.unavailable = true;
    }
  };

  toggle = () => {
    if (this.context) {
      this.disable();
      return;
    }
    try {
      const context = new AudioContext();
      this.context = context;
      this.unavailable = false;
      context.onstatechange = () => {
        if (this.context === context)
          this.running = context.state === 'running';
      };
      void this.resume();
    } catch {
      this.unavailable = true;
    }
  };
}
