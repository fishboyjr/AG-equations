// Finds Solutions for the computer players. It works in ordinary floating-point
// numbers for speed, then has the real judge confirm anything it finds.
import { judge, goalTokens, goalReadings } from '../shared/equation.js';
import { rulesOf } from '../shared/variations.js';

const MAX_VALUE = 1e7;
const MAX_SETS = 1500; // sets of cubes tried at each size
const FACTORIALS = { 0: 1, 3: 6, 4: 24, 5: 120, 6: 720 };

const isDigit = (face) => face >= '0' && face <= '9';
const isInt = Number.isInteger;
const tidy = (v) => {
  const whole = Math.round(v);
  return Math.abs(v - whole) < 1e-9 ? whole : v;
};
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function countFactors(n) {
  let count = 0;
  for (let i = 1; i * i <= n; i++) if (n % i === 0) count += i * i === n ? 1 : 2;
  return count;
}

// a op b, or NaN where Equations does not define it.
function calc(op, a, b, whole) {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? NaN : a / b;
    case '^':
      if (whole && !(isInt(a) && isInt(b) && a >= 0 && b >= 0)) return NaN;
      if ((a === 0 && b <= 0) || (a < 0 && !isInt(b))) return NaN;
      return a ** b;
    case '√': {
      if (a === 0 || (whole && !(isInt(a) && isInt(b) && a > 0 && b >= 0))) return NaN;
      if (b === 0) return a > 0 ? 0 : NaN;
      if (b < 0 && !(isInt(a) && a % 2)) return NaN;
      const root = tidy(Math.sign(b) * Math.abs(b) ** (1 / a));
      return whole && !isInt(root) ? NaN : root;
    }
    default:
      if (!isInt(a) || !isInt(b) || a <= 0 || b <= 0) return NaN;
      if (op === 'rem') return a <= 1000 ? a % b : NaN;
      if (op === 'lcm') return (a * b) / gcd(a, b);
      if (op === 'gcf') return gcd(a, b);
      return b === 1 ? NaN : Math.log(a) / Math.log(b); // log
  }
}

// --- Writing an answer out ----------------------------------------------------

// Parentheses go only where the usual order of operations needs them.
function write(node) {
  if (node.tokens) return node.tokens;
  const { op, token, a, b } = node;
  const wrap = (part, bare) => (part.tokens || bare.includes(level(part)) ? write(part) : ['(', ...write(part), ')']);
  if (op === '!') return [...wrap(a, []), '!'];
  if (op === 'exp') return [...wrap(a, []), token];
  if (!a) return [token, ...wrap(b, [])];
  if (op === '+' || op === '−') return [...wrap(a, ['sum', 'product']), token, ...wrap(b, ['product'])];
  if (op === '×' || op === '÷') return [...wrap(a, ['product']), token, ...wrap(b, [])];
  return [...wrap(a, []), token, ...wrap(b, [])];
}
function level({ op, a }) {
  if (!a) return 'other';
  return { '+': 'sum', '−': 'sum', '×': 'product', '÷': 'product' }[op] ?? 'other';
}

// --- Searching ----------------------------------------------------------------

/**
 * Look for a Solution to the Goal on the mat.
 * mode: 'now' | 'impossible' | 'last'. knows: ids of variations the player can use.
 * budget: how many steps to spend. smallest: fewest cubes to start looking at.
 * Returns { paper, cubes } or null.
 */
export function solve(mat, mode, { knows, budget, most = 9, smallest = 2, random = Math.random }) {
  const r = rulesOf(mat);
  const can = (id) => knows.includes(id);
  const goal = goalTokens(mat);
  // What the wild cube stands for: itself, then digits in any order.
  const wilds = [null];
  const inReach = [...mat.goal, ...mat.required, ...mat.permitted, ...mat.resources];
  if (r.wild && can('wild') && inReach.some((id) => mat.cubes[id].face === r.wild)) {
    wilds.push(...shuffle([...'123456789'].filter((d) => Number(d) < r.base), random));
  }
  const share = Math.ceil(budget / wilds.length);
  for (const wild of wilds) {
    const targets = goalReadings(mat, goal, wild);
    if (!targets.length) continue;
    const found = search({ mat, mode, r, can, goal, wild, targets, most, smallest, random, left: share });
    if (found) return found;
  }
  return null;
}

