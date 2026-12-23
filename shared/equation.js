// Checks a written Equation against the mat. Shared by the server, which
// decides, and the browser, which warns about cube mistakes before submitting.
import { MAX_GOAL_CUBES, MAX_GOAL_DIGITS, MIN_SOLUTION_CUBES, MAX_SOLUTION_DIGITS } from './config.js';
import { evaluate, singleValue, sameValue, formatValue } from './expr.js';

const isParen = (t) => t === '(' || t === ')';
export const cubesIn = (tokens) => tokens.filter((t) => !isParen(t));

/** tokens: cube ids and '(' / ')'. cubes: array indexed by id. */
export const symbolsOf = (tokens, cubes) => tokens.map((t) => (isParen(t) ? t : cubes[t].face));
export const textOf = (tokens, cubes) =>
  symbolsOf(tokens, cubes).join(' ').replace(/(\d) (?=\d)/g, '$1').replace(/\( /g, '(').replace(/ \)/g, ')');

export function goalProblem(ids, cubes) {
  if (!ids.length) return 'Put at least one cube in the Goal.';
  if (ids.length > MAX_GOAL_CUBES) return `A Goal can have at most ${MAX_GOAL_CUBES} cubes.`;
  const res = evaluate(symbolsOf(ids, cubes), { maxDigits: MAX_GOAL_DIGITS, anyInterpretation: true });
  if (!res.ok) return `That is not a legal Goal. ${res.error}`;
  if (!res.values.length) return 'That Goal has no defined value.';
  return null;
}

/**
 * Mistakes in which cubes were used. Says nothing about the arithmetic.
 * mat: { cubes, resources, forbidden, permitted, required, goal }
 * mode: 'now' | 'impossible' | 'last' | 'nogoal'
 */
export function cubeProblem(mat, mode, { solution, goal }) {
  const used = cubesIn(solution);
  const goalCubes = cubesIn(goal);
  if (new Set([...used, ...goalCubes]).size !== used.length + goalCubes.length) return 'A cube is used twice.';
  if (used.length < MIN_SOLUTION_CUBES) return `A Solution needs at least ${MIN_SOLUTION_CUBES} cubes.`;
  if (mode === 'nogoal') {
    if ([...used, ...goalCubes].some((id) => !mat.resources.includes(id))) return 'Only cubes in Resources can be used.';
    return goalProblem(goalCubes, mat.cubes);
  }
  if (goalCubes.join() !== mat.goal.join()) return 'The Goal cubes cannot be changed, only grouped.';
  if (mat.required.some((id) => !used.includes(id))) return 'Every cube in Required must be used.';
  if (used.some((id) => mat.forbidden.includes(id))) return 'Cubes in Forbidden cannot be used.';
  const extra = used.filter((id) => !mat.required.includes(id) && !mat.permitted.includes(id));
  if (extra.some((id) => !mat.resources.includes(id))) return 'Only cubes on the mat can be used.';
  if (mode === 'now' && extra.length > 1) return 'After a Now challenge, only one cube can come from Resources.';
  return null;
}

/** Problems with how the Equation is written, without revealing its value. */
export function writingProblem(mat, mode, paper) {
  const cube = cubeProblem(mat, mode, paper);
  if (cube) return cube;
  const s = singleValue(symbolsOf(paper.solution, mat.cubes), { maxDigits: MAX_SOLUTION_DIGITS });
  if (!s.ok) return `Solution: ${s.error}`;
  const g = singleValue(symbolsOf(paper.goal, mat.cubes), { maxDigits: MAX_GOAL_DIGITS });
  if (!g.ok) return `Goal: ${g.error}`;
  return null;
}

/** Full verdict: { correct, reason }. */
export function judge(mat, mode, paper) {
  const problem = writingProblem(mat, mode, paper);
  if (problem) return { correct: false, reason: problem };
  const s = singleValue(symbolsOf(paper.solution, mat.cubes), { maxDigits: MAX_SOLUTION_DIGITS }).value;
  const g = singleValue(symbolsOf(paper.goal, mat.cubes), { maxDigits: MAX_GOAL_DIGITS }).value;
  if (sameValue(s, g)) return { correct: true, reason: `Both sides equal ${formatValue(s)}.` };
  return { correct: false, reason: `The Solution is ${formatValue(s)}, but the Goal is ${formatValue(g)}.` };
}
