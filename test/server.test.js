import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer } from '../server/index.js';

async function setup(t) {
  const server = createServer();
  await new Promise((r) => { server.listen(0, r); });
  const { port } = server.address();
  const clients = [];
  t.after(() => {
    clients.forEach((c) => c.ws.terminate());
    server.close();
    server.closeAllConnections();
  });
  const client = async () => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    const inbox = [];
    let wake = () => {};
    ws.on('message', (d) => { inbox.push(JSON.parse(d)); wake(); });
    await new Promise((r) => { ws.on('open', r); });
    const c = {
      ws,
      send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
      // Next message satisfying the test, discarding everything before it.
      until: async (ok) => {
        for (;;) {
          while (inbox.length) {
            const m = inbox.shift();
            if (ok(m)) return m;
          }
          await new Promise((r) => { wake = r; });
        }
      },
    };
    clients.push(c);
    return c;
  };
  return { client, base: `http://localhost:${port}` };
}
const type = (t) => (m) => m.type === t;

test('open table is listed, joined, played and resumed', { timeout: 5000 }, async (t) => {
  const { client } = await setup(t);
  const [a, b, watcher] = [await client(), await client(), await client()];
  a.send({ type: 'create', name: 'Ada', open: true, rounds: 1 });
  const { code } = await a.until(type('joined'));
  assert.deepEqual((await watcher.until((m) => m.type === 'tables' && m.tables.length)).tables[0].players, ['Ada']);

  b.send({ type: 'join', name: 'Ada', code: code.toLowerCase() });
  const { token } = await b.until(type('joined'));
  b.send({ type: 'start' });
  assert.match((await b.until(type('error'))).message, /host/);
  a.send({ type: 'start' });
  const s = await b.until((m) => m.match);
  assert.deepEqual(s.match.players.map((p) => p.name), ['Ada', 'Ada 2']);
  assert.ok(!JSON.stringify(s).includes(token), 'tokens are never broadcast');

  watcher.send({ type: 'join', name: 'Cy', code });
  assert.match((await watcher.until(type('error'))).message, /already started/);

  // Roll red cubes until someone wins.
  let state = s;
  while (state.match.phase === 'opening') {
    const { rollers, rolls } = state.match.opening.at(-1);
    const next = rollers.find((id) => !(id in rolls));
    const { rev } = state.match;
    (next === s.you ? b : a).send({ type: 'act', action: { type: 'rollRed' } });
    state = await b.until((m) => m.match?.rev > rev);
  }
  const setter = state.match.players[state.match.setter].id === s.you ? b : a;
  setter.send({ type: 'act', action: { type: 'goal', cubes: [0] }, rev: state.match.rev - 1 });
  assert.match((await setter.until(type('error'))).message, /just before you/);

  b.ws.terminate();
  assert.ok((await a.until((m) => m.seats?.some((x) => x.removableAt))).match);
  const again = await client();
  again.send({ type: 'resume', code, token });
  assert.equal((await again.until(type('state'))).you, s.you);
});

test('malformed messages do not hurt the server', { timeout: 5000 }, async (t) => {
  const { client } = await setup(t);
  const c = await client();
  for (const m of ['nope', 'null', '[]', '{"type":"constructor"}', '{"type":"join","code":{}}', '{"type":"resume"}', '{"type":"create","name":7}']) c.send(m);
  c.send({ type: 'create', name: 'Ada' });
  await c.until(type('state'));
  c.send({ type: 'act' });
  assert.match((await c.until(type('error'))).message, /not started/);
});

test('serves the app and nothing outside it', async (t) => {
  const { base } = await setup(t);
  assert.equal((await fetch(`${base}/?table=ABCD`)).status, 200);
  assert.equal((await fetch(`${base}/shared/game.js`)).status, 200);
  for (const p of ['/package.json', '/server/index.js', '/%2e%2e/package.json']) assert.equal((await fetch(base + p)).status, 404);
});
