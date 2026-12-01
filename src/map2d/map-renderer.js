import { LightingEngine } from './lighting-engine.js';
import { WeatherSystem } from './weather-system.js';

const GRID_COLUMNS = 32;
const GRID_ROWS = 23;
const TEMPLATE_COLORS = { fire: '#ff754a', ice: '#76d8f3', arcane: '#c69bff', healing: '#91e2a2' };
const listSignature = (items = []) => `${items.length}:${items[0]?.id || ''}:${items.at(-1)?.id || ''}`;
function stateSignatures(state) {
  const lights = (state.lights || []).map(({ id, x, y, radius, color, kind }) => [id, x, y, radius, color, kind]);
  const monsters = (state.monsters || []).map(({ id, x, y, hidden, label }) => [id, x, y, hidden, label]);
  return {
    ground: `${listSignature(state.effects)}|${listSignature(state.rubble)}|${listSignature(state.templates)}|${JSON.stringify(lights)}`,
    tokens: `${JSON.stringify(Object.entries(state.tokens || {}))}|${JSON.stringify(monsters)}`,
    lighting: `${state.fog}|${state.timeOfDay}|${listSignature(state.visibility)}|${JSON.stringify(lights)}`,
    weather: `${state.weather}|${state.weatherIntensity}|${state.wind}|${(state.firesOut || []).join(',')}|${(state.lights || []).length}|${(state.templates || []).length}`,
  };
}