function search(s) {
  const { mat, mode, r, can, wild, random } = s;
  const symbol = (id) => (mat.cubes[id].face === r.wild && wild ? wild : mat.cubes[id].face);
  const isExp = (id) => mat.cubes[id].color === r.exponentColor && can('exponent');
  const usable = (id) => !isDigit(symbol(id)) || Number(symbol(id)) < r.base;
  if (!mat.required.every(usable)) return null;

  // Cubes that look alike are interchangeable, so only their kind matters.
  const kinds = new Map();
  const add = (id, free) => {
    if (!usable(id)) return;
    const key = `${symbol(id)}${isExp(id) ? 'e' : ''}`;
    if (!kinds.has(key)) kinds.set(key, { free: [], spare: [] });
    kinds.get(key)[free ? 'free' : 'spare'].push(id);
  };
  mat.permitted.forEach((id) => add(id, true));
  mat.resources.forEach((id) => add(id, false));
  const list = shuffle([...kinds.values()], random);
  const spareLimit = mode === 'now' ? 1 : Infinity;

  // Can these cubes make one expression? Each two-number operation joins two numbers.
  const joins = (ids) => {
    let [digits, ops, exps, prefixes] = [0, 0, 0, 0];
    for (const id of ids) {
      const sym = symbol(id);
      if (isDigit(sym)) {
        digits++;
        if (isExp(id)) exps++;
      } else {
        ops++;
        if (sym === '√' || (sym === '×' && r.factorsUpTo > 0 && can('factors'))) prefixes++;
      }
    }
    if (!digits || (r.threeOps && ops < 3)) return false;
    const pairs = r.solutionDigits === 2 && can('twoDigit') ? Math.floor(digits / 2) : 0;
    const repeats = r.multipleOps && can('multipleOps') && ops ? 2 : 0;
    return ops - prefixes <= digits - 1 && digits - 1 - pairs - exps - repeats <= ops;
  };

  for (let size = Math.max(s.smallest, mat.required.length, 2); size <= Math.max(s.most, mat.required.length + 2); size++) {
    const sets = [];
    const choose = (k, ids, spares) => {
      if (sets.length >= MAX_SETS) return;
      if (ids.length === size) {
        if (joins(ids)) sets.push(ids);
        return;
      }
      if (k === list.length) return;
      const { free, spare } = list[k];
      for (let n = 0; ids.length + n <= size && n <= free.length + spare.length; n++) {
        const extra = Math.max(0, n - free.length);
        if (spares + extra > spareLimit) break;
        choose(k + 1, [...ids, ...free.slice(0, n), ...spare.slice(0, extra)], spares + extra);
      }
    };
    choose(0, mat.required, 0);
    for (const ids of shuffle(sets, random)) {
      const found = arrange(s, ids, symbol, isExp);
      if (found) return found;
      if (s.left <= 0) return null;
    }
  }
  return null;
}

