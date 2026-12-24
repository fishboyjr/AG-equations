// The computer players. decide() gets what a person in that seat could see and
// returns an action for act(), or null to wait. Skill depends on the division.
import { goalProblem, judge } from '../shared/equation.js';
import { DIVISIONS, describe, variationProblem, rulesOf } from '../shared/variations.js';
import { solve, shuffle } from './solver.js';

const ELEMENTARY = ['wild', 'twoDigit', 'upsideDown', 'factorial', 'multipleOps', 'remainder'];
const MIDDLE = [...ELEMENTARY, 'sideways', 'exponent', 'powersOfBase'];
const JUNIOR = [...MIDDLE, 'factors'];

// knows: variations it can use in a Solution. Others still bind it.
// budget: how hard it searches for a Solution.
// notice: chance of seeing that a Now challenge would win.
// doubt: chance of challenging Impossible when it finds no Solution.
// care: how many moves it checks for whether they let someone challenge Now.
// slip: chance of moving without checking at all.
// operations: how many operations its Goals may have.
// plan: the fewest cubes it tries to need for its own Solution.
export const SKILLS = {
  basic: { knows: [], budget: 4_000, notice: 0.45, doubt: 0.6, care: 3, slip: 0.35, operations: [0, 1], plan: 3 },
  elementary: { knows: ELEMENTARY, budget: 8_000, notice: 0.55, doubt: 0.7, care: 4, slip: 0.25, operations: [0, 1, 1], plan: 3 },
  middle: { knows: MIDDLE, budget: 20_000, notice: 0.65, doubt: 0.8, care: 5, slip: 0.18, operations: [0, 1, 1], plan: 5 },
  junior: { knows: JUNIOR, budget: 40_000, notice: 0.77, doubt: 0.9, care: 8, slip: 0.1, operations: [1, 1, 2], plan: 5 },
  senior: { knows: [...JUNIOR, 'log'], budget: 70_000, notice: 0.97, doubt: 0.95, care: 20, slip: 0, operations: [1, 2, 2], plan: 5 },
};

/** Milliseconds to wait before acting, so people can follow and challenge. */
export function thinkingTime(match, id, now, random) {
  const mine = match.players[match.turn]?.id === id;
  const [from, to] = {
    opening: [1, 2.5], vary: [3, 5], goal: [6, 10], vote: [4, 7], write: [8, 15], result: [3, 5],
    play: mine ? [7, 11] : [3, 6],
  }[match.phase];
  const wait = (from + random() * (to - from)) * 1000;
  return match.deadline === null ? wait : Math.min(wait, Math.max(0, match.deadline - now) / 2);
}

export function decide(v, me, memory, { now, random, skill = SKILLS[v.division] }) {
  const chance = (p) => random() < p;
  const search = (mat, mode, more = {}) => solve(mat, mode, { knows: skill.knows, budget: skill.budget, random, ...more });
  const mine = v.players[v.turn].id === me;
  forgetOldShake(v, memory);

  switch (v.phase) {
    case 'opening': {
      const { rollers, rolls } = v.opening.at(-1);
      return rollers.includes(me) && !(me in rolls) ? { type: 'rollRed' } : null;
    }
    case 'vary': return mine ? pickVariation(v, skill, random) : null;
    case 'goal': {
      if (!mine) return null;
      const made = makeGoal(v, skill, search, random);
      if (!made) return { type: 'noGoal' };
      memory.plan = made.plan;
      return { type: 'goal', cubes: made.tokens };
    }
    case 'vote': {
      if (v.players[v.setter].id === me || me in v.votes) return null;
      const made = makeGoal(v, skill, search, random);
      memory.answer = made && { ...made.plan.paper };
      return { type: 'vote', agree: !made };
    }
    case 'play': return play(v, me, mine, memory, skill, search, chance, random);
    case 'write': return answer(v, me, memory, skill, search, now, random);
    case 'result': return v.ready.includes(me) ? null : { type: 'ready' };
    default: return null;
  }
}

function forgetOldShake(v, memory) {
  // A shake is known by its cubes, since a void shake keeps its number.
  const shake = v.cubes.map((c) => c.face).join('') + v.shake;
  if (memory.key === shake) return;
  Object.assign(memory, { key: shake, plan: null, answer: null });
}

function pickVariation(v, skill, random) {
  if (v.picks[0].optional) return { type: 'noMoreVariations' };
  const options = shuffle(DIVISIONS[v.division].choose, random)
    .filter((id) => !variationProblem(v, id))
    .map((id) => ({ id, choice: shuffle(describe(id, v.division).choices ?? [], random).find((c) => !variationProblem(v, id, c)) }))
    .filter(({ id, choice }) => !describe(id, v.division).choices || choice !== undefined);
  // It prefers a variation it knows how to use.
  const pick = options.find(({ id }) => skill.knows.includes(id)) ?? options[0];
  return pick ? { type: 'vary', variation: pick.id, choice: pick.choice } : null;
}

