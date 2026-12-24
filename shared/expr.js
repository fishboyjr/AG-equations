// Evaluates expressions written with cubes and parentheses.
//
// A Solution is read with the usual order of operations: standardValue().
// An ungrouped Goal has no fixed order, so evaluate() returns the value of
// *every* legal grouping, and the caller decides what ambiguity means.
// The defaults are that √ and the number-of-factors × apply only to the numeral
// right behind them, and ! and color exponents only to the numeral right in
// front. When defaults collide, as in √9!, both readings count. Defaults bind
// what players write, but not how an ungrouped Goal may be interpreted.
//
// Symbols are strings, or { v, exp } for a cube worth something other than its
// face: v is a value, and exp marks a color exponent.
//
// Values are exact fractions where possible ({n, d} BigInts), and floats ({f})
// once an irrational root appears, so √2 × √2 still equals 2.

export const OPERATORS = new Set(['+', '−', '×', '÷', '^', '√', 'rem', 'log', 'lcm', 'gcf']);
const DIGITS = '0123456789TE'; // T and E are ten and eleven in bases above ten
export const isDigit = (s) => typeof s === 'string' && s.length === 1 && DIGITS.includes(s);

const MAX_BITS = 1024;
const MAX_WORK = 5000;
const MAX_TOKENS = 100;

class Undefined extends Error {}
class TooComplex extends Error {}

const abs = (x) => (x < 0n ? -x : x);
const bits = (x) => abs(x).toString(2).length;

export function frac(n, d = 1n) {
  if (d === 0n) throw new Undefined();
  if (d < 0n) [n, d] = [-n, -d];
  const shared = gcd(abs(n), d);
  n /= shared;
  d /= shared;
  if (bits(n) > MAX_BITS || bits(d) > MAX_BITS) throw new TooComplex();
  return { n, d };
}

function float(f) {
  if (!Number.isFinite(f)) throw new TooComplex();
  return { f };
}

export const toNumber = (v) => ('f' in v ? v.f : Number(v.n) / Number(v.d));
const isZero = (v) => ('f' in v ? Math.abs(v.f) < 1e-12 : v.n === 0n);

/** Is v 0, 1, 2, 3, …? Allows for rounding where irrational roots cancel out. */
export function isWholeNumber(v) {
  if (!('f' in v)) return isWhole(v);
  return Math.round(v.f) >= 0 && sameValue(v, frac(BigInt(Math.round(v.f))));
}

export function sameValue(a, b) {
  if (!('f' in a) && !('f' in b)) return a.n === b.n && a.d === b.d;
  const [x, y] = [toNumber(a), toNumber(b)];
  return Math.abs(x - y) <= 1e-10 * Math.max(1, Math.abs(x), Math.abs(y));
}

// Integer q-th root of x >= 0 if it is exact, otherwise null.
function exactRoot(x, q) {
  if (x < 2n || q === 1n) return x;
  if (q >= BigInt(bits(x))) return null;
  let r = 1n << (BigInt(bits(x)) / q + 1n);
  for (;;) {
    const next = ((q - 1n) * r + x / r ** (q - 1n)) / q;
    if (next >= r) break;
    r = next;
  }
  return r ** q === x ? r : null;
}

const isInt = (v) => !('f' in v) && v.d === 1n;
const isWhole = (v) => isInt(v) && v.n >= 0n;
const isCounting = (v) => isInt(v) && v.n > 0n;
const define = (ok) => {
  if (!ok) throw new Undefined();
};

function factorial(v) {
  define(isWhole(v));
  if (v.n > 170n) throw new TooComplex();
  let out = 1n;
  for (let i = 2n; i <= v.n; i++) out *= i;
  return frac(out);
}

