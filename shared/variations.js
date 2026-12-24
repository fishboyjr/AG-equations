// The Adventurous variations each division may choose from (section XIII), for
// the 2026-27 season. The odd- and even-year lists change in DIVISIONS below.

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
export const SYMBOLS = [...DIGITS, '+', '−', '×', '÷', '^', '√'];
const COLOR_CHOICES = ['red', 'blue', 'green', 'black'];
const BASE_NAMES = { 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve' };

// text: what it does. choices: values its chooser must pick from, by division.
// needs: whether it can affect these cubes, given { has(face), digit(color) }.
export const VARIATIONS = {
  sideways: { name: 'Sideways', text: 'A number other than 0 can be turned sideways to mean its reciprocal: sideways 2 is 1/2.', needs: (m) => m.anyDigit('123456789') },
  upsideDown: { name: 'Upside-down', text: 'A number can be turned upside down to mean its opposite: upside-down 2 is −2.', needs: (m) => m.anyDigit('123456789') },
  wild: {
    name: '0 wild',
    text: 'Every 0 can stand for another number, the same one throughout an Equation.',
    needs: (m, choice) => m.has(choice ?? '0'),
    byDivision: {
      middle: { text: 'Every 0 can stand for any symbol on the cubes, the same one throughout an Equation.' },
      junior: { name: '0 or × wild', text: 'Every 0, or every ×, can stand for any symbol on the cubes, the same one throughout an Equation.', choices: ['0', '×'] },
    },
  },
  factorial: { name: 'Factorial', text: 'Each Equation can use up to two ! signs. 4! is 4×3×2×1.', needs: () => true },
  multipleOps: { name: 'Multiple operations', text: 'A Solution can use each operation cube as many times as it likes.', needs: (m) => m.anyOp() },
  threeOps: { name: 'Three-operation Solution', text: 'A Solution must have at least three operation signs.', needs: (m) => m.anyOp() },
  remainder: { name: 'Remainder', text: 'A sideways ÷ gives the remainder: 15 sideways-÷ 2 is 1.', needs: (m) => m.has('÷') },
  twoDigit: { name: 'Two-digit numerals', text: 'Solutions can use two-digit numbers.', needs: () => true },
  lcm: { name: 'LCM', text: '√ between two numbers can mean their least common multiple.', needs: (m) => m.has('√') },
  gcf: { name: 'GCF', text: '^ between two numbers can mean their greatest common factor.', needs: (m) => m.has('^') },
  factors: { name: 'Number of factors', text: '× in front of a number counts its factors: ×6 is 4.', needs: (m) => m.has('×') },
  base: {
    name: 'Base',
    text: 'The Goal and Solution are read in this base. Solutions can use two-digit numbers.',
    needs: () => true,
    choices: [8, 9, 10],
    byDivision: { junior: { choices: [8, 9, 11, 12], text: 'The Goal and Solution are read in this base. Solutions can use two-digit numbers. From base eleven ^ can be the digit ten, and in base twelve √ can be the digit eleven.' } },
  },
  multipleOfK: { name: 'Multiple of', text: 'A Solution must not equal the Goal. It must differ from it by a multiple of this number.', needs: () => true, choices: [6, 7, 8, 9, 10, 11] },
  exponent: { name: 'Exponent', text: 'Numbers on cubes of this color can be exponents without a ^.', needs: (m, color) => (color ? m.digit(color) : true), choices: COLOR_CHOICES },
  powersOfBase: { name: 'Powers of the base', text: '1 can stand for any power of ten, or of the base in play: 10, 100, 1/10 and so on.', needs: (m) => m.has('1') },
  decimalGoal: { name: 'Decimal in Goal', text: 'Whoever writes an Equation can put decimal points in the Goal. The Goal can have three digits in a row if one gets a decimal point.', needs: () => true },
  log: { name: 'Log', text: 'A sideways ÷ is a logarithm: 8 sideways-÷ 2 is log base 2 of 8, which is 3.', needs: (m) => m.has('÷') },
};

const JUNIOR = ['wild', 'powersOfBase', 'base', 'multipleOfK', 'multipleOps', 'factorial', 'factors', 'exponent'];

export const DIVISIONS = {
  basic: { name: 'Basic', note: 'no variations', always: [], choose: [] },
  elementary: {
    name: 'Elementary',
    note: 'grade 6 and below',
    always: [],
    choose: ['sideways', 'upsideDown', 'wild', 'factorial', 'multipleOps', 'threeOps', 'remainder',
      'twoDigit', 'lcm', 'gcf', 'factors'], // this line: odd years
  },
  middle: {
    name: 'Middle',
    note: 'grade 8 and below',
    always: [],
    choose: ['sideways', 'upsideDown', 'wild', 'factorial', 'multipleOps', 'base', 'multipleOfK',
      'factors', 'exponent', 'powersOfBase'], // this line: odd years
  },
  junior: { name: 'Junior', note: 'grade 10 and below', always: ['sideways', 'upsideDown'], choose: JUNIOR },
  // The rulebook's Imaginary variation is not offered: it needs complex numbers.
  senior: { name: 'Senior', note: 'grade 12 and below', always: ['sideways', 'upsideDown'], choose: [...JUNIOR, 'decimalGoal', 'log'] },
};

// How many variations players pick each shake. A table chooses one of these.
export const PICKING = {
  one: { name: 'One each', note: 'every player picks one' },
  off: { name: 'Off', note: 'nobody picks' },
  official: { name: 'Tournament', note: 'with two players, the second picks two' },
};

/** A variation as one division words it. */
export function describe(id, division) {
  const v = VARIATIONS[id];
  const level = division === 'senior' ? 'junior' : division;
  return { ...v, ...v.byDivision?.[level] };
}

export function labelOf({ id, choice }, division) {
  if (id === 'wild') return `${choice ?? '0'} wild`;
  if (id === 'base') return `Base ${BASE_NAMES[choice]}`;
  if (id === 'exponent') return `${choice[0].toUpperCase()}${choice.slice(1)} exponent`;
  if (id === 'multipleOfK') return `Multiple of ${choice}`;
  return describe(id, division).name;
}

/** Why a variation cannot be chosen now, or null. Omit choice to ask about any. */
export function variationProblem(match, id, choice) {
  const { division, variations, cubes } = match;
  if (!DIVISIONS[division].choose.includes(id)) return 'That variation is not played in this division.';
  if (variations.some((v) => v.id === id)) return 'Already chosen for this shake.';
  const { choices, needs } = describe(id, division);
  if (choice !== undefined && !(choices ?? []).includes(choice)) return 'That choice is not allowed.';
  const rules = rulesOf(match);
  // A cube that can stand for anything can stand for whatever is missing.
  const joker = rules.wild && rules.wildAnySymbol && cubes.some((c) => c.face === rules.wild);
  const base = id === 'base' ? choice ?? 10 : rules.base;
  const usable = (c) => DIGITS.includes(c.face) && Number(c.face) < base;
  const effective = needs({
    has: (f) => joker || cubes.some((c) => c.face === f),
    anyDigit: (list) => cubes.some((c) => list.includes(c.face)),
    anyOp: () => joker || cubes.some((c) => !DIGITS.includes(c.face)),
    digit: (color) => cubes.some((c) => c.color === color && (usable(c) || (joker && c.face === rules.wild))),
  }, choice);
  return effective ? null : 'It would have no effect on these cubes.';
}

/** The variations in play, boiled down to what the equation checker needs. */
export function rulesOf({ division = 'basic', variations = [] }) {
  const on = new Map(variations.map((v) => [v.id, v.choice]));
  for (const id of DIVISIONS[division].always) on.set(id, undefined);
  const older = division === 'junior' || division === 'senior';
  return {
    wholePowers: division === 'elementary',
    sideways: on.has('sideways'),
    upsideDown: on.has('upsideDown'),
    wild: on.has('wild') ? on.get('wild') ?? '0' : null,
    wildAnySymbol: division !== 'elementary',
    factorial: on.has('factorial'),
    goalFactorials: on.has('factorial') && !(older && on.has('multipleOfK')),
    multipleOps: on.has('multipleOps'),
    threeOps: on.has('threeOps'),
    remainder: on.has('remainder'),
    lcm: on.has('lcm'),
    gcf: on.has('gcf'),
    log: on.has('log'),
    factorsUpTo: !on.has('factors') ? 0 : { elementary: 200, middle: 1000 }[division] ?? Infinity,
    base: on.get('base') ?? 10,
    solutionDigits: on.has('twoDigit') || on.has('base') ? 2 : 1,
    k: on.get('multipleOfK') ?? null,
    goalLimit: division === 'middle' && on.has('multipleOfK') ? 1000 : null,
    exponentColor: on.get('exponent') ?? null,
    powersOfBase: on.has('powersOfBase'),
    decimalGoal: on.has('decimalGoal'),
  };
}

/** What a wild cube may stand for. */
export function wildMeanings(rules) {
  if (!rules.wild) return [];
  return (rules.wildAnySymbol ? SYMBOLS : DIGITS).filter((s) => !DIGITS.includes(s) || Number(s) < rules.base);
}
