import { createServer as createHttpServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const production = process.argv.includes('--production');
const port = Number(process.env.PORT || 5173);
let vite;
const server = createHttpServer((request, response) => {
  if (!production) return vite.middlewares(request, response);
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
  const dist = resolve(root, 'dist');
  let file = resolve(dist, requested);
  if (!file.startsWith(dist + sep) && file !== resolve(dist, 'index.html')) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  if (!existsSync(file) || !statSync(file).isFile()) file = resolve(dist, 'index.html');
  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.woff': 'font/woff', '.woff2': 'font/woff2',
  };
  response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(response);
});

function validCoordinate(value) { return Number.isFinite(value) && value >= 0 && value <= 100; }
function validColor(value) { return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value); }
function clamp(value, min, max, fallback) { return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback; }

if (!production) {
  vite = await createViteServer({
    configFile: resolve(root, 'vite.config.js'),
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
}

const sockets = new Set();
let campaignTrack = null;
const campaignMap = {
  firesOut: [], rubble: [], tokens: {}, monsters: [], effects: [], visibility: [], lights: [], templates: [],
  ambience: true, fog: false, hideMonsters: true, rain: false, weather: 'none', weatherIntensity: 0.55, wind: 0.12, timeOfDay: 'day', grid: true,
};
const wss = new WebSocketServer({ noServer: true });

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function broadcast(message, except) {
  for (const socket of sockets) if (socket !== except) send(socket, message);
}

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname !== '/campaign-sync') return;
  wss.handleUpgrade(request, socket, head, (client) => wss.emit('connection', client, request));
});