function factorCount(v, limit) {
  define(isCounting(v) && Number(v.n) <= limit);
  if (v.n > 10n ** 12n) throw new TooComplex();
  let n = Number(v.n);
  let count = 1;
  for (let p = 2; p * p <= n; p++) {
    let power = 1;
    while (n % p === 0) {
      n /= p;
      power++;
    }
    count *= power;
  }
  return frac(BigInt(n > 1 ? count * 2 : count));
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function logarithm(a, b) {
  define(toNumber(a) > 0 && toNumber(b) > 0 && !sameValue(b, frac(1n)));
  const x = Math.log(toNumber(a)) / Math.log(toNumber(b));
  // Report it exactly when it is a simple fraction.
  for (let d = 1; d <= 12; d++) {
    const n = Math.round(x * d);
    if (Math.abs(x * d - n) > 1e-9 || Math.abs(n) > 1000) continue;
    const guess = frac(BigInt(n), BigInt(d));
    const check = power(b, guess);
    if (!('f' in check) && !('f' in a) && sameValue(check, a)) return guess;
  }
  return float(x);
}

function power(base, exp) {
  if (isZero(exp)) {
    if (isZero(base)) throw new Undefined();
    return frac(1n);
  }
  if (isZero(base)) {
    if (toNumber(exp) < 0) throw new Undefined();
    return frac(0n);
  }
  const negative = toNumber(base) < 0;
  if ('f' in exp) {
    if (negative) throw new Undefined();
    return float(toNumber(base) ** exp.f);
  }
  const { n: p, d: q } = exp;
  if (negative && q % 2n === 0n) throw new Undefined(); // not a real number
  if (!('f' in base)) {
    const n = exactRoot(abs(base.n), q);
    const d = exactRoot(base.d, q);
    if (n !== null && d !== null) {
      const e = abs(p);
      const size = (x) => (x === 1n ? 1n : BigInt(bits(x) - 1) * e);
      if (size(n) > MAX_BITS || size(d) > MAX_BITS) throw new TooComplex();
      const sign = negative && e % 2n === 1n ? -1n : 1n;
      const top = sign * n ** e;
      const bottom = d ** e;
      return p > 0n ? frac(top, bottom) : frac(bottom, top);
    }
  }
  const size = Math.abs(toNumber(base)) ** (Number(p) / Number(q));
  return float(negative && p % 2n !== 0n ? -size : size);
}

function apply(op, a, b, wholePowers) {
  switch (op) {
    case '^':
      define(!wholePowers || (isWhole(a) && isWhole(b)));
      return power(a, b);
    case '√': { // a√b is the a-th root of b
      define(!isZero(a) && (!wholePowers || (isCounting(a) && isWhole(b))));
      const root = power(b, apply('÷', frac(1n), a));
      define(!wholePowers || isWhole(root));
      return root;
    }
    case 'rem':
      define(isCounting(a) && isCounting(b) && a.n <= 1000n);
      return frac(a.n % b.n);
    case 'lcm':
      define(isCounting(a) && isCounting(b));
      return frac((a.n * b.n) / gcd(a.n, b.n));
    case 'gcf':
      define(isWhole(a) && isWhole(b) && a.n + b.n > 0n);
      return frac(gcd(a.n, b.n));
    case 'log': return logarithm(a, b);
    default:
  }
  if (op === '÷' && isZero(b)) throw new Undefined();
  if ('f' in a || 'f' in b) {
    const [x, y] = [toNumber(a), toNumber(b)];
    return float(op === '+' ? x + y : op === '−' ? x - y : op === '×' ? x * y : x / y);
  }
  switch (op) {
    case '+': return frac(a.n * b.d + b.n * a.d, a.d * b.d);
    case '−': return frac(a.n * b.d - b.n * a.d, a.d * b.d);
    case '×': return frac(a.n * b.n, a.d * b.d);
    default: return frac(a.n * b.d, a.d * b.n);
  }
}

const key = (v) => ('f' in v ? `~${v.f.toPrecision(11)}` : `${v.n}/${v.d}`);

// Join neighbouring digits, and any decimal point, into numerals.
function lex(symbols, maxDigits, base) {
  const toks = [];
  for (let i = 0; i < symbols.length; i++) {
    const s = symbols[i];
    if (isDigit(s) || s === '.') {
      let whole = 0n;
      let digits = 0;
      let places = null;
      for (; isDigit(symbols[i]) || symbols[i] === '.'; i++) {
        if (symbols[i] === '.') {
          if (places !== null) return { error: 'A number can have only one decimal point.' };
          places = 0;
          continue;
        }
        const d = DIGITS.indexOf(symbols[i]);
        if (d >= base) return { error: `${symbols[i]} is not a digit in base ${base}.` };
        whole = whole * BigInt(base) + BigInt(d);
        digits++;
        if (places !== null) places++;
      }
      i--;
      const limit = places === null ? maxDigits : 3;
      if (!digits) return { error: 'A decimal point needs a digit.' };
      if (digits > limit) return { error: limit === 1 ? 'Numerals here can have only one digit.' : `Numerals can have at most ${limit} digits.` };
      toks.push({ num: frac(whole, BigInt(base) ** BigInt(places ?? 0)) });
    } else if (typeof s === 'object') toks.push(s.exp ? { exp: s.v } : { num: s.v });
    else if (OPERATORS.has(s) || ['(', ')', '!'].includes(s)) toks.push({ sym: s });
    else return { error: 'It uses an unknown symbol.' };
  }
  return { toks };
}

// Why toks is not an expression. Multiplication is never implied: 2(5−1) needs its ×.
function incomplete(toks) {
  const implied = toks.some((t, i) => {
    const before = toks[i - 1];
    return before && (before.num || before.sym === ')' || before.sym === '!') && (t.num || t.sym === '(');
  });
  return implied ? 'An operation sign is missing. Use × to multiply.' : 'It is not a complete expression.';
}

/**
 * Returns { ok: false, error } if symbols are not a legal expression, otherwise
 * { ok: true, values, undefinedGrouping } with one entry per distinct value.
 */
export function evaluate(symbols, {
  maxDigits = 1, anyInterpretation = false, base = 10, factorsUpTo = 0, wholePowers = false,
} = {}) {
  const fail = (error) => ({ ok: false, error });
  if (!symbols.length) return fail('It is empty.');
  if (symbols.length > MAX_TOKENS) return fail('It is too long.');
  const { toks, error } = lex(symbols, maxDigits, base);
  if (error) return fail(error);

  const match = [];
  const stack = [];
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].sym === '(') stack.push(i);
    if (toks[i].sym === ')') {
      if (!stack.length) return fail('The parentheses do not match.');
      match[stack.pop()] = i;
    }
  }
  if (stack.length) return fail('The parentheses do not match.');

  let work = 0;
  const memoize = (fn) => {
    const memo = new Map();
    return (i, j) => {
      const id = i * 128 + j;
      if (!memo.has(id)) memo.set(id, fn(i, j));
      return memo.get(id);
    };
  };
  const isPrefix = (i) => toks[i].sym === '√' || (factorsUpTo > 0 && toks[i].sym === '×');
  const newResult = () => ({ vals: new Map(), undef: false });
  // Fill res with fn of every combination of the parts' values.
  function combine(res, parts, fn) {
    if (parts.some((p) => p.undef)) res.undef = true;
    const [first, second] = parts;
    for (const a of first.vals.values()) {
      for (const b of second ? second.vals.values() : [undefined]) {
        if (++work > MAX_WORK) throw new TooComplex();
        try {
          const v = fn(a, b);
          res.vals.set(key(v), v);
        } catch (e) {
          // When any reading will do, one that is too large to work out is skipped.
          const skip = e instanceof Undefined || (anyInterpretation && e instanceof TooComplex);
          if (!skip) throw e;
          res.undef = true;
        }
      }
    }
    return res;
  }
  const constant = (v) => ({ vals: new Map([[key(v), v]]), undef: false });

  // A color exponent, perhaps with ! or in parentheses. Null if it is not one.
  const exponent = memoize((i, j) => {
    if (i > j) return null;
    if (i === j) return toks[i].exp ? constant(toks[i].exp) : null;
    if (match[i] === j) return exponent(i + 1, j - 1);
    const inner = toks[j].sym === '!' && exponent(i, j - 1);
    return inner ? combine(newResult(), [inner], factorial) : null;
  });
  // Is toks[i..j] one numeral or group, with nothing but defaults attached?
  const isUnit = memoize((i, j) => {
    if (i > j) return false;
    if (i === j) return !!toks[i].num;
    if (match[i] === j) return true;
    if (isPrefix(i) && isUnit(i + 1, j)) return true;
    if (toks[j].sym === '!' && isUnit(i, j - 1)) return true;
    for (let s = i + 1; s <= j; s++) if (exponent(s, j) && isUnit(i, s - 1)) return true;
    return false;
  });
  const reaches = (i, j) => anyInterpretation || isUnit(i, j);

  // Every value of toks[i..j], or null if it is not an expression.
  const parse = memoize((i, j) => {
    if (i > j) return null;
    if (i === j) return toks[i].num ? constant(toks[i].num) : null;
    if (match[i] === j) return parse(i + 1, j - 1);
    let res = null;
    const add = (parts, fn) => {
      if (parts.every(Boolean)) res = combine(res ?? newResult(), parts, fn);
    };
    if (isPrefix(i) && reaches(i + 1, j)) {
      add([parse(i + 1, j)], toks[i].sym === '√'
        ? (v) => apply('√', frac(2n), v, wholePowers)
        : (v) => factorCount(v, factorsUpTo));
    }
    if (toks[j].sym === '!' && reaches(i, j - 1)) add([parse(i, j - 1)], factorial);
    for (let k = i; k <= j; k++) {
      if (k > i) {
        const exp = exponent(k, j);
        if (exp && reaches(i, k - 1)) add([parse(i, k - 1), exp], (a, b) => apply('^', a, b, wholePowers));
      }
      if (match[k] !== undefined) {
        k = match[k];
        continue;
      }
      const op = toks[k].sym;
      if (k === i || !OPERATORS.has(op) || (op === '√' && !reaches(k + 1, j))) continue;
      const left = parse(i, k - 1);
      if (left) add([left, parse(k + 1, j)], (a, b) => apply(op, a, b, wholePowers));
    }
    return res;
  });

  try {
    const res = parse(0, toks.length - 1);
    if (!res) return fail(incomplete(toks));
    return { ok: true, values: [...res.vals.values()], undefinedGrouping: res.undef };
  } catch (e) {
    if (e instanceof TooComplex) return fail('It is too large or ambiguous to evaluate. Add parentheses.');
    throw e;
  }
}

