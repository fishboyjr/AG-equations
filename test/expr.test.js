import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, standardValue, sameValue, formatValue } from '../shared/expr.js';

const syms = (s) => [...s.replace(/\s/g, '').replace(/-/g, '−')];
const val = (s, maxDigits = 1) => {
  const r = standardValue(syms(s), { maxDigits });
  return r.ok ? formatValue(r.value) : 'illegal';
};

for (const [input, expected, digits] of [
  ['3×(5+2)', '21'], ['3×5+2', '17'], ['5+2+3', '10'], ['8-3-2', '3'],
  ['(8-3)-2', '3'], ['7÷(2-2)', 'illegal'], ['5÷3', '5/3'], ['2-7', '−5'],
  ['√9', '3'], ['3√8', '2'], ['√√(8×2)', '2'], ['√4+5', '7'], ['√(4+5)+7', '10'], ['4×√9', '12'], ['3√√(8×8)', '2'], ['9√5^9', '≈ 5'], ['1+2√9', '4'], ['1√2', '2'],
  ['(0-8)^(4÷6)', '4'], ['(0-4)^(2÷4)', 'illegal'], ['(3÷6)√(0-9)', '81'], ['(8÷2)√(0-5)', 'illegal'], ['5^2-4+0', '21'], ['2×4-(3+1)', '4'], ['(√2)×(√2)', '≈ 2'],
  ['8^(1÷3)', '2'], ['(1-9)^(1÷3)', '−2'], ['√(1-5)', 'illegal'], ['2^3', '8'], ['2^(1-3)', '1/4'],
  ['0^0', 'illegal'], ['0^(1-2)', 'illegal'], ['(4÷9)^(1÷2)', '2/3'], ['0√4', 'illegal'],
  ['8÷4×2', '4'], ['9-4+2', '7'], ['2^3^2', '512'], ['2×3^2', '18'], ['1+6÷3-1', '2'], ['2^3√8', '4'], ['√9×4', '12'],
  ['12', 'illegal'], ['12', '12', 2], ['123', 'illegal', 2],
  ['-3', 'illegal'], ['2(3)', 'illegal'], ['(2)(3)', 'illegal'], ['5+', 'illegal'], ['(5+2', 'illegal'], [')5(', 'illegal'], ['()', 'illegal'], ['', 'illegal'],
]) {
  test(`${input || '(empty)'} → ${expected}`, () => assert.equal(val(input, digits), expected));
}

test('every grouping of a Goal is found', () => {
  assert.deepEqual(evaluate(syms('6×2+3')).values.map(formatValue).sort(), ['15', '30']);
  assert.deepEqual(evaluate(syms('√4+5'), { anyInterpretation: true }).values.map(formatValue).sort(), ['3', '7']);
});

test('the usual order is always one of the possible groupings', () => {
  const marks = ['1', '2', '3', '4', '9', '+', '−', '×', '÷', '^', '√', '(', ')', '!', { v: { n: 2n, d: 1n }, exp: true }];
  let seed = 7;
  const pick = () => marks[(seed = (seed * 48271) % 2147483647) % marks.length];
  let legal = 0;
  for (let i = 0; i < 60000; i++) {
    const s = Array.from({ length: 1 + (i % 8) }, pick);
    for (const opts of [{ maxDigits: 2 }, { maxDigits: 2, factorsUpTo: 200, wholePowers: true }]) {
      const all = evaluate(s, opts);
      const one = standardValue(s, opts);
      const text = s.map((x) => x.v ? 'e' : x).join('');
      if (one.ok && all.ok) {
        legal++;
        assert.ok(all.values.some((v) => sameValue(v, one.value)), text);
      } else if (one.ok) assert.match(all.error, /too large/, text);
      else if (all.ok) assert.match(one.error, /no defined value|too large/, text);
    }
  }
  assert.ok(legal > 1000, `only ${legal} legal expressions tried`);
});

test('hostile input is refused quickly', () => {
  const start = Date.now();
  for (const s of ['9^9^9^9', '(9^9)^(9^9)', '('.repeat(60)]) assert.equal(standardValue(syms(s)).ok, false, s);
  assert.ok(Date.now() - start < 3000, `took ${Date.now() - start}ms`);
});
