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

if (!production) {
  vite = await createViteServer({
    configFile: resolve(root, 'vite.config.js'),
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
}

const sockets = new Set();
let campaignTrack = null;
const campaignMap = { firesOut: [], rubble: [], tokens: {}, ambience: true, fog: false, rain: false };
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
      } else if (action === 'restore') {
        campaignMap.firesOut = [];
        campaignMap.rubble = [];
        campaignMap.fog = false;
        campaignMap.rain = false;
      } else if (action === 'fog' || action === 'rain' || action === 'ambience') {
        campaignMap[action] = Boolean(message.enabled);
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
