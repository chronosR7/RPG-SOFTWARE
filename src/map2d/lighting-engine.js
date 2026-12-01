const TIME_PALETTES = {
  day: { tint: '#141914', darkness: 0 },
  dusk: { tint: '#8b3f20', darkness: 0.2 },
  night: { tint: '#091429', darkness: 0.55 },
  blackout: { tint: '#02040a', darkness: 0.91 },
};

export class LightingEngine {
  constructor({ canvas }) {
    this.canvas = canvas;
    this.dark = canvas.getContext('2d');
    this.state = {};
    this.fromPalette = TIME_PALETTES.day;
    this.targetPalette = TIME_PALETTES.day;
    this.transitionStarted = 0;
  }

  resize(width, height, ratio) {
    this.dark.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.width = width;
    this.height = height;
    this.draw(this.state);
  }

  setState(state, { immediate = false } = {}) {
    const now = performance.now();
    const nextPalette = TIME_PALETTES[state.timeOfDay] || TIME_PALETTES.day;
    if (nextPalette !== this.targetPalette) {
      this.fromPalette = this.#paletteAt(now);
      this.targetPalette = nextPalette;
      this.transitionStarted = immediate ? now - 850 : now;
    }
    if (immediate) this.transitionStarted = now - 850;
    this.state = state;
    this.draw(state);
  }

  needsAnimation(time) {
    return time - this.transitionStarted < 850 || (this.state.lights || []).some((light) => light.flicker !== false);
  }

  isVisible(x, y, state = this.state) {
    const darkHours = ['night', 'blackout'].includes(state.timeOfDay);
    if (!state.fog && !darkHours) return true;
    return this.#isRevealed(x, y, state) || this.isLit(x, y, state);
  }

  isVisibleMonster(monster, state = this.state) {
    if (!monster.hidden) return this.isVisible(monster.x, monster.y, state);
    return this.#isRevealed(monster.x, monster.y, state) || this.isLit(monster.x, monster.y, state);
  }

  isLit(x, y, state = this.state) {
    const px = x / 100 * (this.width || 0);
    const py = y / 100 * (this.height || 0);
    return (state.lights || []).some((light) => Math.hypot(px - light.x / 100 * this.width, py - light.y / 100 * this.height) <= (light.radius || 3) * this.width / 32);
  }

  #isRevealed(x, y, state) {
    const px = x / 100 * (this.width || 0);
    const py = y / 100 * (this.height || 0);
    let revealed = false;
    for (const stroke of state.visibility || []) {
      if (!this.#pointNearStroke(px, py, stroke)) continue;
      revealed = stroke.mode === 'reveal';
    }
    return revealed;
  }

