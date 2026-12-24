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
  const html = await (await fetch(`http://localhost:${port}/`)).text();
  const [, version] = html.match(/name="version" content="(\w+)"/);
  const client = async (v = version) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws?v=${v}`);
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

test('a player who lost their page gets back in by code and name', { timeout: 5000 }, async (t) => {
  const { client } = await setup(t);
  const [a, b] = [await client(), await client()];
  a.send({ type: 'create', name: 'Ada' });
  const { code } = await a.until(type('joined'));
  b.send({ type: 'join', name: 'Bo', code });
  await b.until(type('joined'));
  a.send({ type: 'start' });
  const { you } = await b.until((m) => m.match);

  const fresh = await client();
  const refusal = async (name) => {
    fresh.send({ type: 'join', name, code });
    return (await fresh.until(type('error'))).message;
  };
  assert.match(await refusal('Bo'), /still connected/);
  b.ws.terminate();
  await a.until((m) => m.seats?.some((s) => s.removableAt));
  assert.match(await refusal('Zed'), /name you played with: Bo/);
  a.send({ type: 'remove', id: you });
  assert.match((await a.until(type('error'))).message, /would end the game/);
  fresh.send({ type: 'join', name: ' bo ', code });
  const back = await fresh.until(type('state'));
  assert.equal(back.you, you);
  assert.equal(back.match.players.length, 2);

  // The seat moves to the newest page, and the old one is told why.
  const third = await client();
  const { token } = await (async () => {
    fresh.ws.terminate();
    await a.until((m) => m.seats?.some((s) => s.removableAt));
    third.send({ type: 'join', name: 'Bo', code });
    return third.until(type('joined'));
  })();
  const fourth = await client();
  fourth.send({ type: 'resume', code, token });
  assert.equal((await fourth.until(type('state'))).you, you);
  assert.equal((await third.until(type('left'))).elsewhere, true);

  // Once a match is over, its table takes new players again.
  fourth.send({ type: 'leave' });
  await a.until((m) => m.match?.phase === 'over');
  third.send({ type: 'join', name: 'Cy', code });
  assert.equal((await third.until(type('state'))).seats.length, 2);
  a.send({ type: 'start' });
  assert.equal((await third.until((m) => m.match?.phase === 'opening')).match.players.length, 2);
});

test('a page from before an update is told to refresh, not let into a game', { timeout: 5000 }, async (t) => {
  const { client } = await setup(t);
  const old = await client('old');
  assert.ok((await old.until(type('version'))).version);
  for (const msg of [{ type: 'create', name: 'Ada' }, { type: 'join', name: 'Ada', code: 'ABCD' }]) {
    old.send(msg);
    assert.match((await old.until(type('error'))).message, /refresh this page/);
  }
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
