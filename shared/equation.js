// Checks a written Equation against the mat. Shared by the server, which
// decides, and the browser, which warns about cube mistakes before submitting.
//
// A paper is { solution, goal, wild }. solution and goal are lists of tokens:
//   7                 the cube with id 7, at face value
//   { c: 7, ... }     the same cube, used specially:
//       sw, ud        turned sideways, upside down
//       exp           a color exponent
//       p: 2          a 1 worth base^2 (Powers of the base)
//       as            'rem' or 'log' (sideways ÷), 'lcm' (√), 'gcf' (^),
//                     'ten' (^) or 'eleven' (√)
//   '(' ')' '!' '.'   written in, not cubes
//   ' '               a gap, which groups the cubes on each side of it
// wild is the symbol that every wild cube stands for, or null.
import { MAX_GOAL_CUBES, MAX_GOAL_DIGITS, MIN_SOLUTION_CUBES } from './config.js';
import {
  evaluate, standardValue, isWholeNumber, sameValue, formatValue, differByMultiple, frac, toNumber, OPERATORS,
} from './expr.js';
import { rulesOf, wildMeanings } from './variations.js';

const isWritten = (t) => typeof t === 'string';
export const cubeOf = (t) => (typeof t === 'object' ? t.c : t);
export const cubesIn = (tokens) => tokens.filter((t) => !isWritten(t)).map(cubeOf);
const isNumeral = (face) => /^[0-9]$/.test(face);

const MAX_POWER = 12;
const NAMED = {
  rem: ['÷', (r) => r.remainder],
  log: ['÷', (r) => r.log],
  lcm: ['√', (r) => r.lcm],
  gcf: ['^', (r) => r.gcf],
  ten: ['^', (r) => r.base >= 11],
  eleven: ['√', (r) => r.base >= 12],
};

/** Rebuild a token from untrusted input, or return undefined. */
export function cleanToken(t, cubeCount) {
  const isId = (id) => Number.isInteger(id) && id >= 0 && id < cubeCount;
  if (isId(t) || ['(', ')', '!', '.', ' '].includes(t)) return t;
  if (!t || typeof t !== 'object' || !isId(t.c)) return undefined;
  const out = { c: t.c };
  for (const flag of ['sw', 'ud', 'exp']) if (t[flag] === true) out[flag] = true;
  if (Number.isInteger(t.p) && Math.abs(t.p) <= MAX_POWER && t.p !== 0) out.p = t.p;
  if (typeof t.as === 'string' && Object.hasOwn(NAMED, t.as)) out.as = t.as;
  return Object.keys(out).length > 1 ? out : t.c;
}

/** Ways a cube could be used, for offering to the player. Goal cubes keep the way they were turned. */
export function usesOf(id, mat, { inGoal = false, wild = null } = {}) {
  const r = rulesOf(mat);
  const cube = mat.cubes[id];
  const sym = cube.face === r.wild && wild ? wild : cube.face;
  const numeral = isNumeral(sym);
  const uses = [];
  if (!inGoal) {
    if (r.sideways && numeral && sym !== '0') uses.push('sw');
    if (r.upsideDown && numeral && sym !== '0') uses.push('ud');
    for (const as of ['rem', 'log']) if (NAMED[as][1](r) && sym === '÷') uses.push(as);
  }
  for (const as of ['lcm', 'gcf', 'ten', 'eleven']) if (NAMED[as][1](r) && sym === NAMED[as][0]) uses.push(as);
  if (numeral && cube.color === r.exponentColor) uses.push('exp');
  if (r.powersOfBase && sym === '1') uses.push('p');
  return uses;
}

/** Ways the Goal-setter can physically turn a cube. */
export function turnsOf(id, mat) {
  const r = rulesOf(mat);
  const { face } = mat.cubes[id];
  const turns = [];
  const numeral = isNumeral(face) && (face !== '0' || r.wild === '0');
  if (r.sideways && numeral) turns.push('sw');
  if (r.upsideDown && numeral) turns.push('ud');
  if (r.remainder && face === '÷') turns.push('rem');
  if (r.log && face === '÷') turns.push('log');
  return turns;
}

