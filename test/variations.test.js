// Examples marked (rulebook) come from the 2026-27 tournament rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, goalProblem, goalTokens, splitGoal, usesOf } from '../shared/equation.js';
import { variationProblem, DIVISIONS, describe } from '../shared/variations.js';
import { begin } from './begin.js';
import { act, tick, RuleError } from '../shared/game.js';

// Build a mat from text. A cube is a face with optional marks after it:
//   7/ sideways   7~ upside down   7e exponent   1p2 power of the base
//   ÷r remainder  ÷l log  √L LCM  ^G GCF  ^T ten  √E eleven
// Adding a letter a, b... after = reuses the cube of that name: +=a ... +=a
function check(solution, goal, { division = 'elementary', v = {}, wild = null } = {}) {
  const cubes = [];
  const named = {};
  const read = (text) => (text.match(/[()!. ]|[0-9+\-×÷^√](?:=[a-z])?(?:p-?\d+|[/~erlLGTE])*/g) ?? []).map((part) => {
    if ('()!. '.includes(part)) return part;
    const [, face, , name, marks] = part.match(/^(.)(=(.))?(.*)$/);
    let id = named[name];
    if (id === undefined) {
      id = cubes.push({ id: cubes.length, face: face.replace('-', '−'), color: marks.includes('e') ? 'red' : 'blue' }) - 1;
      if (name) named[name] = id;
    }
    const t = { c: id };
    if (marks.includes('/')) t.sw = true;
    if (marks.includes('~')) t.ud = true;
    if (marks.includes('e')) t.exp = true;
    const p = marks.match(/p(-?\d+)/);
    if (p) t.p = Number(p[1]);
    const as = { r: 'rem', l: 'log', L: 'lcm', G: 'gcf', T: 'ten', E: 'eleven' }[marks.match(/[rlLGTE]/)?.[0]];
    if (as) t.as = as;
    return Object.keys(t).length > 1 ? t : id;
  });
  const paper = { solution: read(solution), goal: read(goal), wild };
  const id = (t) => (typeof t === 'object' ? t.c : t);
  const ids = (ts) => ts.filter((t) => typeof t !== 'string').map(id);
  const mat = {
    cubes, division,
    variations: Object.entries(v).map(([k, choice]) => (choice === true ? { id: k } : { id: k, choice })),
    goal: ids(paper.goal), goalTurns: {}, required: [], forbidden: [], permitted: [], resources: [...new Set(ids(paper.solution))],
  };
  for (const t of paper.goal) {
    if (t.sw || t.ud || ['rem', 'log'].includes(t.as)) mat.goalTurns[t.c] = { sw: t.sw, ud: t.ud, as: ['rem', 'log'].includes(t.as) ? t.as : undefined };
  }
  return judge(mat, 'impossible', paper);
}

const right = (s, g, o) => test(`${s} = ${g} is correct`, () => { const j = check(s, g, o); assert.ok(j.correct, j.reason); });
const wrong = (s, g, o, why = /./) => test(`${s} = ${g} is not correct`, () => { const j = check(s, g, o); assert.equal(j.correct, false); assert.match(j.reason, why); });