export class MapCanvasEngine {
  constructor({ viewport, world, image, pins, onSound }) {
    this.viewport = viewport;
    this.world = world;
    this.image = image;
    this.pins = pins;
    this.onSound = onSound;
    this.canvases = Object.fromEntries([...world.querySelectorAll('canvas[data-map-layer]')].map((canvas) => [canvas.dataset.mapLayer, canvas]));
    this.contexts = Object.fromEntries(Object.entries(this.canvases).map(([name, canvas]) => [name, canvas.getContext('2d', { alpha: true })]));
    this.state = { firesOut: [], rubble: [], tokens: {}, monsters: [], lights: [], visibility: [], templates: [], effects: [], fog: false, weather: 'none', timeOfDay: 'day', grid: true };
    this.signatures = stateSignatures(this.state);
    this.tool = 'none';
    this.preview = null;
    this.pings = [];
    this.width = 0;
    this.height = 0;
    this.ratio = 1;
    this.master = document.body.dataset.character === 'mestre';
    this.lighting = new LightingEngine({ canvas: this.canvases.lighting });
    this.weather = new WeatherSystem({ canvas: this.canvases.weather, onFrame: (time) => this.#animate(time) });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(viewport);
    this.resizeObserver.observe(world);
    this.image.addEventListener('load', () => this.drawBase(), { once: true });
    this.resize();
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.weather.stop();
  }

  resize() {
    const width = this.world.clientWidth;
    const height = this.world.clientHeight;
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    const deviceRatio = window.devicePixelRatio || 1;
    const canvasCount = Object.keys(this.canvases).length;
    this.ratio = Math.min(deviceRatio, 1.5, Math.sqrt(18_000_000 / (width * height * canvasCount)));
    for (const [name, canvas] of Object.entries(this.canvases)) {
      canvas.width = Math.round(width * this.ratio);
      canvas.height = Math.round(height * this.ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      this.contexts[name].setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    }
    this.weather.resize(width, height, this.ratio);
    this.lighting.resize(width, height, this.ratio);
    this.render();
  }

  setState(state) {
    const previous = this.state;
    this.state = { ...this.state, ...state };
    const nextSignatures = stateSignatures(this.state);
    const baseChanged = previous.grid !== this.state.grid;
    const groundChanged = this.signatures.ground !== nextSignatures.ground;
    const tokensChanged = this.signatures.tokens !== nextSignatures.tokens;
    const lightingChanged = this.signatures.lighting !== nextSignatures.lighting;
    const weatherChanged = this.signatures.weather !== nextSignatures.weather;
    this.signatures = nextSignatures;
    if (baseChanged) this.drawBase();
    if (groundChanged) this.drawGround();
    if (tokensChanged) this.drawTokens();
    if (previous.timeOfDay !== this.state.timeOfDay || previous.fog !== this.state.fog || previous.weather !== this.state.weather) this.weather.wake(900);
    if (weatherChanged) this.weather.setState(this.state);
    if (lightingChanged) this.lighting.setState(this.state, { immediate: this.weather.reducedMotion });
  }

  setTool(tool) {
    this.tool = tool;
    this.preview = null;
    this.drawInterface(performance.now());
  }

  setPreview(preview) {
    this.preview = preview;
    this.drawInterface(performance.now());
  }

  addPing(ping) {
    this.pings.push({ ...ping, bornAt: performance.now(), duration: 1700 });
    this.onSound?.('ping', ping);
    this.weather.wake(1800);
    this.drawInterface(performance.now());
  }

  render() {
    if (!this.width || !this.height) return;
    this.drawBase();
    this.drawGround();
    this.drawTokens();
    this.weather.draw(performance.now());
    this.lighting.draw(this.state, performance.now());
    this.drawInterface(performance.now());
  }

  pointFromEvent(event) {
    const rect = this.world.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100)),
      y: Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100)),
    };
  }

  worldPoint(point) { return { x: point.x / 100 * this.width, y: point.y / 100 * this.height }; }

  hitMonster(point) {
    const p = this.worldPoint(point);
    const radius = Math.max(16, this.width / 34);
    return [...(this.state.monsters || [])].reverse().find((monster) => {
      const m = this.worldPoint(monster);
      return Math.hypot(m.x - p.x, m.y - p.y) < radius;
    });
  }

  visibleToPlayers(monster) { return this.lighting.isVisibleMonster(monster, this.state); }

  gridDistance(start, end) {
    const dx = (end.x - start.x) / 100 * GRID_COLUMNS;
    const dy = (end.y - start.y) / 100 * GRID_ROWS;
    return Math.round(Math.hypot(dx, dy) * 5);
  }

  drawBase() {
    const context = this.contexts.base;
    context.clearRect(0, 0, this.width, this.height);
    if (this.image.complete && this.image.naturalWidth) context.drawImage(this.image, 0, 0, this.width, this.height);
    if (!this.state.grid) return;
    context.save();
    context.lineWidth = 1;
    for (let column = 0; column <= GRID_COLUMNS; column += 1) {
      const x = this.width * column / GRID_COLUMNS;
      const major = column % 4 === 0;
      context.strokeStyle = major ? 'rgba(255,223,157,.28)' : 'rgba(255,225,176,.13)';
      context.beginPath(); context.moveTo(x, 0); context.lineTo(x, this.height); context.stroke();
    }
    for (let row = 0; row <= GRID_ROWS; row += 1) {
      const y = this.height * row / GRID_ROWS;
      const major = row % 4 === 0;
      context.strokeStyle = major ? 'rgba(255,223,157,.28)' : 'rgba(255,225,176,.13)';
      context.beginPath(); context.moveTo(0, y); context.lineTo(this.width, y); context.stroke();
    }
    context.restore();
  }

  drawGround(time = 0) {
    const context = this.contexts.ground;
    context.clearRect(0, 0, this.width, this.height);
    for (const effect of this.state.effects || []) this.#drawDecal(context, effect);
    for (const mark of this.state.rubble || []) this.#drawDecal(context, { ...mark, kind: 'rubble' });
    for (const template of this.state.templates || []) this.#drawTemplate(context, template, time);
    if (this.master) for (const light of this.state.lights || []) this.#drawLightMarker(context, light);
  }

  #drawDecal(context, decal) {
    const { x, y } = this.worldPoint(decal);
    const size = this.width / 34;
    context.save();
    if (decal.kind === 'scorch') {
      const glow = context.createRadialGradient(x, y, 2, x, y, size * 1.4);
      glow.addColorStop(0, 'rgba(34,22,18,.92)'); glow.addColorStop(.46, 'rgba(83,39,23,.66)'); glow.addColorStop(1, 'rgba(49,30,22,0)');
      context.fillStyle = glow; context.beginPath(); context.ellipse(x, y, size * 1.4, size, decal.rotation || 0, 0, Math.PI * 2); context.fill();
    } else if (decal.kind === 'magic') {
      context.strokeStyle = decal.color || '#c69bff'; context.globalAlpha = .78; context.lineWidth = 2;
      context.shadowColor = context.strokeStyle; context.shadowBlur = 12;
      context.beginPath(); context.arc(x, y, size * .8, 0, Math.PI * 2); context.stroke();
      context.beginPath(); context.arc(x, y, size * .5, .3, Math.PI * 1.65); context.stroke();
      for (let i = 0; i < 6; i += 1) { const angle = i * Math.PI / 3; context.beginPath(); context.arc(x + Math.cos(angle) * size * .66, y + Math.sin(angle) * size * .66, 2, 0, Math.PI * 2); context.fillStyle = context.strokeStyle; context.fill(); }
    } else if (decal.kind === 'puddle') {
      context.fillStyle = 'rgba(41,91,105,.6)'; context.strokeStyle = 'rgba(167,215,213,.45)'; context.lineWidth = 2;
      context.beginPath(); context.ellipse(x, y, size * .95, size * .55, (decal.rotation || 0) * Math.PI / 180, 0, Math.PI * 2); context.fill(); context.stroke();
      context.beginPath(); context.ellipse(x, y, size * .6, size * .29, 0, 0, Math.PI * 2); context.stroke();
    } else {
      context.translate(x, y); context.rotate((decal.rotation || 0) * Math.PI / 180);
      context.fillStyle = 'rgba(27,25,21,.72)'; context.strokeStyle = 'rgba(204,156,98,.78)'; context.lineWidth = 2;
      context.beginPath(); context.ellipse(0, 0, size * 1.05, size * .68, 0, 0, Math.PI * 2); context.fill(); context.stroke();
      for (let i = 0; i < 5; i += 1) { context.save(); context.rotate(i * 1.18); context.fillStyle = i % 2 ? '#76543a' : '#a47b50'; context.beginPath(); context.moveTo(-size * .5, 0); context.lineTo(-size * .12, -size * .24); context.lineTo(size * .55, -.5); context.lineTo(size * .28, size * .19); context.closePath(); context.fill(); context.restore(); }
    }
    context.restore();
  }

  #drawTemplate(context, template, time = 0) {
    const start = this.worldPoint(template);
    const end = this.worldPoint(template.end || { x: template.x + template.size * 3, y: template.y });
    const color = TEMPLATE_COLORS[template.element] || '#c69bff';
    const cell = this.width / GRID_COLUMNS;
    const drawnLength = Math.hypot(end.x - start.x, end.y - start.y);
    const size = drawnLength > 6 ? drawnLength : Math.max(1, Number(template.size) || 2) * cell;
    context.save();
    context.strokeStyle = color; context.fillStyle = `${color}22`; context.lineWidth = 2; context.setLineDash([8, 5]); context.lineDashOffset = -time * .018;
    context.shadowColor = color; context.shadowBlur = 12;
    if (template.shape === 'circle') { context.beginPath(); context.arc(start.x, start.y, size, 0, Math.PI * 2); context.fill(); context.stroke(); }
    else if (template.shape === 'cube') { context.beginPath(); context.rect(start.x, start.y, end.x - start.x || size, end.y - start.y || size); context.fill(); context.stroke(); }
    else if (template.shape === 'cone') {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const length = Math.hypot(end.x - start.x, end.y - start.y) || size;
      context.beginPath(); context.moveTo(start.x, start.y); context.arc(start.x, start.y, length, angle - Math.PI / 6, angle + Math.PI / 6); context.closePath(); context.fill(); context.stroke();
    } else { context.beginPath(); context.moveTo(start.x, start.y); context.lineTo(end.x, end.y); context.lineWidth = Math.max(4, cell * .22); context.stroke(); }
    context.setLineDash([]);
    context.fillStyle = '#fff3d4'; context.font = '600 12px "IBM Plex Sans", sans-serif';
    context.fillText(`${this.gridDistance(template, template.end || { x: template.x, y: template.y })} ft`, end.x + 8, end.y - 8);
    context.restore();
  }

  #drawLightMarker(context, light) {
    const point = this.worldPoint(light);
    context.save(); context.strokeStyle = `${light.color || '#ffc66e'}aa`; context.fillStyle = light.color || '#ffc66e'; context.lineWidth = 1.5;
    context.beginPath(); context.arc(point.x, point.y, 7, 0, Math.PI * 2); context.fill();
    context.beginPath(); context.arc(point.x, point.y, 11, 0, Math.PI * 2); context.stroke();
    context.restore();
  }

  drawTokens() {
    const context = this.contexts.tokens;
    context.clearRect(0, 0, this.width, this.height);
    for (const pin of this.pins) {
      const point = this.worldPoint({ x: parseFloat(pin.style.left), y: parseFloat(pin.style.top) });
      context.fillStyle = 'rgba(8,11,9,.46)'; context.strokeStyle = 'rgba(244,223,180,.72)'; context.lineWidth = 2;
      context.beginPath(); context.ellipse(point.x, point.y - 5, 23, 8, 0, 0, Math.PI * 2); context.fill(); context.stroke();
    }
    for (const monster of this.state.monsters || []) {
      const point = this.worldPoint(monster);
      const visible = this.lighting.isVisibleMonster(monster, this.state);
      if (!visible && !this.master) continue;
      context.save();
      context.globalAlpha = this.master && !visible ? .46 : 1;
      context.fillStyle = 'rgba(23,13,14,.8)'; context.strokeStyle = visible ? '#c77c73' : '#8990a0'; context.lineWidth = 2;
      context.shadowColor = '#10090a'; context.shadowBlur = 10;
      context.beginPath(); context.arc(point.x, point.y, 18, 0, Math.PI * 2); context.fill(); context.stroke();
      context.shadowBlur = 0; context.fillStyle = '#f0d8ca'; context.font = '700 15px "Barlow Condensed", sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText('✦', point.x, point.y);
      context.font = '600 10px "IBM Plex Sans", sans-serif'; context.fillStyle = '#fff0df'; context.fillText(monster.label || 'Monstro', point.x, point.y + 30);
      context.restore();
    }
  }

  drawInterface(time) {
    const context = this.contexts.interface;
    if (!context) return;
    context.clearRect(0, 0, this.width, this.height);
    const elapsed = this.pings.filter((ping) => time - ping.bornAt < ping.duration);
    this.pings = elapsed;
    for (const ping of elapsed) {
      const point = this.worldPoint(ping);
      const progress = (time - ping.bornAt) / ping.duration;
      const radius = 10 + progress * Math.min(this.width, this.height) * .11;
      context.save(); context.globalAlpha = 1 - progress; context.strokeStyle = ping.color || '#ffe0a0'; context.lineWidth = 2.6; context.shadowColor = context.strokeStyle; context.shadowBlur = 18;
      context.beginPath(); context.arc(point.x, point.y, radius, 0, Math.PI * 2); context.stroke();
      context.beginPath(); context.arc(point.x, point.y, radius * .62, 0, Math.PI * 2); context.stroke();
      context.restore();
    }
    const preview = this.preview;
    if (!preview) return;
    const start = this.worldPoint(preview.start || preview);
    const end = this.worldPoint(preview.end || preview);
    if (preview.mode === 'visibility') {
      context.save(); context.strokeStyle = preview.action === 'reveal' ? '#f6d590' : '#c2d1d5'; context.globalAlpha = .65; context.lineWidth = (preview.radius || 5) / 100 * this.width * 2; context.lineCap = 'round'; context.beginPath();
      (preview.points || [preview.start]).forEach((point, index) => { const p = this.worldPoint(point); if (!index) context.moveTo(p.x, p.y); else context.lineTo(p.x, p.y); });
      if ((preview.points || []).length < 2) context.lineTo(start.x + .1, start.y + .1);
      context.stroke(); context.restore();
    } else if (preview.mode === 'template') {
      this.#drawTemplate(context, { ...preview, x: preview.start.x, y: preview.start.y, end: preview.end, size: preview.size }, time);
    } else if (this.tool === 'light') {
      const radius = (preview.radius || 4) * this.width / GRID_COLUMNS;
      const gradient = context.createRadialGradient(start.x, start.y, 0, start.x, start.y, radius);
      gradient.addColorStop(0, 'rgba(255,202,113,.3)'); gradient.addColorStop(1, 'rgba(255,202,113,0)');
      context.fillStyle = gradient; context.beginPath(); context.arc(start.x, start.y, radius, 0, Math.PI * 2); context.fill();
    }
  }

  #animate(time) {
    if (this.lighting.needsAnimation(time)) this.lighting.draw(this.state, time);
    if (this.state.templates?.length) this.drawGround(time);
    if (this.pings.length) this.drawInterface(time);
  }
}