wss.on('connection', (socket, request) => {
  const role = new URL(request.url, 'http://localhost').searchParams.get('role');
  socket.isMaster = role === 'mestre';
  sockets.add(socket);
  send(socket, { type: 'room', connected: true });
  send(socket, { type: 'map-state', state: campaignMap });
  if (campaignTrack) send(socket, { type: 'track-state', ...campaignTrack });
  socket.on('message', (raw) => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return; }
    if (message.type === 'token-move') {
      const pin = message.pin;
      const x = Number(message.x);
      const y = Number(message.y);
      if (!['diana', 'sapolino', 'soulrak', 'mestre'].includes(pin)
        || (!socket.isMaster && pin !== role)
        || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) return;
      campaignMap.tokens[pin] = { x, y };
      broadcast({ type: 'map-state', state: campaignMap }, socket);
      return;
    }
    if (message.type === 'map-ping') {
      if (!socket.isMaster) return;
      const x = Number(message.x);
      const y = Number(message.y);
      if (!validCoordinate(x) || !validCoordinate(y)) return;
      broadcast({ type: 'map-ping', ping: { x, y, color: validColor(message.color) ? message.color : '#ffe0a0', sentAt: Date.now() } });
      return;
    }
    if (message.type === 'map-command') {
      if (!socket.isMaster) return;
      const { action } = message;
      if (action === 'fire' && typeof message.fireId === 'string') {
        const firesOut = new Set(campaignMap.firesOut);
        if (firesOut.has(message.fireId)) firesOut.delete(message.fireId);
        else firesOut.add(message.fireId);
        campaignMap.firesOut = [...firesOut];
      } else if (action === 'destroy') {
        const x = Number(message.x);
        const y = Number(message.y);
        if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 100 && y >= 0 && y <= 100) {
          campaignMap.rubble.push({ id: randomUUID(), x, y, rotation: Math.round(Math.random() * 80 - 40) });
          if (campaignMap.rubble.length > 200) campaignMap.rubble.shift();
        }
      } else if (action === 'erase' && typeof message.id === 'string') {
        campaignMap.rubble = campaignMap.rubble.filter((mark) => mark.id !== message.id);
        campaignMap.effects = campaignMap.effects.filter((mark) => mark.id !== message.id);
      } else if (action === 'restore') {
        campaignMap.firesOut = [];
        campaignMap.rubble = [];
        campaignMap.effects = [];
        campaignMap.visibility = [];
        campaignMap.lights = [];
        campaignMap.templates = [];
        campaignMap.monsters = [];
        campaignMap.fog = false;
        campaignMap.hideMonsters = true;
        campaignMap.rain = false;
        campaignMap.weather = 'none';
        campaignMap.timeOfDay = 'day';
        campaignMap.weatherIntensity = 0.55;
        campaignMap.wind = 0.12;
        campaignMap.grid = true;
        campaignMap.ambience = true;
      } else if (action === 'fog' || action === 'set-fog') {
        campaignMap.fog = Boolean(message.enabled);
      } else if (action === 'set-weather') {
        if (!['none', 'rain', 'fog'].includes(message.weather)) return;
        campaignMap.weather = message.weather;
        campaignMap.rain = message.weather === 'rain';
        campaignMap.weatherIntensity = clamp(Number(message.intensity), 0.1, 1, 0.55);
      } else if (action === 'set-wind') {
        campaignMap.wind = clamp(Number(message.wind), -0.5, 0.5, 0.12);
      } else if (action === 'set-time') {
        if (!['day', 'dusk', 'night', 'blackout'].includes(message.timeOfDay)) return;
        campaignMap.timeOfDay = message.timeOfDay;
      } else if (action === 'set-grid') {
        campaignMap.grid = Boolean(message.enabled);
      } else if (action === 'visibility-stroke') {
        if (!['reveal', 'hide'].includes(message.mode) || !Array.isArray(message.points) || !message.points.length || message.points.length > 180) return;
        const points = message.points.map(({ x, y }) => ({ x: Number(x), y: Number(y) }));
        if (points.some((point) => !validCoordinate(point.x) || !validCoordinate(point.y))) return;
        campaignMap.visibility.push({ id: randomUUID(), mode: message.mode, radius: clamp(Number(message.radius), 1, 18, 5), points });
        if (campaignMap.visibility.length > 600) campaignMap.visibility.shift();
      } else if (action === 'clear-visibility') {
        campaignMap.visibility = [];
      } else if (action === 'set-hide-monsters') {
        campaignMap.hideMonsters = Boolean(message.enabled);
        campaignMap.monsters = campaignMap.monsters.map((monster) => ({ ...monster, hidden: campaignMap.hideMonsters }));
      } else if (action === 'add-light') {
        if (!validCoordinate(Number(message.x)) || !validCoordinate(Number(message.y)) || campaignMap.lights.length >= 64) return;
        campaignMap.lights.push({ id: randomUUID(), x: Number(message.x), y: Number(message.y), radius: clamp(Number(message.radius), 1, 24, 5), color: validColor(message.color) ? message.color : '#ffc66e', kind: ['torch','spell','lantern'].includes(message.kind) ? message.kind : 'torch' });
      } else if (action === 'remove-light' && typeof message.id === 'string') {
        campaignMap.lights = campaignMap.lights.filter((light) => light.id !== message.id);
      } else if (action === 'add-effect') {
        if (!['rubble', 'scorch', 'magic', 'puddle'].includes(message.kind) || !validCoordinate(Number(message.x)) || !validCoordinate(Number(message.y))) return;
        campaignMap.effects.push({ id: randomUUID(), kind: message.kind, x: Number(message.x), y: Number(message.y), rotation: Math.round(Math.random() * 80 - 40), color: validColor(message.color) ? message.color : null });
        if (campaignMap.effects.length > 500) campaignMap.effects.shift();
      } else if (action === 'add-template') {
        if (!['circle', 'cone', 'line', 'cube'].includes(message.shape) || !['fire', 'ice', 'arcane', 'healing'].includes(message.element)) return;
        const { x, y, end } = message;
        if (!validCoordinate(Number(x)) || !validCoordinate(Number(y)) || !validCoordinate(Number(end?.x)) || !validCoordinate(Number(end?.y))) return;
        campaignMap.templates.push({ id: randomUUID(), shape: message.shape, element: message.element, size: clamp(Number(message.size), 1, 16, 4), x: Number(x), y: Number(y), end: { x: Number(end.x), y: Number(end.y) } });
        if (campaignMap.templates.length > 120) campaignMap.templates.shift();
      } else if (action === 'clear-templates') {
        campaignMap.templates = [];
      } else if (action === 'add-monster') {
        if (!validCoordinate(Number(message.x)) || !validCoordinate(Number(message.y)) || campaignMap.monsters.length >= 120) return;
        campaignMap.monsters.push({ id: randomUUID(), x: Number(message.x), y: Number(message.y), label: String(message.label || 'Monstro').slice(0, 32), hidden: campaignMap.hideMonsters });
      } else if (action === 'move-monster') {
        if (typeof message.id !== 'string' || !validCoordinate(Number(message.x)) || !validCoordinate(Number(message.y))) return;
        const monster = campaignMap.monsters.find((token) => token.id === message.id);
        if (!monster) return;
        monster.x = Number(message.x); monster.y = Number(message.y);
      } else if (action === 'remove-monster' && typeof message.id === 'string') {
        campaignMap.monsters = campaignMap.monsters.filter((monster) => monster.id !== message.id);
      } else if (action === 'ambience') {
        campaignMap.ambience = Boolean(message.enabled);
      } else return;
      broadcast({ type: 'map-state', state: campaignMap });
      return;
    }
    if (!socket.isMaster) return;
    if (message.type !== 'track-command') return;
    const { action } = message;
    if (!['load', 'play', 'pause', 'stop', 'seek', 'sync'].includes(action)) return;
    const videoId = typeof message.videoId === 'string' && /^[\w-]{11}$/.test(message.videoId)
      ? message.videoId : campaignTrack?.videoId;
    if (!videoId) return;
    campaignTrack = {
      videoId,
      action,
      currentTime: Number.isFinite(message.currentTime) ? Math.max(0, message.currentTime) : 0,
      sentAt: Date.now(),
    };
    broadcast({ type: 'track-state', ...campaignTrack }, socket);
  });
  socket.on('close', () => sockets.delete(socket));
  socket.on('error', () => sockets.delete(socket));
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Crônicas da Costa ${production ? '(produção)' : '(desenvolvimento)'} em http://localhost:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    for (const client of wss.clients) client.close(1001, 'Mesa encerrada');
    wss.close();
    if (vite) await vite.close();
    server.close(() => process.exit(0));
  });
}