const M = 'middle', J = 'junior', S = 'senior';
// Sideways and upside-down
right('(3+2/)×2', '7', { v: { sideways: true } });
right('1÷3/', '3', { v: { sideways: true } }); // (rulebook)
right('0-(6×2~)', '12', { v: { upsideDown: true } });
right('(4-2/~)×2', '9-0', { division: J });
wrong('3+2/', '5', {}, /cannot be turned/);
wrong('62~', '4', { v: { upsideDown: true } });
// 0 wild
right('(0×6)-0', '15', { v: { wild: true }, wild: '3' }); // (rulebook)
right('(8×5)+0', '40', { v: { wild: true }, wild: '2' }); // (rulebook)
wrong('(9×5)-0', '40', { v: { wild: true }, wild: '5' }); // (rulebook)
wrong('302', '6', { v: { wild: true }, wild: '×' }, /cannot stand/);
right('302', '6', { division: M, v: { wild: true }, wild: '×' });
right('(9×3)×5', '1', { division: J, v: { wild: '×' }, wild: '−' }); // (rulebook)
// Factorial
right('(5×4)÷0!', '20', { v: { factorial: true } }); // (rulebook)
right('(8-5)!+2', '4!÷3', { v: { factorial: true } }); // (rulebook)
right('5+4', '9!÷8!', { v: { factorial: true } }); // (rulebook)
right('4+3!', '10', { v: { factorial: true } });
wrong('√9!', '6', { v: { factorial: true } }); // 9! comes first
right('(√9)!', '6', { v: { factorial: true } });
wrong('3!+2!+1!', '9', { v: { factorial: true } }, /two factorials/);
right('(3!+2!)+1!', '9', { v: { factorial: true, multipleOps: true } });
wrong('5!+1', '120', { division: J, v: { factorial: true, multipleOfK: 6 } });
wrong('5+1', '3!', { division: J, v: { factorial: true, multipleOfK: 6 } }, /cannot be put in the Goal/);
// Multiple operations, three operations
right('(2+=a3)+=a4', '9', { v: { multipleOps: true } });
wrong('(2+=a3)+=a4', '9', {}, /used twice/);
wrong('2=a+2=a', '4', { v: { multipleOps: true } }, /used twice/);
wrong('(2+3)+4', '9', { v: { threeOps: true } }, /three operation/);
right('((2+3)+4)-1', '8', { v: { threeOps: true } });
// Remainder, LCM, GCF, two-digit numerals
right('(3×5)÷r2', '1', { v: { remainder: true } }); // (rulebook)
right('(9^2)÷r5', '1', { v: { remainder: true } });
right('6√L8', '24', { v: { lcm: true } }); // (rulebook)
right('(2×3)√L(5+4)', '18', { v: { lcm: true } }); // (rulebook)
right('6√L√9', '6', { v: { lcm: true } }); // (rulebook)
wrong('0√L5', '0', { v: { lcm: true } });
right('8^G6', '2', { v: { gcf: true } }); // (rulebook)
right('(4×2)^G(6+3)', '1', { v: { gcf: true } }); // (rulebook)
right('12-3', '9', { v: { twoDigit: true } });
wrong('12-3', '9', {}, /one digit/);
// Elementary allows only whole powers and roots
wrong('2^(1-3)×4', '0+1');
right('2^(1-3)×4', '0+1', { division: M });
wrong('(√5)×(√5)', '5');
// Number of factors
right('×(6×2)', '6', { v: { factors: true } }); // (rulebook)
right('3××7', '6', { v: { factors: true } }); // (rulebook)
right('×4×2', '6', { v: { factors: true } }); // (rulebook)
right('××9+7', '9', { v: { factors: true } });
wrong('×(5^4)', '5', { v: { factors: true } }); // (rulebook)
right('×(5^4)', '5', { division: M, v: { factors: true } });
// Base
right('37+5', '6^2', { division: M, v: { base: 8 } }); // (rulebook)
right('34+5', '6^2', { division: M, v: { base: 9 } }); // (rulebook)
wrong('8+1', '11', { division: M, v: { base: 8 } }, /not a digit/);
right('^T+1', '√E', { division: J, v: { base: 12 } });
right('2×6', '1^T-^T', { division: J, v: { base: 12 } });
// Multiple of k
right('9+2', '5', { division: M, v: { multipleOfK: 6 } }); // (rulebook)
right('0-7', '5', { division: M, v: { multipleOfK: 6 } }); // (rulebook)
wrong('3+2', '5', { division: M, v: { multipleOfK: 6 } }); // (rulebook)
wrong('9+1', '5', { division: M, v: { multipleOfK: 6 } });
wrong('1+1', '20×70', { division: M, v: { multipleOfK: 6 } }, /limit/);
// Color exponents
right('52e', '25', { division: M, v: { exponent: 'red' } }); // (rulebook)
right('4+32e', '13', { division: M, v: { exponent: 'red' } }); // (rulebook)
right('52e3e', '25^3', { division: M, v: { exponent: 'red' } }); // (rulebook)
right('√52e', '5', { division: M, v: { exponent: 'red' } }); // both readings agree
right('4+3!2e', '40', { division: M, v: { exponent: 'red', factorial: true } }); // (rulebook)
right('43e!', '4^6', { division: M, v: { exponent: 'red', factorial: true } }); // 3! comes first
right('4(3e!)', '4^6', { division: M, v: { exponent: 'red', factorial: true } });
// Powers of the base
right('9+1p1', '19', { division: M, v: { powersOfBase: true } }); // (rulebook)
right('(4×1p-1)×2', '0+1', { division: M, v: { powersOfBase: true, base: 8 } });
// Senior
right('8÷l2', '3', { division: S, v: { log: true } });
right('((6×4)+1)÷l5', '2', { division: S, v: { log: true } }); // (rulebook)
right('(4÷l8)×3', '2+0', { division: S, v: { log: true } });
wrong('5÷l1', '1', { division: S, v: { log: true } }); // (rulebook)
right('5÷4', '1.25', { division: S, v: { decimalGoal: true } });
right('1÷2', '.5', { division: S, v: { decimalGoal: true } });
wrong('9×9', '125', { division: S, v: { decimalGoal: true } }, /at most 2/);

