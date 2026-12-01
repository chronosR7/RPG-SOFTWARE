import { ParticlePool } from './particle-pool.js';

const FIRE_SITES = [
  [12, 13], [27, 26], [39, 32], [53, 29], [86, 16],
  [91, 34], [17, 50], [47, 56], [80, 54], [94, 72],
];

export class WeatherSystem {
  constructor({ canvas, onFrame }) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.onFrame = onFrame;
    this.pool = new ParticlePool(720);
    this.state = {};
    this.width = 0;
    this.height = 0;
    this.frame = 0;
    this.last = 0;
    this.spawnClock = 0;
    this.rainClock = 0;
    this.activityUntil = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  resize(width, height, ratio) {
    this.width = width;
    this.height = height;
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.draw(0);
  }

  setState(state) {
    this.state = state;
    if (this.active()) this.start(); else this.stop();
  }

  active() {
    return (this.state.weather && this.state.weather !== 'none') || (this.state.firesOut?.length || 0) < FIRE_SITES.length
      || (this.state.lights?.length || 0) > 0 || (this.state.templates?.length || 0) > 0 || performance.now() < this.activityUntil;
  }

  wake(duration = 1800) {
    this.activityUntil = Math.max(this.activityUntil, performance.now() + duration);
    this.start();
  }

  start() {
    if (this.reducedMotion || this.frame) return;
    this.last = 0;
    this.frame = requestAnimationFrame((time) => this.#tick(time));
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pool.items.length = 0;
    this.draw(0);
  }

  #tick(time) {
    const delta = Math.min(.05, this.last ? (time - this.last) / 1000 : 0);
    this.last = time;
    this.spawnClock += delta;
    this.#emit(delta);
    this.pool.update(delta);
    this.draw(time);
    this.onFrame?.(time);
    if (!this.active()) { this.stop(); return; }
    this.frame = requestAnimationFrame((next) => this.#tick(next));
  }

  #emit(delta) {
    const intensity = Math.max(.1, Math.min(1, this.state.weatherIntensity ?? .55));
    if (this.state.weather === 'rain') {
      this.rainClock += 170 * intensity * delta;
      while (this.rainClock >= 1) {
        this.rainClock -= 1;
        this.pool.emit({ kind: 'rain', x: Math.random() * this.width, y: -10, vx: (this.state.wind ?? .12) * 340, vy: 520 + Math.random() * 220, life: 1.2, radius: 8 + Math.random() * 11, alpha: .18 + Math.random() * .3 });
      }
    } else this.rainClock = 0;
    if (this.state.weather === 'rain' && this.spawnClock > .55) {
      this.spawnClock = 0;
      for (let i = 0; i < 9 * intensity; i += 1) this.pool.emit({ kind: 'splash', x: Math.random() * this.width, y: Math.random() * this.height, vx: (Math.random() - .5) * 18, vy: -15 - Math.random() * 24, gravity: 65, life: .35, radius: 1 + Math.random() * 2, alpha: .34 });
    }
    if (this.spawnClock > .07) {
      this.spawnClock = 0;
      const wind = this.state.wind ?? .12;
      FIRE_SITES.forEach(([x, y], index) => {
        if ((this.state.firesOut || []).includes(`fire-${['northwest','west','center-west','center','northeast','east','southwest','south-center','south-east','river-east'][index]}`)) return;
        if (Math.random() < .65) this.pool.emit({ kind: 'ember', x: x / 100 * this.width + (Math.random() - .5) * 14, y: y / 100 * this.height, vx: wind * 42 + (Math.random() - .5) * 18, vy: -20 - Math.random() * 36, life: .8 + Math.random() * 1.4, radius: 1 + Math.random() * 2.2, alpha: .45 + Math.random() * .45, color: Math.random() > .4 ? '#ffbd55' : '#f76532' });
        if (Math.random() < .18) this.pool.emit({ kind: 'smoke', x: x / 100 * this.width + (Math.random() - .5) * 9, y: y / 100 * this.height - 4, vx: wind * 30 + (Math.random() - .5) * 8, vy: -8 - Math.random() * 10, life: 2.2 + Math.random() * 2, radius: 4 + Math.random() * 7, alpha: .13 });
      });
    }
  }

  draw(time) {
    const context = this.context;
    if (!context || !this.width || !this.height) return;
    const intensity = Math.max(.1, Math.min(1, this.state.weatherIntensity ?? .55));
    context.clearRect(0, 0, this.width, this.height);
    if (this.state.weather === 'fog') {
      context.save();
      context.globalCompositeOperation = 'screen';
      context.globalAlpha = intensity;
      for (let index = 0; index < 5; index += 1) {
        const phase = time * .000012 + index * 1.7;
        const x = (Math.sin(phase) * .36 + .5) * this.width;
        const y = (Math.cos(phase * .8) * .25 + .5) * this.height;
        const radius = this.width * (.19 + (index % 2) * .08);
        const mist = context.createRadialGradient(x, y, 0, x, y, radius);
        mist.addColorStop(0, 'rgba(204,214,202,.075)');
        mist.addColorStop(.55, 'rgba(177,191,182,.052)');
        mist.addColorStop(1, 'rgba(177,191,182,0)');
        context.fillStyle = mist;
        context.fillRect(0, 0, this.width, this.height);
      }
      context.restore();
    }
    if (this.state.weather === 'rain') {
      const gradient = context.createLinearGradient(0, 0, 0, this.height);
      gradient.addColorStop(0, 'rgba(18,37,52,.08)');
      gradient.addColorStop(1, `rgba(17,39,51,${.08 + intensity * .2})`);
      context.fillStyle = gradient;
      context.fillRect(0, 0, this.width, this.height);
    }
    for (const particle of this.pool.items) {
      const fade = Math.max(0, 1 - particle.age / particle.life);
      context.globalAlpha = particle.alpha * fade;
      if (particle.kind === 'rain') {
        context.strokeStyle = '#cde5ef';
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(particle.x, particle.y);
        context.lineTo(particle.x - particle.vx * .018, particle.y - particle.radius);
        context.stroke();
      } else if (particle.kind === 'splash') {
        context.strokeStyle = '#9cd5e8';
        context.beginPath();
        context.arc(particle.x, particle.y, particle.radius * (1 + particle.age), Math.PI, Math.PI * 2);
        context.stroke();
      } else {
        context.fillStyle = particle.kind === 'smoke' ? '#6e6d65' : particle.color;
        context.shadowColor = particle.kind === 'smoke' ? 'transparent' : particle.color;
        context.shadowBlur = particle.kind === 'smoke' ? 0 : 8;
        context.beginPath();
        context.arc(particle.x, particle.y, particle.radius * (particle.kind === 'smoke' ? 1 + particle.age * .45 : 1), 0, Math.PI * 2);
        context.fill();
        context.shadowBlur = 0;
      }
    }
    context.globalAlpha = 1;
  }
}