/** Turn tokens into symbols for the evaluator: { symbols } or { error }. */
function resolve(tokens, mat, r, wild) {
  const symbols = [];
  for (const t of tokens) {
    if (isWritten(t)) {
      if (t === '!' && !r.factorial) return { error: 'Factorial is not in play.' };
      symbols.push(t);
      continue;
    }
    const cube = mat.cubes[cubeOf(t)];
    let sym = cube.face === r.wild && wild ? wild : cube.face;
    const { sw, ud, exp, p, as } = typeof t === 'object' ? t : {};
    if (as) {
      const [face, allowed] = NAMED[as];
      if (sym !== face || !allowed(r)) return { error: `${sym} cannot be used that way.` };
      sym = { ten: 'T', eleven: 'E' }[as] ?? as;
    }
    if (!sw && !ud && !exp && !p) {
      symbols.push(sym);
      continue;
    }
    const digit = '0123456789TE'.indexOf(sym);
    if (digit < 0 || sym.length > 1) return { error: `${sym} cannot be turned or used as a number.` };
    if (digit >= r.base) return { error: `${sym} is not a digit in base ${r.base}.` };
    if ((sw && !r.sideways) || (ud && !r.upsideDown)) return { error: 'Cubes cannot be turned in this shake.' };
    if (sw && digit === 0) return { error: 'A 0 cannot be turned sideways.' };
    if (exp && cube.color !== r.exponentColor) return { error: `A ${cube.color} cube cannot be an exponent without ^.` };
    if (p && (sym !== '1' || !r.powersOfBase)) return { error: 'Only a 1 can stand for a power of the base.' };
    const size = p ? BigInt(r.base) ** BigInt(Math.abs(p)) : BigInt(digit);
    const flipped = !!sw !== (p < 0);
    const sign = ud ? -1n : 1n;
    symbols.push({ v: flipped ? frac(sign, size) : frac(sign * size), exp: !!exp });
  }
  return { symbols };
}

const options = (r, maxDigits) => ({
  maxDigits, base: r.base, factorsUpTo: r.factorsUpTo, wholePowers: r.wholePowers,
});

const NAMES = { rem: 'rem', log: 'log', lcm: 'LCM', gcf: 'GCF', ten: 'ten', eleven: 'eleven' };
export function textOf(tokens, mat) {
  return tokens.map((t) => {
    if (isWritten(t)) return t;
    const { face } = mat.cubes[cubeOf(t)];
    if (typeof t !== 'object') return face;
    if (t.as) return NAMES[t.as];
    return `${t.sw ? 'sideways ' : ''}${t.ud ? 'upside-down ' : ''}${face}`;
  }).join(' ').replace(/(\d) (?=\d( |$))/g, '$1');
}

/** Separate a Goal being set into its cubes and the positions that follow a gap. */
export function splitGoal(tokens) {
  const cubes = [];
  const gaps = new Set();
  for (const t of tokens) {
    if (t !== ' ') cubes.push(t);
    else if (cubes.length) gaps.add(cubes.length);
  }
  gaps.delete(cubes.length);
  return { cubes, gaps: [...gaps] };
}

/**
 * The parts of the Goal that its gaps hold together, as [first, last] positions.
 * 2× 3+5 holds 3+5 together. Operators at the edge of a part join it to the
 * next one, except a √ or number-of-factors × that starts a number.
 */
function goalGroups(mat, r, wild) {
  const symbols = mat.goal.map((id) => (mat.cubes[id].face === r.wild && wild ? wild : mat.cubes[id].face));
  const isOp = (i) => OPERATORS.has(symbols[i]);
  const isPrefix = (i) => (symbols[i] === '√' || (r.factorsUpTo > 0 && symbols[i] === '×')) && (i === 0 || isOp(i - 1));
  const edges = [0, ...(mat.goalGaps ?? []), symbols.length];
  const groups = [];
  for (let n = 1; n < edges.length; n++) {
    let [first, last] = [edges[n - 1], edges[n] - 1];
    while (last >= first && isOp(last)) last--;
    while (first <= last && isOp(first) && !isPrefix(first)) first++;
    const whole = first === 0 && last === symbols.length - 1;
    if (!whole && symbols.some((_, i) => i >= first && i <= last && isOp(i))) groups.push([first, last]);
  }
  return groups;
}

