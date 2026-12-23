import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, singleValue, formatValue } from '../shared/expr.js';

const syms = (s) => [...s.replace(/\s/g, '').replace(/-/g, '−')];
const val = (s, maxDigits = 1) => {
  const r = singleValue(syms(s), { maxDigits });
  return r.ok ? formatValue(r.value) : r.ambiguous ? 'ambiguous' : 'illegal';
};

for (const [input, expected, digits] of [
  ['3×(5+2)', '21'], ['3×5+2', 'ambiguous'], ['5+2+3', '10'], ['8-3-2', 'ambiguous'],
  ['(8-3)-2', '3'], ['7÷(2-2)', 'illegal'], ['5÷3', '5/3'], ['2-7', '−5'],
  ['√9', '3'], ['3√8', '2'], ['√√(8×2)', '2'], ['√4+5', 'ambiguous'], ['(√2)×(√2)', '≈ 2'],
  ['8^(1÷3)', '2'], ['(1-9)^(1÷3)', '−2'], ['√(1-5)', 'illegal'], ['2^3', '8'], ['2^(1-3)', '1/4'],
  ['0^0', 'illegal'], ['0^(1-2)', 'illegal'], ['(4÷9)^(1÷2)', '2/3'], ['0√4', 'illegal'],
  ['12', 'illegal'], ['12', '12', 2], ['123', 'illegal', 2],
  ['-3', 'illegal'], ['2(3)', 'illegal'], ['(2)(3)', 'illegal'], ['5+', 'illegal'], ['(5+2', 'illegal'], [')5(', 'illegal'], ['()', 'illegal'], ['', 'illegal'],
]) {
  test(`${input || '(empty)'} → ${expected}`, () => assert.equal(val(input, digits), expected));
}

test('every grouping of a Goal is found', () => {
  assert.deepEqual(evaluate(syms('6×2+3')).values.map(formatValue).sort(), ['15', '30']);
});

test('hostile input is refused quickly', () => {
  const start = Date.now();
  for (const s of ['9^9^9^9', '(9^9)^(9^9)', '9√'.repeat(20) + '7', '7÷8-9^'.repeat(12) + '9', '('.repeat(60)]) assert.equal(singleValue(syms(s)).ok, false, s);
  assert.ok(Date.now() - start < 3000, `took ${Date.now() - start}ms`);
});