const PEOPLE = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }];
const start = (n, division, faces = []) => {
  const g = begin(PEOPLE.slice(0, n), { division });
  // Every cube shows 0 or 4 or 7 until told otherwise.
  faces.forEach((f, i) => { g.cubes[i].face = f; });
  return g;
};
const go = (g, id, type, rest = {}) => act(g, id, { type, ...rest }, 0, () => 0);
const refused = (fn, pattern) => assert.throws(fn, (e) => e instanceof RuleError && pattern.test(e.message));
const pickers = (g) => g.picks.map((p) => g.players[p.player].id + (p.optional ? '?' : '')).join(' ');

test('who picks variations', () => {
  assert.equal(start(2, 'basic').phase, 'goal');
  assert.equal(pickers(start(3, 'elementary')), 'a b c');
  assert.equal(pickers(start(2, 'middle')), 'a b b');
  assert.equal(pickers(start(2, 'senior')), 'a a? b b');
  assert.equal(pickers(start(3, 'senior')), 'a a? b b? c c?');
});

test('picking variations, then the Goal', () => {
  const g = start(2, 'middle', ['7', '+']);
  refused(() => go(g, 'b', 'vary', { variation: 'factorial' }), /not your turn/);
  refused(() => go(g, 'a', 'goal', { cubes: [0] }), /not your turn/);
  refused(() => go(g, 'a', 'vary', { variation: 'log' }), /not played/);
  refused(() => go(g, 'a', 'vary', { variation: 'constructor' }), /not played/);
  refused(() => go(g, 'a', 'vary', { variation: 'base', choice: 12 }), /Choose a value/);
  refused(() => go(g, 'a', 'vary', { variation: 'factors' }), /no effect/);
  refused(() => go(g, 'a', 'noMoreVariations'), /must pick/);
  go(g, 'a', 'vary', { variation: 'base', choice: 8 });
  refused(() => go(g, 'b', 'vary', { variation: 'base', choice: 9 }), /Already/);
  refused(() => go(g, 'b', 'vary', { variation: 'exponent', choice: 'purple' }), /Choose a value/);
  go(g, 'b', 'vary', { variation: 'upsideDown' });
  go(g, 'b', 'vary', { variation: 'factorial' });
  assert.deepEqual([g.phase, g.players[g.turn].id], ['goal', 'a']);
  refused(() => go(g, 'a', 'goal', { cubes: [{ c: 0, sw: true }] }), /cannot be turned/);
  go(g, 'a', 'goal', { cubes: [{ c: 0, ud: true }] });
  assert.deepEqual([g.goal, g.goalTurns], [[0], { 0: { ud: true } }]);
});

test('slow pickers lose points, then the pick', () => {
  const g = start(3, 'elementary');
  tick(g, 75_000);
  assert.deepEqual([g.phase, g.players[0].score, g.players[g.turn].id], ['vary', -1, 'a']);
  tick(g, 135_000);
  assert.deepEqual([g.players[0].score, g.players[g.turn].id], [-2, 'b']);
});