/** The Goal as an Equation-writer should start from it, its groups in parentheses. */
export function goalTokens(mat) {
  const groups = goalGroups(mat, rulesOf(mat), null);
  return mat.goal.flatMap((id, i) => [
    ...groups.filter(([first]) => first === i).map(() => '('),
    mat.goalTurns[id] ? { c: id, ...mat.goalTurns[id] } : id,
    ...groups.filter(([, last]) => last === i).map(() => ')'),
  ]);
}

// Which runs of cubes have parentheses exactly around them, as "first-last".
function parenthesized(tokens) {
  const runs = new Set();
  const open = [];
  let count = 0;
  for (const t of tokens) {
    if (t === '(') open.push(count);
    else if (t === ')') runs.add(`${open.pop()}-${count - 1}`);
    else if (!isWritten(t)) count++;
  }
  return runs;
}

/** What is wrong with a Goal being set, or null. tokens may carry turns and gaps. */
export function goalProblem(given, mat) {
  const { cubes: tokens, gaps } = splitGoal(given);
  if (!tokens.length) return 'Put at least one cube in the Goal.';
  if (tokens.length > MAX_GOAL_CUBES) return `A Goal can have at most ${MAX_GOAL_CUBES} cubes.`;
  const r = rulesOf(mat);
  for (const t of tokens) {
    if (isWritten(t)) return 'Only cubes can go in the Goal.';
    if (typeof t !== 'object') continue;
    const { c, ...turn } = t;
    const [how, ...more] = Object.keys(turn).map((k) => (k === 'as' ? turn.as : k));
    if (more.length || !turnsOf(c, mat).includes(how)) return 'That cube cannot be turned that way.';
  }
  const isPlainDigit = (t) => {
    const { face } = mat.cubes[cubeOf(t)];
    return isNumeral(face) && face !== r.wild;
  };
  if (gaps.some((i) => isPlainDigit(tokens[i - 1]) && isPlainDigit(tokens[i]))) return 'A space cannot split a number or stand for ×. Use × to multiply.';
  const grouped = goalTokens({
    ...mat,
    goal: tokens.map(cubeOf),
    goalGaps: gaps,
    goalTurns: Object.fromEntries(tokens.filter((t) => typeof t === 'object').map(({ c, ...turn }) => [c, turn])),
  });
  const res = evaluate(resolve(grouped, mat, r, null).symbols ?? [], { ...options(r, MAX_GOAL_DIGITS), anyInterpretation: true });
  if (res.ok && res.values.some(isWholeNumber)) return null;
  // Some variations let the Equation-writer decide what a cube means, so a Goal
  // that fails at face value may still be legal. Opponents can challenge it.
  const open = cubesIn(tokens).some((id) => mat.cubes[id].face === r.wild || usesOf(id, mat, { inGoal: true }).length);
  if (open || r.decimalGoal || r.goalFactorials) return null;
  if (res.ok && res.values.length) return 'The Goal must equal a whole number: 0, 1, 2, 3 and so on.';
  return `That is not a legal Goal. ${res.error ?? 'It has no defined value.'}`;
}

/**
 * Mistakes in which cubes were used. Says nothing about the arithmetic.
 * mat: the match, or anything with its cubes, sections, goalTurns and variations
 * mode: 'now' | 'impossible' | 'last' | 'nogoal'
 */