// --- Setting a Goal -----------------------------------------------------------

const isDigit = (face) => /^[0-9]$/.test(face);

// The mat as it would be with this Goal set.
const withGoal = (v, tokens) => ({
  ...v, goal: tokens, goalGaps: [], goalTurns: {}, resources: v.resources.filter((id) => !tokens.includes(id)),
});

// A Goal the AI knows a Solution to: { tokens, plan }, or null.
function makeGoal(v, skill, search, random) {
  const r = rulesOf(v);
  const face = (id) => v.cubes[id].face;
  for (let attempt = 0; attempt < 40; attempt++) {
    const cubes = shuffle(v.resources, random);
    const digits = cubes.filter((id) => isDigit(face(id)) && Number(face(id)) < r.base && face(id) !== r.wild);
    const signs = cubes.filter((id) => ['+', '−', '×', '÷', '^'].includes(face(id)) && face(id) !== r.wild);
    // Later attempts settle for plainer Goals.
    const operations = attempt > 25 ? 0 : skill.operations[Math.floor(random() * skill.operations.length)];
    const tokens = [];
    for (let n = 0; n <= operations; n++) {
      if (n) tokens.push(signs.pop());
      if (operations < 2 && digits.length > 1 && face(digits.at(-1)) !== '0' && random() < 0.35) tokens.push(digits.pop());
      tokens.push(digits.pop());
    }
    if (tokens.includes(undefined) || goalProblem(tokens, v)) continue;
    const mat = withGoal(v, tokens);
    const plan = search(mat, 'impossible', { smallest: skill.plan }) ?? search(mat, 'impossible');
    if (plan) return { tokens, plan };
  }
  return null;
}

// --- Playing cubes ------------------------------------------------------------

function play(v, me, mine, memory, skill, search, chance, random) {
  const mayChallenge = v.lastMover !== me;
  const nowIsOpen = (mat) => mat.resources.length >= 2 && mat.required.length + mat.permitted.length > 0;
  if (mayChallenge && nowIsOpen(v) && chance(skill.notice)) {
    const won = search(v, 'now');
    if (won) {
      memory.answer = won.paper;
      return { type: 'challenge', kind: 'now' };
    }
  }

  const { plan } = memory;
  const works = plan && v.required.every((id) => plan.cubes.includes(id)) && !plan.cubes.some((id) => v.forbidden.includes(id));
  if (!works) {
    // Aim for a longer Solution than the shortest, which others would see too.
    memory.plan = search(v, 'impossible', { smallest: Math.min(skill.plan, v.required.length + v.permitted.length + v.resources.length) }) ?? search(v, 'impossible');
  }
  if (!memory.plan && mayChallenge && chance(skill.doubt)) {
    // Look harder before saying so out loud.
    memory.plan = search(v, 'impossible', { budget: skill.budget * 3 });
    if (!memory.plan) return { type: 'challenge', kind: 'impossible' };
  }
  return mine ? chooseMove(v, memory.plan, skill, search, chance, nowIsOpen, random) : null;
}

function chooseMove(v, plan, skill, search, chance, nowIsOpen, random) {
  const last = v.resources.length === 1;
  // Which moves keep the plan working? Cubes in it can be Required or Permitted.
  const moves = shuffle(v.resources, random).map((cube) => {
    if (plan?.cubes.includes(cube)) return { cube, to: chance(0.7) ? 'required' : 'permitted' };
    return { cube, to: last || chance(0.25) ? 'permitted' : 'forbidden' };
  });
  if (!chance(skill.slip)) {
    for (const move of moves.slice(0, skill.care)) {
      const after = { ...v, resources: v.resources.filter((id) => id !== move.cube), [move.to]: [...v[move.to], move.cube] };
      if (!nowIsOpen(after) || !search(after, 'now')) return { type: 'move', ...move };
    }
    // Nothing checked is safe, so give away as little as possible.
    const quiet = moves.find((m) => m.to === 'forbidden');
    if (quiet) return { type: 'move', ...quiet };
  }
  return { type: 'move', ...moves[0] };
}

// --- Writing an Equation ------------------------------------------------------

function answer(v, me, memory, skill, search, now, random) {
  const w = v.writing;
  if (![...w.must, ...w.may].includes(me) || w.answered.includes(me)) return null;
  const right = (paper) => paper && judge(v, w.mode, paper).correct;
  let paper = [memory.answer, memory.plan?.paper].find(right);
  if (!paper && w.mode === 'nogoal') {
    paper = makeGoal(v, skill, search, random)?.plan.paper;
  } else if (!paper) {
    // There is more time to think here than during a turn.
    paper = search(v, w.mode, { budget: skill.budget * 3 })?.paper;
  }
  if (paper) return { type: 'submit', ...paper };
  if (w.mode === 'last' && v.lastMover !== me && now <= w.challengeUntil) return { type: 'challenge', kind: 'impossible' };
  return { type: 'submit', pass: true };
}