test('every variation offered is described and can be judged against', () => {
  for (const [division, { choose, always }] of Object.entries(DIVISIONS)) {
    const mat = { division, variations: [], cubes: [{ id: 0, face: '1', color: 'red' }, { id: 1, face: '×', color: 'blue' }, { id: 2, face: '÷', color: 'blue' }, { id: 3, face: '√', color: 'black' }, { id: 4, face: '^', color: 'green' }, { id: 5, face: '0', color: 'red' }] };
    for (const id of [...choose, ...always]) assert.ok(describe(id, division).text);
    for (const id of choose) assert.equal(variationProblem(mat, id, describe(id, division).choices?.[0]), null, `${division} ${id}`);
  }
});

test('Goals whose meaning is up to the writer are allowed; plain nonsense is not', () => {
  const cubes = ['7', '0', '7', '+'].map((face, id) => ({ id, face, color: 'red' }));
  const mat = (variations) => ({ division: 'middle', variations, cubes });
  assert.match(goalProblem([0, 1, 2], mat([])), /2 digits/);
  assert.equal(goalProblem([0, 1, 2], mat([{ id: 'wild' }])), null);
  assert.match(goalProblem([3, 0], mat([])), /complete/);
  assert.deepEqual(usesOf(1, mat([{ id: 'wild' }, { id: 'upsideDown' }]), { wild: '5' }), ['ud']);
});

test('spaces in the Goal group it for everyone', () => {
  const faces = ['2', '×', '3', '+', '5', '7', '+', '9', '4', '+', '7'];
  const set = (cubes) => {
    const g = start(2, 'basic', faces);
    go(g, 'a', 'goal', { cubes });
    go(g, 'b', 'challenge', { kind: 'impossible' });
    return g;
  };
  const answer = (cubes, solution, goal) => {
    const g = set(cubes);
    go(g, 'a', 'submit', { solution, goal });
    return g.writing.verdicts.a;
  };
  const [sixteen, eleven] = [[5, 6, 7], [8, 9, 10]]; // 7+9, 4+7
  const [open, loose] = [[0, 1, '(', 2, 3, 4, ')'], ['(', 0, 1, 2, ')', 3, 4]]; // 2×(3+5), (2×3)+5
  const right = [0, 1, ' ', 2, 3, 4];
  const left = [0, 1, 2, ' ', 3, 4];
  assert.equal(answer(right, sixteen, open).correct, true);
  assert.match(answer(right, eleven, loose).reason, /set with spaces/);
  assert.equal(answer(left, eleven, loose).correct, true);
  assert.match(answer(left, sixteen, open).reason, /set with spaces/);
  // Without spaces either reading will do.
  assert.equal(answer([0, 1, 2, 3, 4], sixteen, open).correct, true);
  assert.equal(answer([0, 1, 2, 3, 4], eleven, loose).correct, true);
  assert.deepEqual(goalTokens(set(right)), open);
  assert.deepEqual(goalTokens(set(left)), loose);
  // Spaces at the ends or doubled change nothing.
  assert.deepEqual(goalTokens(set([' ', 0, 1, ' ', ' ', 2, 3, 4, ' '])), open);
  const g = start(2, 'basic', ['2', '3', '+']);
  refused(() => go(g, 'a', 'goal', { cubes: [0, ' ', 1] }), /cannot split a number/);
});

test('which cubes a space holds together', () => {
  const written = (text, extra = {}) => {
    const faces = [...text].filter((c) => c !== ' ');
    let n = 0;
    const { cubes: goal, gaps } = splitGoal([...text].map((c) => (c === ' ' ? c : n++)));
    const mat = { division: 'middle', variations: [], goalTurns: {}, ...extra, goal, goalGaps: gaps, cubes: faces.map((face, id) => ({ id, face, color: 'red' })) };
    return goalTokens(mat).map((t) => (typeof t === 'string' ? t : faces[t])).join('');
  };
  assert.equal(written('√ 5+4 ×9'), '√(5+4)×9'); // (rulebook)
  assert.equal(written('4+ √9'), '4+(√9)');
  assert.equal(written('3 √8'), '3√8');
  assert.equal(written('17 +5'), '17+5');
  assert.equal(written('1+2 × 3+4'), '(1+2)×(3+4)');
  assert.equal(written('× 7^9+3', { variations: [{ id: 'factors' }] }), '×(7^9+3)'); // (rulebook)
});