export function cubeProblem(mat, mode, { solution, goal, wild = null }) {
  const r = rulesOf(mat);
  const used = cubesIn(solution);
  const distinct = [...new Set(used)];
  const goalCubes = cubesIn(goal);
  const symbol = (id) => (mat.cubes[id].face === r.wild && wild ? wild : mat.cubes[id].face);
  if (wild !== null && !wildMeanings(r).includes(wild)) return 'The wild cube cannot stand for that.';

  const reused = used.filter((id, i) => used.indexOf(id) !== i);
  if (reused.some((id) => !r.multipleOps || isNumeral(symbol(id)))
    || solution.some((t) => ['ten', 'eleven'].includes(t.as) && reused.includes(t.c))
    || new Set(goalCubes).size !== goalCubes.length
    || goalCubes.some((id) => used.includes(id))) return 'A cube is used twice.';
  if (distinct.length < MIN_SOLUTION_CUBES) return `A Solution needs at least ${MIN_SOLUTION_CUBES} cubes.`;

  if (solution.includes('.')) return 'Decimal points can only go in the Goal.';
  if (goal.includes('.') && !r.decimalGoal) return 'Decimal in Goal is not in play.';
  const count = (tokens) => tokens.filter((t) => t === '!').length;
  if (count(goal) && !r.goalFactorials) return 'A factorial cannot be put in the Goal.';
  if (count(goal) > 2 || (!r.multipleOps && count(goal) + count(solution) > 2)) return 'Only two factorials can be used.';

  if (mode === 'nogoal') {
    if ([...used, ...goalCubes].some((id) => !mat.resources.includes(id))) return 'Only cubes in Resources can be used.';
    if (!goalCubes.length) return 'Write a Goal too.';
    if (goalCubes.length > MAX_GOAL_CUBES) return `A Goal can have at most ${MAX_GOAL_CUBES} cubes.`;
    if (goal.some((t) => t.sw && t.ud)) return 'A Goal cube cannot be both sideways and upside down.';
    return null;
  }
  if (goalCubes.join() !== mat.goal.join()) return 'The Goal cubes cannot be changed, only grouped.';
  for (const t of goal) {
    if (isWritten(t)) continue;
    const set = mat.goalTurns?.[cubeOf(t)] ?? {};
    const turned = (as) => (['rem', 'log'].includes(as) ? as : undefined);
    if (!!t.sw !== !!set.sw || !!t.ud !== !!set.ud || turned(t.as) !== turned(set.as)) return 'Goal cubes cannot be turned.';
  }
  const runs = parenthesized(goal);
  if (goalGroups(mat, r, wild).some((run) => !runs.has(run.join('-')))) {
    return 'The Goal was set with spaces. Keep the cubes that are together in parentheses.';
  }
  if (mat.required.some((id) => !used.includes(id))) return 'Every cube in Required must be used.';
  if (used.some((id) => mat.forbidden.includes(id))) return 'Cubes in Forbidden cannot be used.';
  const extra = distinct.filter((id) => !mat.required.includes(id) && !mat.permitted.includes(id));
  if (extra.some((id) => !mat.resources.includes(id))) return 'Only cubes on the mat can be used.';
  if (mode === 'now' && extra.length > 1) return 'After a Now challenge, only one cube can come from Resources.';
  return null;
}

/**
 * Replace gaps with the parentheses they stand for, separately inside each pair
 * of parentheses already written: 2× 3+5 becomes 2×(3+5).
 * Returns null if a gap splits a number.
 */
function expandGaps(tokens, mat, r, wild) {
  if (!tokens.includes(' ')) return tokens;
  const symbol = (t) => {
    if (!t || isWritten(t)) return t;
    const { face } = mat.cubes[cubeOf(t)];
    return face === r.wild && wild ? wild : face;
  };
  const isOp = (item) => !!item && item.length === 1 && OPERATORS.has(symbol(item[0]));
  const isDigit = (item) => !!item && item.length === 1 && typeof item[0] === 'number' && isNumeral(symbol(item[0]));
  let at = 0;
  let split = false;
  // Reads one level. Items are lists of tokens: a cube, or a whole (group).
  function level() {
    const items = [];
    const gaps = new Set();
    for (; at < tokens.length && tokens[at] !== ')'; at++) {
      if (tokens[at] === ' ') gaps.add(items.length);
      else if (tokens[at] === '(') {
        at++;
        const inner = level();
        items.push(at < tokens.length ? ['(', ...inner, ')'] : ['(', ...inner]);
      } else items.push([tokens[at]]);
    }
    const isPrefix = (i) => ['√', r.factorsUpTo > 0 && '×'].includes(symbol(items[i][0])) && (i === 0 || isOp(items[i - 1]));
    const edges = [0, ...[...gaps].filter((i) => i > 0 && i < items.length), items.length];
    const out = [];
    for (let n = 1; n < edges.length; n++) {
      const [from, to] = [edges[n - 1], edges[n]];
      if (from > 0 && isDigit(items[from - 1]) && isDigit(items[from])) split = true;
      let [first, last] = [from, to - 1];
      while (last >= first && isOp(items[last])) last--;
      while (first <= last && isOp(items[first]) && !isPrefix(first)) first++;
      const wrap = edges.length > 2 && items.slice(first, last + 1).some(isOp);
      for (let i = from; i < to; i++) {
        if (wrap && i === first) out.push('(');
        out.push(...items[i]);
        if (wrap && i === last) out.push(')');
      }
    }
    return out;
  }
  const out = level();
  // Leftovers follow an unmatched ")", which is reported as such later.
  return split ? null : [...out, ...tokens.slice(at).filter((t) => t !== ' ')];
}

