import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { Rooms } from './rooms.js';
import { RuleError } from '../shared/game.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

// Only files found here at startup are ever served.
function loadFiles() {
  const files = new Map();
  for (const [dir, prefix] of [['public', '/'], ['public/fonts', '/fonts/'], ['shared', '/shared/']]) {
    const base = new URL(`../${dir}/`, import.meta.url);
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      const type = TYPES[extname(entry.name)];
      if (entry.isFile() && type) files.set(prefix + entry.name, { type, body: readFileSync(new URL(entry.name, base)) });
    }
  }
  files.set('/', files.get('/index.html'));
  return files;
}

export function createServer() {
  const files = loadFiles();
  const rooms = new Rooms();
  // Each page carries the version it was served with and gives it on connecting,
  // so one left open through an update is never let into a game it cannot show.
  const hash = createHash('sha256');
  for (const { body } of files.values()) hash.update(body);
  const version = hash.digest('hex').slice(0, 12);
  const page = files.get('/');
  page.body = Buffer.from(page.body.toString().replace('content="VERSION"', `content="${version}"`));

  const server = http.createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/healthz') return res.end('ok');
    const file = files.get(path);
    if (!file || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'content-type': file.type,
      'cache-control': file.type === 'font/woff2' ? 'public, max-age=31536000' : 'no-cache',
      'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  const send = (socket, message) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };
  const broadcast = (room) => {
    for (const seat of room.seats) send(seat.socket, rooms.snapshot(room, seat));
  };
  let lastTables = '';
  const broadcastTables = (only) => {
    const tables = rooms.openTables();
    if (only) return send(only, { type: 'tables', tables });
    const text = JSON.stringify(tables);
    if (text === lastTables) return;
    lastTables = text;
    for (const socket of wss.clients) if (!socket.seat) send(socket, { type: 'tables', tables });
  };

  function attach(socket, { room, seat }) {
    if (seat.socket && seat.socket !== socket) {
      const old = seat.socket;
      old.seat = old.room = null;
      send(old, { type: 'left', elsewhere: true, message: 'You opened this game somewhere else.' });
    }
    seat.socket = socket;
    seat.awaySince = null;
    Object.assign(socket, { room, seat });
    send(socket, { type: 'joined', code: room.code, token: seat.token });
    broadcast(room);
  }

  function handle(socket, msg) {
    const { room, seat } = socket;
    if (!seat) {
      if (socket.stale) throw new RuleError('The game has been updated. Please refresh this page.');
      switch (msg.type) {
        case 'create': return attach(socket, rooms.create(msg));
        case 'join': return attach(socket, rooms.join(msg));
        case 'resume': {
          const found = rooms.resume(msg);
          if (found) return attach(socket, found);
          send(socket, { type: 'left', message: 'That game is no longer running.' });
          return broadcastTables(socket);
        }
        default: return undefined;
      }
    }
    switch (msg.type) {
      case 'start': rooms.start(room, seat); break;
      case 'addAI': rooms.addAI(room, seat); break;
      case 'act': rooms.act(room, seat, msg); break;
      case 'remove': rooms.remove(room, seat, msg.id); break;
      case 'leave':
        rooms.leave(room, seat);
        socket.room = socket.seat = null;
        send(socket, { type: 'left' });
        broadcastTables(socket);
        break;
      default: return undefined;
    }
    return broadcast(room);
  }

  wss.on('connection', (socket, req) => {
    Object.assign(socket, { room: null, seat: null, alive: true, budget: 40 });
    socket.stale = new URLSearchParams(req.url.split('?')[1]).get('v') !== version;
    send(socket, { type: 'version', version });
    broadcastTables(socket);
    socket.on('pong', () => { socket.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('message', (data) => {
      if (--socket.budget < 0) return socket.close(1008, 'Too many messages');
      try {
        const msg = JSON.parse(data);
        if (msg && typeof msg === 'object') handle(socket, msg);
      } catch (e) {
        if (e instanceof RuleError) {
          send(socket, { type: 'error', message: e.message });
        } else if (!(e instanceof SyntaxError)) {
          console.error(e);
          send(socket, { type: 'error', message: 'Something went wrong on the server.' });
        }
      }
      return broadcastTables();
    });
    socket.on('close', () => {
      const { room, seat } = socket;
      if (seat?.socket === socket) {
        seat.socket = null;
        seat.awaySince = Date.now();
        broadcast(room);
      }
      broadcastTables();
    });
  });

  const clock = setInterval(() => {
    for (const room of rooms.tick()) broadcast(room);
    for (const socket of wss.clients) socket.budget = Math.min(40, socket.budget + 2);
  }, 250);
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.alive) socket.terminate();
      else {
        socket.alive = false;
        socket.ping();
      }
    }
  }, 15_000);
  server.on('close', () => {
    clearInterval(clock);
    clearInterval(heartbeat);
  });
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => console.log(`Equations is running at http://localhost:${port}`));
}