// The writer does not have to group the Goal, only the Solution.
right('7+9', '2×3+5');
right('4+7', '2×3+5');
wrong('4+8', '2×3+5', {}, /but the Goal is (11 or 16|16 or 11)/);
right('8-5', '√4+5');
right('5+1', '3!÷2+1×3', { v: { factorial: true } });
wrong('2×3+5', '4×4', {}, /The Solution is 11/);
right('2×3+5', '6+5');
right('9+2', '2×2+1', { division: M, v: { multipleOfK: 6 } }); // 2×2+1 is 5

test('a hostile Goal is judged quickly', () => {
  const began = Date.now();
  check('1+1', '9!^9!^9!', { v: { factorial: true, multipleOps: true } });
  check('1+1', '99^99^99', { division: M, v: { factorial: true } });
  check('1+1', `99^99!!^9${'√'.repeat(80)}9`, { division: M, v: { factorial: true, multipleOps: true } });
  assert.ok(Date.now() - began < 1500, `took ${Date.now() - began}ms`);
});

// Spaces group a written Equation as they do a Goal
right('2× 3+5', '16');
right('2×3 +5', '11');
right('5+4 × 1+2', '27');
right('( 9- 4+2 )+1', '4');
right('(9- 4+2)+1', '4');
right('4+ √9', '7');
right('9-2', '2×3 +1');
right('7+9', '2× 3+5');
wrong('2×3+5', '16', {}, /The Solution is 11/);
wrong('1 2-3', '9', { v: { twoDigit: true } }, /cannot split/);
wrong('(2× 3+5', '16', {}, /parentheses do not match/);
wrong('2)× 3+5', '16', {}, /parentheses do not match/);

// Parentheses never multiply by themselves
right('2×(5-1)', '8');
for (const s of ['2(5-1)', '(5-1)2', '(4-2)(5-1)', '2 5-1', '5-1 (4-2)']) wrong(s, '8', {}, /Use × to multiply/);
wrong('2×4', '2(5-1)', {}, /Goal: .*Use × to multiply/);
wrong('3!(5-1)', '8', { v: { factorial: true } }, /Use × to multiply/);
wrong('2×', '8', {}, /not a complete expression/);

// A Goal must equal a whole number, and only its whole-number readings count
right('9+0', '√36+3', { division: M });
wrong('9-0', '√(36+3)', { division: M }, /must equal a whole number/);
wrong('8+0', '√36+3', { division: M }, /the Goal is 9\.$/);
wrong('1÷2', '2÷4', {}, /must equal a whole number/);
wrong('2-3', '1-2', {}, /must equal a whole number/);
test('only a Goal that can equal a whole number may be set', () => {
  const problem = (text, variations = []) => {
    const cubes = [...text].filter((c) => c !== ' ').map((face, id) => ({ id, face, color: 'blue' }));
    let id = 0;
    return goalProblem([...text].map((c) => (c === ' ' ? ' ' : id++)), { cubes, division: 'middle', variations });
  };
  for (const ok of ['√36+3', '5−5', '7', '6÷3', '√2×√2', '9−2+4']) assert.equal(problem(ok), null, ok);
  for (const bad of ['2÷4', '2−5', '√7', '√ 36+3', '7÷2']) assert.match(problem(bad) ?? 'allowed', /whole number/, bad);
  // The writer decides what a wild cube is, so the Goal may yet turn out whole.
  assert.equal(problem('7÷0', [{ id: 'wild' }]), null);
});

test('a table chooses how many variations are picked', () => {
  const PEOPLE = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }];
  const picks = (n, division, picking) => begin(PEOPLE.slice(0, n), { division, picking }).picks.map((p) => p.player).join('');
  for (const division of ['elementary', 'middle', 'junior', 'senior']) {
    assert.equal(picks(2, division, 'one'), '01', division);
    assert.equal(picks(3, division, 'one'), '012', division);
    assert.equal(begin(PEOPLE, { division, picking: 'off' }).phase, 'goal', division);
  }
  assert.equal(picks(2, 'elementary', 'official'), '011');
  assert.equal(begin(PEOPLE, { division: 'basic', picking: 'one' }).phase, 'goal');
});
// Turning picking off leaves the division's own number rules in place
wrong('(√7)×(√7)', '7', {}, /no defined value/);
right('(5÷2)×4', '6+4');