// Try to build a Solution out of exactly these cubes.
function arrange(s, ids, symbol, isExp) {
  const { mat, mode, r, can, goal, wild, targets, random } = s;
  const nodes = [];
  const ops = [];
  for (const id of ids) {
    const sym = symbol(id);
    if (!isDigit(sym)) {
      const uses = [[sym, id]];
      if (sym === '÷' && r.remainder && can('remainder')) uses.push(['rem', { c: id, as: 'rem' }]);
      if (sym === '÷' && r.log && can('log')) uses.push(['log', { c: id, as: 'log' }]);
      if (sym === '√' && r.lcm && can('lcm')) uses.push(['lcm', { c: id, as: 'lcm' }]);
      if (sym === '^' && r.gcf && can('gcf')) uses.push(['gcf', { c: id, as: 'gcf' }]);
      ops.push({ sym, id, uses });
      continue;
    }
    const v = Number(sym);
    const forms = [{ v, tokens: [id] }];
    if (r.sideways && can('sideways') && v > 1) forms.push({ v: 1 / v, tokens: [{ c: id, sw: true }] });
    if (r.upsideDown && can('upsideDown') && v) forms.push({ v: -v, tokens: [{ c: id, ud: true }] });
    if (r.powersOfBase && can('powersOfBase') && v === 1) forms.push({ v: r.base, tokens: [{ c: id, p: 1 }] }, { v: 1 / r.base, tokens: [{ c: id, p: -1 }] });
    nodes.push({ digit: v, id, exp: isExp(id), forms });
  }
  const fits = r.k
    ? (v) => targets.some((t) => v !== t && Math.abs((v - t) / r.k - Math.round((v - t) / r.k)) < 1e-9)
    : (v) => targets.some((t) => Math.abs(v - t) < 1e-9 * Math.max(1, Math.abs(t)));
  const repeats = r.multipleOps && can('multipleOps') ? 2 : 0;
  const pairs = r.solutionDigits === 2 && can('twoDigit');
  const prefixFactors = r.factorsUpTo > 0 && can('factors');
  const made = (v, node) => ({ forms: [{ ...node, v: tidy(v) }] });

  function step(parts, signs, marks, spare) {
    if (--s.left < 0) return null;
    if (parts.length === 1 && !signs.some((o) => !o.used)) {
      for (const form of parts[0].forms) {
        if (!fits(form.v)) continue;
        const paper = { solution: write(form), goal, wild };
        if (judge(mat, mode, paper).correct) return { paper, cubes: ids };
      }
    }
    const without = (...gone) => parts.filter((p) => !gone.includes(p));
    const moves = [];
    const order = shuffle(parts, random);
    for (const a of order) {
      for (const b of order) {
        if (a === b) continue;
        for (const o of signs) {
          if (o.used && !spare) continue;
          if (signs.some((x) => x.sym === o.sym && x.used === o.used && x.id < o.id)) continue; // a twin
          for (const [op, token] of o.uses) {
            if ((op === '+' || op === '×' || op === 'lcm' || op === 'gcf') && parts.indexOf(a) > parts.indexOf(b)) continue;
            moves.push([a, b, o, op, token]);
          }
        }
        if (pairs && a.digit > 0 && b.digit !== undefined) moves.push([a, b, null, 'pair']);
        if (b.exp) moves.push([a, b, null, 'exp', { c: b.id, exp: true }]);
      }
      for (const o of signs) if (!o.used && (o.sym === '√' || (o.sym === '×' && prefixFactors))) moves.push([null, a, o, o.sym, o.id]);
      if (marks > 0) moves.push([a, null, null, '!']);
    }
    for (const [a, b, o, op, token] of shuffle(moves, random)) {
      const after = !o ? signs : !repeats ? signs.filter((x) => x !== o) : signs.map((x) => (x === o ? { ...o, used: true } : x));
      const next = (node, v) => step([...without(a, b), made(v, node)], after, op === '!' ? marks - 1 : marks, o?.used ? spare - 1 : spare);
      if (op === 'pair') {
        const found = next({ tokens: [a.id, b.id] }, a.digit * r.base + b.digit);
        if (found) return found;
      } else {
        for (const x of (a ?? { forms: [null] }).forms) {
          for (const y of op === 'exp' ? [b.forms[0]] : (b ?? { forms: [null] }).forms) {
            let v;
            if (op === '!') v = FACTORIALS[x.v] ?? NaN;
            else if (op === 'exp') v = calc('^', x.v, y.v, r.wholePowers);
            else if (x) v = calc(op, x.v, y.v, r.wholePowers);
            else if (op === '√') v = calc('√', 2, y.v, r.wholePowers);
            else v = isInt(y.v) && y.v > 0 && y.v <= Math.min(r.factorsUpTo, 5000) ? countFactors(y.v) : NaN;
            if (!(Math.abs(v) <= MAX_VALUE)) continue;
            const found = next({ op, token, a: x, b: y }, v);
            if (found) return found;
            if (s.left <= 0) return null;
          }
        }
      }
      if (s.left <= 0) return null;
    }
    return null;
  }
  return step(nodes, ops, r.factorial && can('factorial') ? 1 : 0, repeats);
}