  #pointNearStroke(x, y, stroke) {
    const points = stroke.points || [];
    if (!points.length) return false;
    const radius = (stroke.radius || 5) / 100 * this.width;
    const pixelPoints = points.map((point) => ({ x: point.x / 100 * this.width, y: point.y / 100 * this.height }));
    if (pixelPoints.length === 1) return Math.hypot(x - pixelPoints[0].x, y - pixelPoints[0].y) <= radius;
    for (let index = 1; index < pixelPoints.length; index += 1) {
      const start = pixelPoints[index - 1];
      const end = pixelPoints[index];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / length));
      if (Math.hypot(x - (start.x + t * dx), y - (start.y + t * dy)) <= radius) return true;
    }
    return false;
  }

  draw(state = this.state, time = 0) {
    if (!this.dark || !this.width || !this.height) return;
    const { dark, width, height } = this;
    dark.clearRect(0, 0, width, height);
    const palette = this.#paletteAt(time || performance.now());
    const hasFog = Boolean(state.fog);
    const fog = (state.visibility || []).slice(-800);
    const hasHideStroke = fog.some((stroke) => stroke.mode === 'hide');
    const darkAlpha = Math.max(palette.darkness, hasFog ? 0.88 : 0);
    if (darkAlpha > 0 || hasHideStroke) {
      dark.fillStyle = palette.tint;
      if (darkAlpha > 0) {
        dark.globalAlpha = darkAlpha;
        dark.fillRect(0, 0, width, height);
      }
      dark.globalAlpha = 1;
      if (hasFog) {
        const haze = dark.createLinearGradient(0, 0, width * 0.8, height);
        haze.addColorStop(0, 'rgba(12,19,29,.22)');
        haze.addColorStop(.48, 'rgba(4,9,17,.08)');
        haze.addColorStop(1, 'rgba(4,9,17,.3)');
        dark.fillStyle = haze;
        dark.fillRect(0, 0, width, height);
      }
      dark.globalCompositeOperation = 'destination-out';
      for (const stroke of fog) {
        this.#drawVisibilityStroke(dark, stroke, width, height, stroke.mode === 'hide' ? 'cover' : 'clear');
      }
      const darkness = Math.max(palette.darkness, hasFog ? 0.88 : 0);
      for (const light of state.lights || []) {
        const point = this.#lightPoint(light, width, height, time);
        const radius = (light.radius || 4) * width / 32;
        if (darkness > 0.7) dark.globalAlpha = 0.82;
        this.#radial(dark, point.x, point.y, radius, 'rgba(0,0,0,1)');
      }
      dark.globalAlpha = 1;
      dark.globalCompositeOperation = 'source-over';
    }

    this.#drawGlow(state, time);
  }

  #drawGlow(state = this.state, time = 0) {
    const glow = this.dark;
    const { width, height } = this;
    if (!width || !height) return;
    glow.globalCompositeOperation = 'screen';
    glow.globalAlpha = 0.74;
    for (const light of state.lights || []) {
      const point = this.#lightPoint(light, width, height, time);
      const radius = point.radius * width / 32;
      const gradient = glow.createRadialGradient(point.x, point.y, radius * 0.04, point.x, point.y, radius);
      const color = light.color || '#ffc66e';
      gradient.addColorStop(0, `${color}99`);
      gradient.addColorStop(.22, `${color}55`);
      gradient.addColorStop(1, `${color}00`);
      glow.fillStyle = gradient;
      glow.beginPath();
      glow.arc(point.x, point.y, radius, 0, Math.PI * 2);
      glow.fill();
    }
    glow.globalAlpha = 1;
    glow.globalCompositeOperation = 'source-over';
  }

  #lightPoint(light, width, height, time) {
    const baseRadius = Number(light.radius) || 4;
    const flicker = light.flicker === false ? 0 : Math.sin(time * 0.009 + (light.phase || 0)) * 1.2 + Math.sin(time * 0.021) * 0.65;
    return { x: light.x / 100 * width, y: light.y / 100 * height, radius: Math.max(baseRadius * .7, baseRadius + flicker) };
  }

  #paletteAt(time) {
    const progress = Math.max(0, Math.min(1, (time - this.transitionStarted) / 850));
    const eased = progress * progress * (3 - 2 * progress);
    const mix = (from, to) => Math.round(from + (to - from) * eased);
    const from = this.fromPalette || TIME_PALETTES.day;
    const to = this.targetPalette || TIME_PALETTES.day;
    const color = (value) => value.match(/[\da-f]{2}/gi).map((part) => Number.parseInt(part, 16));
    const a = color(from.tint);
    const b = color(to.tint);
    const channels = [mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2])];
    const tint = `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    return { tint, darkness: mix(from.darkness * 255, to.darkness * 255) / 255 };
  }

  #radial(context, x, y, radius, innerColor) {
    const gradient = context.createRadialGradient(x, y, radius * .08, x, y, radius);
    gradient.addColorStop(0, innerColor);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.globalAlpha = 1;
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  #drawVisibilityStroke(context, stroke, width, height, operation) {
    const points = stroke.points || [];
    if (!points.length) return;
    const radius = Math.max(8, (stroke.radius || 5) / 100 * width);
    if (operation === 'cover') {
      context.globalCompositeOperation = 'source-over';
      context.fillStyle = 'rgba(0,0,0,.92)';
    }
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = radius * 2;
    context.beginPath();
    points.forEach((point, index) => {
      const x = point.x / 100 * width;
      const y = point.y / 100 * height;
      if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
    });
    if (points.length === 1) context.lineTo(points[0].x / 100 * width + .01, points[0].y / 100 * height + .01);
    context.stroke();
    if (operation === 'cover') context.globalCompositeOperation = 'destination-out';
  }

}
