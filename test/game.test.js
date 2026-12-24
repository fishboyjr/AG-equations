import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, act, tick, removePlayer, view, RuleError } from '../shared/game.js';
import { begin } from './begin.js';
import { FACES } from '../shared/config.js';

const PEOPLE = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }];

// A match whose first cubes show the given faces. Player a sets the Goal.
function match(n, faces, opts) {
  const g = begin(PEOPLE.slice(0, n), { rounds: 2, ...opts });
  faces.forEach((f, i) => { g.cubes[i].face = f; });
  return g;
}
const go = (g, id, type, rest = {}, now = 0) => act(g, id, { type, ...rest }, now, () => 0);
const refused = (fn, pattern) => assert.throws(fn, (e) => e instanceof RuleError && pattern.test(e.message));
const score = (g) => Object.fromEntries(g.players.map((p) => [p.id, p.score]));
const paper = (solution, goal) => ({ solution, goal });

// Goal: 7 (cube 0). Cubes 1-3 make 5 + 2. Cubes 4-6 make 9 − 2.
const FACES_7 = ['7', '5', '+', '2', '9', '−', '2'];
const setGoal = (n) => {
  const g = match(n, FACES_7);
  go(g, 'a', 'goal', { cubes: [0] });
  return g;
};

test('24 cubes, six per color, showing faces of their color', () => {
  const g = begin(PEOPLE);
  assert.equal(g.cubes.length, 24);
  for (const color of Object.keys(FACES)) {
    assert.equal(FACES[color].length, 6);
    const mine = g.cubes.filter((c) => c.color === color);
    assert.equal(mine.length, 6);
    assert.ok(mine.every((c) => FACES[color].includes(c.face)));
  }
});

test('turn order, ownership and stale cubes are enforced', () => {
  const g = setGoal(3);
  refused(() => go(g, 'a', 'move', { cube: 1, to: 'required' }), /not your turn/);
  refused(() => go(g, 'b', 'move', { cube: 0, to: 'required' }), /not in Resources/);
  refused(() => go(g, 'b', 'move', { cube: 1, to: 'goal' }), /Choose/);
  go(g, 'b', 'move', { cube: 1, to: 'required' });
  assert.deepEqual(g.required, [1]);
  assert.equal(g.players[g.turn].id, 'c');
});

test('illegal Goals are refused and change nothing', () => {
  const g = match(2, ['7', '+', '7', '7']);
  refused(() => go(g, 'a', 'goal', { cubes: [0, 1] }), /not a legal Goal/);
  refused(() => go(g, 'a', 'goal', { cubes: [0, 2, 3] }), /2 digits/);
  refused(() => go(g, 'a', 'goal', { cubes: [0, 1], bonus: 5 }), /legal/);
  refused(() => go(g, 'a', 'goal', { cubes: [0, 0] }), /not valid/);
  assert.equal(g.resources.length, 24);
  assert.equal(g.phase, 'goal');
});

test('bonus moves are for players who are not leading alone', () => {
  const g = setGoal(2);
  g.players[1].score = 5;
  refused(() => go(g, 'b', 'move', { bonus: 9, cube: 1, to: 'required' }), /leader/);
  g.players[0].score = 5;
  go(g, 'b', 'move', { bonus: 9, cube: 1, to: 'required' });
  assert.deepEqual([g.forbidden, g.required], [[9], [1]]);
});

test('Now: Challenger 6, joining third party 4, Mover 2', () => {
  const g = setGoal(3);
  go(g, 'b', 'move', { cube: 1, to: 'required' });
  go(g, 'c', 'move', { cube: 2, to: 'permitted' });
  refused(() => go(g, 'c', 'challenge', { kind: 'now' }), /own move/);
  go(g, 'a', 'challenge', { kind: 'now' });
  refused(() => go(g, 'c', 'submit', paper([1, 2, 3], [0])), /may not/);
  go(g, 'a', 'submit', paper([1, 2, 3], [0]));
  assert.deepEqual(view(g, 'b').writing.papers, {});
  go(g, 'b', 'submit', paper([1, 2, 3], [0]));
  assert.equal(g.phase, 'result');
  assert.deepEqual(score(g), { a: 6, b: 4, c: 2 });
});

test('Now: two cubes from Resources is too many; the Mover and passer win', () => {
  const g = setGoal(3);
  go(g, 'b', 'move', { cube: 1, to: 'required' });
  go(g, 'a', 'challenge', { kind: 'now' });
  go(g, 'a', 'submit', paper([1, 2, 3], [0]));
  go(g, 'c', 'submit', { pass: true });
  assert.match(g.writing.verdicts.a.reason, /only one cube/);
  assert.deepEqual(score(g), { a: 2, b: 6, c: 6 });
});

