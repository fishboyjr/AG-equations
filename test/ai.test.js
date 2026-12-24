import test from 'node:test';
import assert from 'node:assert/strict';
import { Rooms } from '../server/rooms.js';
import { decide, SKILLS } from '../server/ai.js';
import { solve } from '../server/solver.js';
import { judge } from '../shared/equation.js';
import { DIVISIONS, VARIATIONS } from '../shared/variations.js';
import { createMatch, act, view, RuleError } from '../shared/game.js';

// Repeatable random numbers.
function seeded(seed) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}
const refused = (fn, why) => assert.throws(fn, (e) => e instanceof RuleError && why.test(e.message));

// Seats at a table, with a clock the test controls. A socket marks a person as connected.
function table(names, options = {}) {
  const clock = { now: 1_000_000 };
  const rooms = new Rooms(() => clock.now);
  const { room, seat: host } = rooms.create({ name: names[0], ...options });
  const seats = [host, ...names.slice(1).map((name) => rooms.join({ code: room.code, name }).seat)];
  seats.forEach((s) => { s.socket = {}; });
  return { clock, rooms, room, host, seats };
}

test('only the offered mixes of people and AI players can start', () => {
  const mix = (people, ai) => {
    const t = table(['Ada', 'Bo', 'Cy'].slice(0, people));
    for (let i = 0; i < ai; i++) t.rooms.addAI(t.room, t.host);
    return () => t.rooms.start(t.room, t.host);
  };
  for (const [people, ai] of [[2, 0], [3, 0], [2, 1], [1, 2]]) mix(people, ai)();
  refused(mix(1, 0), /at least one other/);
  refused(mix(1, 1), /needs three players/);
  refused(() => mix(1, 3), /full/);
  refused(() => mix(2, 2), /full/);
});

test('only the host manages AI players, and not during a game', () => {
  const { rooms, room, host, seats: [, bo] } = table(['Ada', 'Bo']);
  refused(() => rooms.addAI(room, bo), /Only the host/);
  rooms.addAI(room, host);
  const ai = room.seats[2];
  assert.equal(rooms.snapshot(room, bo).seats[2].ai, true);
  refused(() => rooms.remove(room, bo, ai.id), /Only the host/);
  rooms.remove(room, host, ai.id);
  assert.equal(room.seats.length, 2);
  rooms.addAI(room, host);
  rooms.start(room, host);
  refused(() => rooms.remove(room, host, room.seats[2].id), /during a game/);
  refused(() => rooms.addAI(room, host), /already started/);
  refused(() => rooms.join({ code: room.code, name: room.seats[2].name }), /already started/);
});

test('an AI player takes over for someone who leaves, unless nobody is left', () => {
  const { rooms, room, host, seats: [, bo] } = table(['Ada', 'Bo']);
  rooms.addAI(room, host);
  rooms.start(room, host);
  room.match.players.find((p) => p.id === host.id).score = 12;
  const { token } = host;
  rooms.leave(room, host);
  assert.deepEqual(room.seats.map((s) => s.ai), [false, true, true]);
  assert.equal(room.seats[0], bo, 'the host is always a person');
  assert.equal(room.match.players.length, 3);
  assert.equal(room.match.players.find((p) => p.score === 12).name, 'Sigma (AI)');
  assert.equal(rooms.resume({ code: room.code, token }), null);
  rooms.leave(room, bo);
  assert.equal(rooms.rooms.size, 0);
});

test('one person can play a whole match against two AI players', { timeout: 60_000 }, () => {
  const { clock, rooms, room, host } = table(['Ada'], { rounds: 1, division: 'elementary' });
  rooms.addAI(room, host);
  rooms.addAI(room, host);
  rooms.start(room, host);
  let log = '';
  // This person only does what the clock would force; the AI players do the rest.
  for (let i = 0; i < 40_000 && room.match.phase !== 'over'; i++) {
    clock.now += 250;
    rooms.tick();
    log += room.match.log.at(-1) ?? '';
  }
  assert.equal(room.match.phase, 'over');
  assert.match(log, /\(AI\) set the Goal/);
  assert.match(log, /\(AI\) moved/);
});

