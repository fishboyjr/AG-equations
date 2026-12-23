// Every number and table that comes from the rulebook lives here, so a rules
// revision is a change to this file and not to the engine.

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

// Seconds.
export const TIME = {
  goal: 300,
  turn: 120,
  extra: 60, // granted once, with a one-point penalty, when a clock runs out
  vote: 60, // agree or disagree with "no Goal"
  write: 120,
  lastCubeChallenge: 60, // window to challenge Impossible after the last cube
  result: 120,
};

export const POINTS = {
  principal: 6, // Challenger or Mover who is right
  thirdWithMover: 6,
  thirdWithChallenger: 4,
  lastCube: 4, // correct Equation after the last cube is moved
  noGoalWriter: 4, // correct Equation against a "no Goal" declaration
  noGoalAgree: 4, // agreed with "no Goal" and nobody could prove otherwise
  wrong: 2,
  stalled: 0, // let the clock run out twice
  otherStalled: 4,
  overtimePenalty: 1,
};