function read(mat, mode, given) {
  const expand = (tokens) => expandGaps(tokens, mat, rulesOf(mat), given.wild ?? null);
  const paper = { ...given, solution: expand(given.solution), goal: expand(given.goal) };
  if (!paper.solution || !paper.goal) return { problem: 'A space cannot split a number or stand for ×. Use × to multiply.' };
  const problem = cubeProblem(mat, mode, paper);
  if (problem) return { problem };
  const r = rulesOf(mat);
  const sides = {};
  for (const [side, name, digits] of [['solution', 'Solution', r.solutionDigits], ['goal', 'Goal', MAX_GOAL_DIGITS]]) {
    const { symbols, error } = resolve(paper[side], mat, r, paper.wild ?? null);
    if (error) return { problem: `${name}: ${error}` };
    if (side === 'solution' && r.threeOps && symbols.filter((s) => s === '!' || OPERATORS.has(s)).length < 3) {
      return { problem: 'The Solution needs at least three operation signs.' };
    }
    if (side === 'solution') {
      const res = standardValue(symbols, options(r, digits));
      if (!res.ok) return { problem: `${name}: ${res.error}` };
      sides.solution = res.value;
    } else {
      // The writer need not group the Goal: any reading of it will do.
      const res = evaluate(symbols, { ...options(r, digits), anyInterpretation: true });
      if (!res.ok) return { problem: `${name}: ${res.error}` };
      if (!res.values.length) return { problem: `${name}: It has no defined value.` };
      // Decimal in Goal is the one variation meant to allow other numbers.
      sides.goals = symbols.includes('.') ? res.values : res.values.filter(isWholeNumber);
      if (!sides.goals.length) return { problem: 'Goal: It must equal a whole number.' };
    }
  }
  return { rules: r, ...sides };
}

/** The whole numbers a Goal written this way can equal, as ordinary numbers. */
export function goalReadings(mat, goal, wild = null) {
  const r = rulesOf(mat);
  const { symbols } = resolve(goal, mat, r, wild);
  const res = symbols && evaluate(symbols, { ...options(r, MAX_GOAL_DIGITS), anyInterpretation: true });
  return res?.ok ? res.values.filter(isWholeNumber).map(toNumber).filter((v) => !r.goalLimit || v <= r.goalLimit) : [];
}

/** Problems with how the Equation is written, without revealing its value. */
export const writingProblem = (mat, mode, paper) => read(mat, mode, paper).problem ?? null;

/** Full verdict: { correct, reason }. */
export function judge(mat, mode, paper) {
  const { problem, rules: r, solution, goals } = read(mat, mode, paper);
  if (problem) return { correct: false, reason: problem };
  const s = formatValue(solution);
  const list = goals.slice(0, 4).map(formatValue).join(' or ') + (goals.length > 4 ? ' or others' : '');
  const ten = r.base === 10 ? '' : ' in base ten';
  const allowed = goals.filter((v) => !r.goalLimit || Math.abs(toNumber(v)) <= r.goalLimit);
  if (!allowed.length) return { correct: false, reason: `The Goal is ${list}${ten}, beyond the limit of ${r.goalLimit}.` };
  if (r.k) {
    const match = allowed.find((v) => differByMultiple(solution, v, r.k));
    const correct = match !== undefined;
    return { correct, reason: `The Solution is ${s} and the Goal is ${correct ? formatValue(match) : list}${ten}, which ${correct ? 'differ' : 'do not differ'} by a multiple of ${r.k}.` };
  }
  if (allowed.some((v) => sameValue(solution, v))) return { correct: true, reason: `Both sides equal ${s}${ten}.` };
  return { correct: false, reason: `The Solution is ${s}, but the Goal is ${list}${ten}.` };
}