test('Now needs a cube in Required or Permitted', () => {
  const g = setGoal(2);
  refused(() => go(g, 'b', 'challenge', { kind: 'now' }), /Required or Permitted/);
  go(g, 'b', 'move', { cube: 9, to: 'forbidden' });
  refused(() => go(g, 'a', 'challenge', { kind: 'now' }), /Required or Permitted/);
});

test('Now: a third party who finds what the Challenger missed scores 6', () => {
  const g = setGoal(3);
  go(g, 'b', 'move', { cube: 1, to: 'required' });
  go(g, 'c', 'move', { cube: 2, to: 'permitted' });
  go(g, 'a', 'challenge', { kind: 'now' });
  go(g, 'a', 'submit', paper([1, 2, 1], [0]));
  go(g, 'b', 'submit', paper([1, 2, 3], [0]));
  assert.deepEqual(score(g), { a: 2, b: 6, c: 2 });
});

test('Impossible: Mover proves it, third party on either side', () => {
  for (const [third, expected] of [
    [{ pass: true }, { a: 6, b: 2, c: 2 }],
    [paper([4, 5, 6], [0]), { a: 6, b: 2, c: 6 }],
    [paper([4, 2, 6], [0]), { a: 6, b: 2, c: 2 }],
  ]) {
    const g = setGoal(3);
    go(g, 'b', 'challenge', { kind: 'impossible' });
    go(g, 'a', 'submit', paper([1, 2, 3], [0]));
    go(g, 'c', 'submit', third);
    assert.deepEqual(score(g), expected);
  }
});

test('Impossible: Challenger is right when nobody writes a Solution in time', () => {
  const g = setGoal(3);
  go(g, 'b', 'challenge', { kind: 'impossible' });
  assert.equal(tick(g, 119_000), false);
  assert.equal(tick(g, 120_000), true);
  assert.deepEqual([g.phase, score(g)], ['write', { a: -1, b: 0, c: 0 }]);
  assert.equal(tick(g, 180_000), true);
  assert.deepEqual([g.phase, score(g)], ['result', { a: 0, b: 6, c: 4 }]);
});

test('the writer chooses how an ambiguous Goal is grouped', () => {
  const g = match(2, ['3', '×', '2', '+', '1', '4', '+', '5']); // 3×2+1 is 7 or 9
  go(g, 'a', 'goal', { cubes: [0, 1, 2, 3, 4] });
  go(g, 'b', 'challenge', { kind: 'impossible' });
  go(g, 'a', 'submit', paper([5, 6, 7], [0, 1, '(', 2, 3, 4, ')']));
  assert.equal(g.writing.verdicts.a.correct, true);
});

test('last cube: not Forbidden, everyone writes, Impossible only in the first minute', () => {
  const nearEnd = () => {
    const g = setGoal(3);
    g.resources = [3];
    g.permitted = [1, 2];
    refused(() => go(g, 'c', 'challenge', { kind: 'now' }), /at least two/);
    refused(() => go(g, 'b', 'move', { cube: 3, to: 'forbidden' }), /last cube/);
    go(g, 'b', 'move', { cube: 3, to: 'required' });
    return g;
  };
  let g = nearEnd();
  refused(() => go(g, 'a', 'challenge', { kind: 'impossible' }, 61_000), /too late/);
  go(g, 'a', 'submit', paper([1, 2, 3], [0]));
  go(g, 'b', 'submit', paper([1, 2, 3], [0]));
  go(g, 'c', 'submit', paper([1, 3], [0]));
  assert.deepEqual(score(g), { a: 4, b: 4, c: 2 });

  g = nearEnd();
  go(g, 'b', 'submit', paper([1, 2, 3], [0]));
  go(g, 'a', 'challenge', { kind: 'impossible' }, 30_000);
  assert.equal(g.deadline, 120_000);
  go(g, 'c', 'submit', { pass: true }, 31_000);
  assert.deepEqual(score(g), { a: 2, b: 6, c: 2 });
});

test('no Goal: void if all agree, otherwise a dissenter can prove a Goal', () => {
  let g = match(2, FACES_7);
  go(g, 'a', 'noGoal');
  go(g, 'b', 'vote', { agree: true });
  assert.deepEqual([g.phase, score(g)], ['result', { a: 0, b: 0 }]);
  for (const id of ['a', 'b']) go(g, id, 'ready');
  assert.deepEqual([g.phase, g.shake, g.players[g.setter].id], ['goal', 1, 'a']);
  g = match(3, FACES_7);
  go(g, 'a', 'noGoal');
  go(g, 'b', 'vote', { agree: false });
  go(g, 'b', 'submit', paper([1, 2, 3], [0]));
  go(g, 'c', 'submit', { pass: true });
  assert.deepEqual(score(g), { a: 2, b: 6, c: 2 });
});

