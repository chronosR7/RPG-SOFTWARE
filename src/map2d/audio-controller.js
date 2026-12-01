export class AudioController {
  constructor() {
    this.context = null;
    this.master = null;
    this.ambient = null;
    this.effects = null;
    this.loops = new Map();
    this.buffers = new Map();
    this.volumes = { master: .7, ambience: .32, effects: .65 };
  }

  async enable() {
    if (!this.context) this.#createGraph();
    await this.context.resume();
  }

  #createGraph() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Web Audio is unavailable in this browser.');
    this.context = new AudioContextClass();
    this.master = this.context.createGain();
    this.ambient = this.context.createGain();
    this.effects = this.context.createGain();
    this.ambient.connect(this.master);
    this.effects.connect(this.master);
    this.master.connect(this.context.destination);
    this.setVolumes(this.volumes);
  }

  setVolumes(values) {
    this.volumes = { ...this.volumes, ...values };
    if (!this.context) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, now, .04);
    this.ambient.gain.setTargetAtTime(this.volumes.ambience, now, .04);
    this.effects.gain.setTargetAtTime(this.volumes.effects, now, .04);
  }

  setScene({ weather = 'none', firesOut = [], ambience = true, timeOfDay = 'day', weatherIntensity = .55 } = {}) {
    if (!this.context || this.context.state === 'closed') return;
    const activeFires = firesOut.length < 10;
    this.#setLoop('rain', weather === 'rain' && ambience, .13 * weatherIntensity, 500, 4200);
    this.#setLoop('wind', ambience && (weather === 'fog' || ['night', 'blackout'].includes(timeOfDay)), .13, 70, 380);
    this.#setLoop('fire', ambience && activeFires, .09, 90, 800);
  }

  #noise() {
    if (this.buffers.has('brown')) return this.buffers.get('brown');
    const context = this.context;
    const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < samples.length; i += 1) {
      brown = (brown + .02 * (Math.random() * 2 - 1)) / 1.02;
      samples[i] = brown * 4;
    }
    this.buffers.set('brown', buffer);
    return buffer;
  }

  #setLoop(name, enabled, level, low, high) {
    const current = this.loops.get(name);
    const now = this.context.currentTime;
    if (!enabled) {
      if (current) {
        current.gain.gain.setTargetAtTime(0, now, .15);
        current.source.stop(now + .7);
        this.loops.delete(name);
      }
      return;
    }
    if (current) {
      current.gain.gain.setTargetAtTime(level, now, .3);
      return;
    }
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.#noise();
    source.loop = true;
    filter.type = name === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = (low + high) / 2;
    filter.Q.value = name === 'rain' ? .4 : .65;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.ambient);
    source.start();
    gain.gain.setTargetAtTime(level, now, .35);
    this.loops.set(name, { source, filter, gain });
  }

  play(effect, { pan: spatialPan } = {}) {
    if (!this.context || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    if (effect === 'clash') {
      const scrape = this.context.createBufferSource();
      const scrapeBuffer = this.context.createBuffer(1, Math.floor(this.context.sampleRate * .12), this.context.sampleRate);
      const scrapeData = scrapeBuffer.getChannelData(0);
      for (let i = 0; i < scrapeData.length; i += 1) scrapeData[i] = (Math.random() * 2 - 1) * (1 - i / scrapeData.length);
      const scrapeFilter = this.context.createBiquadFilter();
      const scrapeGain = this.context.createGain();
      scrape.buffer = scrapeBuffer;
      scrapeFilter.type = 'highpass';
      scrapeFilter.frequency.value = 2200;
      scrapeGain.gain.setValueAtTime(.2, now);
      scrapeGain.gain.exponentialRampToValueAtTime(.001, now + .13);
      scrape.connect(scrapeFilter).connect(scrapeGain).connect(this.effects);
      scrape.start(now);
      [730, 1110, 1780].forEach((frequency, index) => {
        const oscillator = this.context.createOscillator();
        const envelope = this.context.createGain();
        oscillator.type = index === 0 ? 'triangle' : 'sine';
        oscillator.frequency.setValueAtTime(frequency, now);
        oscillator.frequency.exponentialRampToValueAtTime(frequency * .72, now + .52);
        envelope.gain.setValueAtTime(.001, now);
        envelope.gain.linearRampToValueAtTime(index === 0 ? .12 : .055, now + .008);
        envelope.gain.exponentialRampToValueAtTime(.001, now + .62 + index * .08);
        oscillator.connect(envelope).connect(this.effects);
        oscillator.start(now);
        oscillator.stop(now + .72 + index * .08);
      });
      return;
    }
    if (effect === 'thunder' || effect === 'blast') {
      const noise = this.context.createBufferSource();
      const buffer = this.context.createBuffer(1, Math.floor(this.context.sampleRate * (effect === 'thunder' ? 1.4 : .55)), this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** (effect === 'thunder' ? .35 : 1.5);
      const filter = this.context.createBiquadFilter();
      const envelope = this.context.createGain();
      filter.type = 'lowpass';
      filter.frequency.value = effect === 'thunder' ? 180 : 820;
      envelope.gain.setValueAtTime(effect === 'thunder' ? .36 : .5, now);
      envelope.gain.exponentialRampToValueAtTime(.001, now + buffer.duration);
      noise.buffer = buffer;
      noise.connect(filter).connect(envelope).connect(this.effects);
      noise.start(now);
      return;
    }
    const notes = effect === 'spell' ? [520, 760, 1040] : effect === 'ping' ? [920, 1240] : [120, 260];
    notes.forEach((frequency, index) => {
      const oscillator = this.context.createOscillator();
      const envelope = this.context.createGain();
      const pan = this.context.createStereoPanner();
      oscillator.type = effect === 'spell' ? 'sine' : 'triangle';
      oscillator.frequency.setValueAtTime(frequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * (effect === 'blast' ? .45 : 1.35), now + .23 + index * .03);
      envelope.gain.setValueAtTime(.001, now);
      envelope.gain.linearRampToValueAtTime(effect === 'ping' ? .07 : .045, now + .025);
      envelope.gain.exponentialRampToValueAtTime(.001, now + .38 + index * .04);
      pan.pan.value = Number.isFinite(spatialPan) ? Math.max(-1, Math.min(1, spatialPan)) : (Math.random() - .5) * .65;
      oscillator.connect(envelope).connect(pan).connect(this.effects);
      oscillator.start(now);
      oscillator.stop(now + .44 + index * .04);
    });
  }

  close() {
    this.loops.forEach(({ source }) => { try { source.stop(); } catch { /* already stopped */ } });
    this.loops.clear();
    this.context?.close();
    this.context = null;
  }
}
