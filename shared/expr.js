// Evaluates expressions written with cubes and parentheses.
//
// Equations has no default order of operations: a checker may group an
// ungrouped expression any way they like. So evaluate() returns the value of
// *every* legal grouping, and the caller decides what ambiguity means.
// The one default is that √ applies only to the numeral right behind it. That
// binds what players write, but not how an ungrouped Goal may be interpreted.
//
// Values are exact fractions where possible ({n, d} BigInts), and floats ({f})
// once an irrational root appears, so √2 × √2 still equals 2.

export const OPERATORS = new Set(['+', '−', '×', '÷', '^', '√']);
export const isDigit = (s) => typeof s === 'string' && /^[0-9]$/.test(s);

const MAX_BITS = 1024;
const MAX_WORK = 5000;
const MAX_TOKENS = 100;

class Undefined extends Error {}
class TooComplex extends Error {}

const abs = (x) => (x < 0n ? -x : x);
const bits = (x) => abs(x).toString(2).length;

function frac(n, d = 1n) {
  if (d === 0n) throw new Undefined();
  if (d < 0n) [n, d] = [-n, -d];
  let [a, b] = [abs(n), d];
  while (b) [a, b] = [b, a % b];
  n /= a;
  d /= a;
  if (bits(n) > MAX_BITS || bits(d) > MAX_BITS) throw new TooComplex();
  return { n, d };
}

function float(f) {
  if (!Number.isFinite(f)) throw new TooComplex();
  return { f };
}

export const toNumber = (v) => ('f' in v ? v.f : Number(v.n) / Number(v.d));
const isZero = (v) => ('f' in v ? Math.abs(v.f) < 1e-12 : v.n === 0n);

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

function apply(op, a, b) {
  if (op === '^') return power(a, b);
  if (op === '√') {
    // a√b is the a-th root of b.
    if (isZero(a)) throw new Undefined();
    return power(b, apply('÷', frac(1n), a));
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

// Join neighbouring digits into numerals. Returns null if one is too long.
function lex(symbols, maxDigits) {
  const out = [];
  let digits = 0;
  for (const s of symbols) {
    if (isDigit(s)) {
      if (digits > 0) {
        if (++digits > maxDigits) return null;
        out[out.length - 1].num += s;
      } else {
        digits = 1;
        out.push({ num: s });
      }
    } else {
      digits = 0;
      if (!OPERATORS.has(s) && s !== '(' && s !== ')') return null;
      out.push({ sym: s });
    }
  }
  return out;
}

/**
 * symbols: array of digits, operators and parentheses.
 * Returns { ok: false, error } if it is not a legal expression, otherwise
 * { ok: true, values, undefinedGrouping } with one entry per distinct value.
 */
export function evaluate(symbols, { maxDigits = 1, anyInterpretation = false } = {}) {
  const fail = (error) => ({ ok: false, error });
  if (!symbols.length) return fail('It is empty.');
  if (symbols.length > MAX_TOKENS) return fail('It is too long.');
  const toks = lex(symbols, maxDigits);
  if (!toks) return fail(maxDigits === 1 ? 'Numerals here can have only one digit.' : `Numerals can have at most ${maxDigits} digits.`);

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

  // Is toks[i..j] a numeral, a parenthesized group, or a root of one?
  const isUnit = (i, j) => {
    while (i < j && toks[i].sym === '√') i++;
    return (i === j && !!toks[i].num) || match[i] === j;
  };
  const mayFollowRoot = (i, j) => anyInterpretation || isUnit(i, j);

  let work = 0;
  const memo = new Map();
  // Result for toks[i..j]: null if illegal, else { vals: Map, undef: boolean }.
  function parse(i, j) {
    if (i > j) return null;
    const id = i * 128 + j;
    if (memo.has(id)) return memo.get(id);
    let res = null;
    const add = (compute) => {
      if (++work > MAX_WORK) throw new TooComplex();
      try {
        const v = compute();
        res.vals.set(key(v), v);
      } catch (e) {
        if (!(e instanceof Undefined)) throw e;
        res.undef = true;
      }
    };
    const open = (...parts) => {
      res ??= { vals: new Map(), undef: false };
      if (parts.some((p) => p.undef)) res.undef = true;
    };
    if (i === j && toks[i].num) {
      open();
      add(() => frac(BigInt(toks[i].num)));
    } else if (match[i] === j) {
      res = parse(i + 1, j - 1);
    } else {
      if (toks[i].sym === '√' && mayFollowRoot(i + 1, j)) {
        const arg = parse(i + 1, j);
        if (arg) {
          open(arg);
          for (const v of arg.vals.values()) add(() => apply('√', frac(2n), v));
        }
      }
      for (let k = i; k <= j; k++) {
        if (match[k] !== undefined) {
          k = match[k];
          continue;
        }
        if (k === i || !OPERATORS.has(toks[k].sym)) continue;
        if (toks[k].sym === '√' && !mayFollowRoot(k + 1, j)) continue;
        const left = parse(i, k - 1);
        const right = left && parse(k + 1, j);
        if (!right) continue;
        open(left, right);
        for (const a of left.vals.values()) {
          for (const b of right.vals.values()) add(() => apply(toks[k].sym, a, b));
        }
      }
    }
    memo.set(id, res);
    return res;
  }

  try {
    const res = parse(0, toks.length - 1);
    if (!res) return fail('It is not a complete expression.');
    return { ok: true, values: [...res.vals.values()], undefinedGrouping: res.undef };
  } catch (e) {
    if (e instanceof TooComplex) return fail('It is too large or ambiguous to evaluate. Add parentheses.');
    throw e;
  }
}

/** The single value of an expression, or an explanation of why it has none. */
export function singleValue(symbols, opts) {
  const res = evaluate(symbols, opts);
  if (!res.ok) return res;
  const [first, ...rest] = res.values;
  if (!first) return { ok: false, error: 'It has no defined value.' };
  if (res.undefinedGrouping || rest.some((v) => !sameValue(v, first))) {
    return { ok: false, ambiguous: true, error: 'It can be grouped in more than one way. Add parentheses.' };
  }
  return { ok: true, value: first };
}

export function formatValue(v) {
  if ('f' in v) return `≈ ${Number(v.f.toPrecision(8))}`;
  const n = v.n.toString().replace('-', '−');
  if (n.length > 24) return 'a very large number';
  return v.d === 1n ? n : `${n}/${v.d}`;
}