test('running out of time costs a point, then another and the turn', () => {
  const g = setGoal(2);
  assert.ok(tick(g, 120_000));
  assert.equal(score(g).b, -1);
  assert.equal(tick(g, 150_000), false);
  assert.ok(tick(g, 180_000));
  assert.deepEqual([g.phase, g.players[g.turn].id, score(g)], ['play', 'a', { a: 0, b: -2 }]);
  tick(g, 240_000);
  tick(g, 300_000);
  assert.deepEqual([g.phase, score(g)], ['result', { a: -2, b: -2 }]);
});

test('the match ends after every player has set the agreed number of Goals', () => {
  const g = match(2, FACES_7, { rounds: 2 });
  const setters = [];
  while (g.phase !== 'over') {
    const setter = g.players[g.setter].id;
    setters.push(setter);
    const other = setter === 'a' ? 'b' : 'a';
    go(g, setter, 'noGoal');
    go(g, other, 'vote', { agree: false });
    go(g, other, 'submit', paper([], []));
    if (g.phase === 'result') for (const id of ['a', 'b']) go(g, id, 'ready');
  }
  assert.deepEqual(setters, ['a', 'b', 'a', 'b']);
});

test('leaving: three players carry on, two players finish', () => {
  const g = setGoal(3);
  removePlayer(g, 'a', 0, () => 0);
  assert.deepEqual([g.phase, g.shake, g.players[g.setter].id], ['goal', 1, 'b']);
  removePlayer(g, 'c', 0);
  assert.equal(g.phase, 'over');
});

test('a red cube decides who sets the first Goal', () => {
  const [ZERO, THREE, PLUS, MINUS] = [0, 3, 4, 5].map((i) => () => i / 6);
  const roll = (g, id, random) => act(g, id, { type: 'rollRed' }, 0, random);
  const setter = (g) => g.players[g.setter].id;

  let g = createMatch(PEOPLE, {}, 0);
  refused(() => go(g, 'a', 'goal', { cubes: [0] }), /not your turn/);
  roll(g, 'a', PLUS);
  refused(() => roll(g, 'a', THREE), /no roll/);
  roll(g, 'b', ZERO);
  roll(g, 'c', MINUS);
  assert.deepEqual([g.phase, g.shake, setter(g)], ['goal', 1, 'b'], '0 beats + and −');

  // Tied leaders roll again; everyone rolling signs is a tie too.
  g = createMatch(PEOPLE, {}, 0);
  roll(g, 'a', THREE);
  roll(g, 'b', ZERO);
  roll(g, 'c', THREE);
  assert.deepEqual([g.phase, g.opening.at(-1).rollers], ['opening', ['a', 'c']]);
  refused(() => roll(g, 'b', THREE), /no roll/);
  roll(g, 'a', PLUS);
  roll(g, 'c', MINUS);
  assert.deepEqual(g.opening.at(-1).rollers, ['a', 'c']);
  roll(g, 'c', ZERO);
  roll(g, 'a', PLUS);
  assert.equal(setter(g), 'c');

  // Whoever does not roll in time has it done for them.
  g = createMatch(PEOPLE.slice(0, 2), {}, 0);
  roll(g, 'a', ZERO);
  assert.ok(tick(g, 30_000, THREE));
  assert.deepEqual([g.phase, setter(g)], ['goal', 'b']);

  // Leaving during the roll-off.
  g = createMatch(PEOPLE, {}, 0);
  roll(g, 'a', ZERO);
  roll(g, 'b', THREE);
  removePlayer(g, 'c', 0);
  assert.deepEqual([g.phase, setter(g)], ['goal', 'b']);
  g = createMatch(PEOPLE.slice(0, 2), {}, 0);
  removePlayer(g, 'a', 0);
  assert.equal(g.phase, 'over');
});

test('a player who has to write may forfeit', () => {
  // Two players: the shake ends at once and the challenge stands.
  let g = setGoal(2);
  go(g, 'b', 'challenge', { kind: 'impossible' });
  refused(() => go(g, 'b', 'submit', { pass: true }), /may not write/);
  go(g, 'a', 'submit', { pass: true });
  assert.deepEqual([g.phase, score(g)], ['result', { a: 2, b: 6 }]);
  assert.deepEqual(g.writing.verdicts.a, { correct: false, reason: 'Forfeited.' });
  refused(() => go(g, 'a', 'submit', { pass: true }), /Nobody is writing/);

  // Three players: the others still get to answer.
  g = setGoal(3);
  go(g, 'b', 'challenge', { kind: 'impossible' });
  go(g, 'a', 'submit', { pass: true });
  assert.equal(g.phase, 'write');
  refused(() => go(g, 'a', 'submit', { pass: true }), /already answered/);
  go(g, 'c', 'submit', { pass: true });
  assert.equal(g.phase, 'result');
  assert.equal(score(g).a, 2);
});
