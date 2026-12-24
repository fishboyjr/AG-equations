// Every number and table that comes from the rulebook lives here, so a rules
// revision is a change to this file and not to the engine.
// Source: AGLOA Equations Tournament Rules 2026-27
// https://agloa.org/wp-content/uploads/EquationsRules2627.pdf

export const COLORS = ['red', 'blue', 'green', 'black'];

export const FACES = {
  red: ['0', '1', '2', '3', '+', '−'],
  blue: ['0', '1', '2', '3', '×', '÷'],
  green: ['4', '5', '6', '−', '×', '^'],
  black: ['7', '8', '9', '+', '÷', '√'],
};
export const CUBES_PER_COLOR = 6;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 3;

export const MAX_GOAL_CUBES = 6;
export const MAX_GOAL_DIGITS = 2;
export const MIN_SOLUTION_CUBES = 2;
export const MAX_SOLUTION_DIGITS = 1;

// Seconds (section XI-A).
export const TIME = {
  opening: 30, // to roll a red cube for the first Goal; then it is rolled for you
  roll: 60, // looking over the cubes, added to the first variation pick
  vary: 15,
  goal: 120,
  firstTurn: 120, // the player after the Goal-setter
  turn: 60,
  extra: 60, // granted once, with a one-point penalty, when a clock runs out
  vote: 60, // agree or disagree with "no Goal"
  write: 120,
  lastCubeChallenge: 60, // window to challenge Impossible after the last cube
  result: 120, // not in the rulebook: how long results stay up
};

// Section X.
export const POINTS = {
  principal: 6, // Challenger or Mover who is right
  third: 6, // Third Party who is right, except:
  thirdShared: 4, // they and a Now Challenger are both right, or an Impossible goes unanswered
  lastCube: 4,
  wrong: 2,
  overtimePenalty: 1,
};