/**
 * The value of an expression under the usual order of operations: ! and color
 * exponents, then √ and ^ (from the right), then × ÷ and the other two-number
 * operations (from the left), then + − (from the left).
 */
export function standardValue(symbols, { maxDigits = 1, base = 10, factorsUpTo = 0, wholePowers = false } = {}) {
  const fail = (error) => ({ ok: false, error });
  if (!symbols.length) return fail('It is empty.');
  if (symbols.length > MAX_TOKENS) return fail('It is too long.');
  const { toks, error } = lex(symbols, maxDigits, base);
  if (error) return fail(error);

  let depth = 0;
  for (const t of toks) {
    if (t.sym === '(') depth++;
    if (t.sym === ')' && --depth < 0) break;
  }
  if (depth) return fail('The parentheses do not match.');

  let at = 0;
  const sym = () => toks[at]?.sym;
  const calc = (op, a, b) => apply(op, a, b, wholePowers);
  const close = () => {
    if (sym() !== ')') throw new SyntaxError();
    at++;
  };
  // A color exponent, perhaps with ! or in parentheses. Moves on only if it finds one.
  function exponent() {
    const start = at;
    let v = null;
    if (toks[at]?.exp) v = toks[at++].exp;
    else if (sym() === '(') {
      at++;
      v = exponent();
      if (v && sym() === ')') at++;
      else {
        at = start;
        return null;
      }
    }
    while (v && sym() === '!') {
      at++;
      v = factorial(v);
    }
    return v;
  }
  function unit() {
    if (sym() === '√') {
      at++;
      return calc('√', frac(2n), unit());
    }
    if (factorsUpTo > 0 && sym() === '×') {
      at++;
      return factorCount(unit(), factorsUpTo);
    }
    let v;
    if (sym() === '(') {
      at++;
      v = sum();
      close();
    } else if (toks[at]?.num) v = toks[at++].num;
    else throw new SyntaxError();
    for (;;) {
      const exp = exponent();
      if (exp) v = calc('^', v, exp);
      else if (sym() === '!') {
        at++;
        v = factorial(v);
      } else return v;
    }
  }
  function powers() {
    let v = unit();
    while (sym() === '√') {
      at++;
      v = calc('√', v, unit());
    }
    if (sym() !== '^') return v;
    at++;
    return calc('^', v, powers());
  }
  const leftToRight = (next, ops) => {
    let v = next();
    while (ops.includes(sym())) {
      const op = toks[at++].sym;
      v = calc(op, v, next());
    }
    return v;
  };
  const product = () => leftToRight(powers, ['×', '÷', 'rem', 'log', 'lcm', 'gcf']);
  function sum() {
    return leftToRight(product, ['+', '−']);
  }

  try {
    const value = sum();
    if (at < toks.length) throw new SyntaxError();
    return { ok: true, value };
  } catch (e) {
    if (e instanceof SyntaxError) return fail(incomplete(toks));
    if (e instanceof Undefined) return fail('It has no defined value.');
    if (e instanceof TooComplex) return fail('It is too large to work out.');
    throw e;
  }
}

export function formatValue(v) {
  if ('f' in v) return `≈ ${Number(v.f.toPrecision(8))}`;
  const n = v.n.toString().replace('-', '−');
  if (n.length > 24) return 'a very large number';
  return v.d === 1n ? n : `${n}/${v.d}`;
}

/** Do a and b differ by a nonzero multiple of k? */
export function differByMultiple(a, b, k) {
  if (sameValue(a, b)) return false;
  if (!('f' in a) && !('f' in b)) {
    const diff = apply('−', a, b);
    return diff.d === 1n && diff.n % BigInt(k) === 0n;
  }
  const steps = (toNumber(a) - toNumber(b)) / k;
  return Math.abs(steps - Math.round(steps)) < 1e-9 && Math.round(steps) !== 0;
}