for (const division of Object.keys(DIVISIONS)) {
  test(`AI players finish legal games in ${division}`, { timeout: 60_000 }, () => {
    const random = seeded(division.length * 1009);
    const ids = ['a', 'b', 'c'];
    for (const picking of ['one', 'official']) {
      const g = createMatch(ids.map((id) => ({ id, name: id })), { rounds: 1, division, picking }, 0, random);
      const memory = { a: {}, b: {}, c: {} };
      let now = 0;
      for (let i = 0; i < 400 && g.phase !== 'over'; i++) {
        now += 1000;
        const { rev } = g;
        for (const id of ids) {
          const action = decide(view(g, id), id, memory[id], { now, random });
          if (!action) continue;
          act(g, id, action, now, random); // throws if the action is not allowed
          break;
        }
        assert.notEqual(g.rev, rev, `nobody acted in ${g.phase}`);
        // Whoever challenges Now always has the Solution.
        if (g.phase === 'result' && g.writing?.mode === 'now') assert.ok(g.writing.verdicts[g.writing.challenger].correct);
      }
      assert.equal(g.phase, 'over');
    }
  });
}

const COLOR = { '+': 'red', '−': 'red', '×': 'blue', '÷': 'blue', '^': 'green', '√': 'black' };
function matOf({ goal, required = '', permitted = '', resources = '', ...more }) {
  const cubes = [];
  const put = (text) => [...text].map((face) => cubes.push({ id: cubes.length, face, color: COLOR[face] ?? 'blue' }) - 1);
  return { division: 'middle', variations: [], goalTurns: {}, goalGaps: [], forbidden: [], goal: put(goal), required: put(required), permitted: put(permitted), resources: put(resources), cubes, ...more };
}
const knows = Object.keys(VARIATIONS);

test('the solver obeys the mat and each challenge', () => {
  const find = (parts, mode = 'impossible') => {
    const mat = matOf(parts);
    const found = solve(mat, mode, { knows, budget: 50_000, random: seeded(5) });
    if (found) assert.ok(judge(mat, mode, found.paper).correct);
    return !!found;
  };
  assert.ok(find({ goal: '8', required: '5+3' }));
  assert.ok(!find({ goal: '8', required: '5+4' }));
  assert.ok(find({ goal: '8', required: '5', resources: '+3' }));
  assert.ok(!find({ goal: '8', required: '5', resources: '+3' }, 'now'), 'Now allows one cube from Resources');
  assert.ok(find({ goal: '8', required: '5', permitted: '3', resources: '+7' }, 'now'));
  assert.ok(!find({ goal: '8', required: '53', resources: '−×' }));
  // Variations it can use, or has to obey.
  assert.ok(!find({ goal: '3', required: '5−9' }));
  assert.ok(find({ goal: '3', required: '5−2' }));
  assert.ok(find({ goal: '24', required: '5−1', variations: [{ id: 'factorial' }] }));
  assert.ok(find({ goal: '9', required: '5+0', variations: [{ id: 'wild' }] }));
  assert.ok(find({ goal: '2', required: '5+3', variations: [{ id: 'multipleOfK', choice: 6 }] }));
  assert.ok(!find({ goal: '8', required: '5+3', variations: [{ id: 'multipleOfK', choice: 6 }] }));
  assert.ok(find({ goal: '11', required: '5+4', variations: [{ id: 'base', choice: 8 }] }));
  assert.ok(find({ goal: '17', required: '125+', division: 'elementary', variations: [{ id: 'twoDigit' }] }));
});

test('an AI player challenges when it should', () => {
  const skill = { ...SKILLS.senior, notice: 1, doubt: 1 };
  const choose = (parts) => {
    const mat = matOf({ phase: 'play', shake: 1, turn: 0, lastMover: 'b', players: [{ id: 'a' }, { id: 'b' }], ...parts });
    return decide(mat, 'a', {}, { now: 0, random: seeded(11), skill });
  };
  assert.deepEqual(choose({ goal: '8', required: '5+', resources: '37' }), { type: 'challenge', kind: 'now' });
  assert.deepEqual(choose({ goal: '8', required: '53', resources: '64' }), { type: 'challenge', kind: 'impossible' });
  assert.equal(choose({ goal: '8', required: '53', resources: '64', lastMover: 'a' }).type, 'move', 'it cannot challenge itself');
  assert.equal(choose({ goal: '8', required: '53', resources: '64', lastMover: 'a', turn: 1 }), null);
});
