// The match as a state machine. No I/O: callers pass in the time and the
// random source. Anything that can choose an action (a person today, a computer
// opponent later) plays through act() and sees only what view() returns.
import {
  COLORS, FACES, CUBES_PER_COLOR, MIN_PLAYERS, MAX_PLAYERS, TIME, POINTS,
} from './config.js';
import { goalProblem, goalTokens, splitGoal, judge, textOf, cleanToken, cubeOf } from './equation.js';
import { DIVISIONS, describe, labelOf, variationProblem } from './variations.js';

export class RuleError extends Error {}
const must = (ok, message) => {
  if (!ok) throw new RuleError(message);
};

export function createMatch(players, { rounds = 2, timeScale = 1, division = 'basic', picking = 'official' } = {}, now = Date.now(), random = Math.random) {
  must(players.length >= MIN_PLAYERS && players.length <= MAX_PLAYERS, `Equations needs ${MIN_PLAYERS} or ${MAX_PLAYERS} players.`);
  const g = {
    rev: 0,
    timeScale,
    division,
    picking,
    players: players.map(({ id, name }) => ({ id, name, score: 0 })),
    totalShakes: rounds * players.length,
    shake: 0,
    setter: 0,
    log: [],
    opening: [],
  };
  clearMat(g);
  g.phase = 'opening';
  startRollOff(g, g.players.map((p) => p.id), now);
  return g;
}

// Everyone rolls a red cube to decide who sets the first Goal. The highest digit
// wins, + and − are worth less than 0, and players tied for the lead roll again.
// opening holds each roll-off as { rollers, rolls: { id: face } }.
function startRollOff(g, rollers, now) {
  g.opening.push({ rollers, rolls: {} });
  setClock(g, now, TIME.opening);
}

function rollRed(g, id, random) {
  g.opening.at(-1).rolls[id] = FACES.red[Math.floor(random() * 6)];
}

function settleRollOff(g, now, random) {
  const { rollers, rolls } = g.opening.at(-1);
  if (rollers.some((id) => !(id in rolls))) return;
  const worth = (id) => (/[0-9]/.test(rolls[id]) ? Number(rolls[id]) : -1);
  const best = Math.max(...rollers.map(worth));
  const leaders = rollers.filter((id) => worth(id) === best);
  if (leaders.length > 1) return startRollOff(g, leaders, now);
  g.setter = g.players.findIndex((p) => p.id === leaders[0]);
  startShake(g, now, random);
}

function clearMat(g) {
  g.cubes = [];
  g.resources = [];
  g.forbidden = [];
  g.permitted = [];
  g.required = [];
  g.goal = [];
  g.goalTurns = {};
  g.goalGaps = [];
  g.variations = [];
  g.picks = [];
  g.turn = g.setter;
  g.lastMover = null;
  g.writing = null;
  g.votes = {};
  g.void = false;
  g.passes = 0;
  g.result = null;
  g.ready = [];
  g.overtime = false;
}

function startShake(g, now, random) {
  g.shake++;
  clearMat(g);
  g.cubes = COLORS.flatMap((color) => Array.from({ length: CUBES_PER_COLOR }, () => color))
    .map((color, id) => ({ id, color, face: FACES[color][Math.floor(random() * 6)] }));
  g.resources = g.cubes.map((c) => c.id);
  g.log = [];
  say(g, `Shake ${g.shake}: ${g.players[g.setter].name} sets the Goal.`);
  g.picks = pickOrder(g);
  if (!g.picks.length) return startGoal(g, now);
  g.phase = 'vary';
  g.overtime = false;
  g.turn = g.picks[0].player;
  setClock(g, now, TIME.roll + TIME.vary);
}

function startGoal(g, now) {
  g.phase = 'goal';
  g.turn = g.setter;
  g.overtime = false;
  setClock(g, now, TIME.goal);
}

// Everyone picks a variation, starting with the Goal-setter. With two players
// the other one picks two. In Senior anyone may pick a second.
function pickOrder(g) {
  if (g.picking === 'off' || !DIVISIONS[g.division].choose.length) return [];
  const n = g.players.length;
  return Array.from({ length: n }, (_, i) => {
    const player = (g.setter + i) % n;
    const second = g.picking === 'one' ? []
      : n === 2 && i === 1 ? [{ player, optional: false }]
        : g.division === 'senior' ? [{ player, optional: true }] : [];
    return [{ player, optional: false }, ...second];
  }).flat();
}

function nextPick(g, now) {
  if (!g.picks.length) return startGoal(g, now);
  g.turn = g.picks[0].player;
  g.overtime = false;
  setClock(g, now, TIME.vary);
}

const setClock = (g, now, seconds) => {
  g.deadline = now + seconds * 1000 * g.timeScale;
};
const say = (g, text) => g.log.push(text);
const nameOf = (g, id) => g.players.find((p) => p.id === id).name;
const faceOf = (g, id) => `${g.cubes[id].color} ${g.cubes[id].face}`;
const others = (g, ...ids) => g.players.map((p) => p.id).filter((id) => !ids.includes(id));

/** A player who is alone in the lead may not make a bonus move. */
export function mayBonus(g, id) {
  const me = g.players.find((p) => p.id === id);
  return g.players.some((p) => p !== me && p.score >= me.score);
}

function takeBonus(g, player, cube, spare) {
  must(mayBonus(g, player.id), 'The leader cannot make a bonus move.');
  must(g.resources.includes(cube), 'That cube is not in Resources.');
  must(g.resources.length > spare, 'There are not enough cubes left for a bonus move.');
  g.resources = g.resources.filter((id) => id !== cube);
  g.forbidden.push(cube);
}

function readTokens(g, list) {
  must(Array.isArray(list) && list.length <= 100, 'That Equation is not valid.');
  const tokens = list.map((t) => cleanToken(t, g.cubes.length));
  must(!tokens.includes(undefined), 'That Equation is not valid.');
  return tokens;
}

/** Apply one action. Throws RuleError, leaving the match untouched, if illegal. */
export function act(g, playerId, action, now = Date.now(), random = Math.random) {
  const draft = structuredClone(g);
  const me = draft.players.find((p) => p.id === playerId);
  must(me, 'You are not in this match.');
  must(Object.hasOwn(ACTIONS, action?.type), 'Unknown action.');
  ACTIONS[action.type](draft, me, action, now, random);
  draft.rev++;
  Object.assign(g, draft);
}

const ACTIONS = {
  rollRed(g, me, _action, now, random) {
    must(g.phase === 'opening', 'The first Goal-setter is already decided.');
    const { rollers, rolls } = g.opening.at(-1);
    must(rollers.includes(me.id) && !(me.id in rolls), 'You have no roll to make.');
    rollRed(g, me.id, random);
    settleRollOff(g, now, random);
  },

  vary(g, me, { variation, choice }, now) {
    must(g.phase === 'vary' && g.players[g.turn] === me, 'It is not your turn to pick a variation.');
    must(typeof variation === 'string' && DIVISIONS[g.division].choose.includes(variation), 'That variation is not played in this division.');
    const { choices } = describe(variation, g.division);
    must(!choices || choices.includes(choice), 'Choose a value for that variation.');
    const pick = choices ? { id: variation, choice } : { id: variation };
    const problem = variationProblem(g, variation, pick.choice);
    must(!problem, problem);
    g.variations.push(pick);
    say(g, `${me.name} picked ${labelOf(pick, g.division)}.`);
    g.picks.shift();
    nextPick(g, now);
  },

  noMoreVariations(g, me, _action, now) {
    must(g.phase === 'vary' && g.players[g.turn] === me && g.picks[0].optional, 'You must pick a variation.');
    g.picks.shift();
    nextPick(g, now);
  },

  // cubes holds ids, tokens for cubes the setter has turned, and ' ' for gaps.
  goal(g, me, { cubes: given, bonus = null }, now) {
    must(g.phase === 'goal' && g.players[g.turn] === me, 'It is not your turn to set the Goal.');
    const written = readTokens(g, given);
    const { cubes: tokens, gaps } = splitGoal(written);
    const cubes = tokens.map(cubeOf);
    must(new Set(cubes).size === cubes.length, 'That Goal is not valid.');
    if (bonus !== null) {
      must(!cubes.includes(bonus), 'The bonus cube cannot also be in the Goal.');
      takeBonus(g, me, bonus, 1);
      say(g, `${me.name} made a bonus move: ${faceOf(g, bonus)} to Forbidden.`);
    }
    must(cubes.every((id) => g.resources.includes(id)), 'Goal cubes must come from Resources.');
    const problem = goalProblem(written, g);
    must(!problem, problem);
    g.goal = cubes;
    g.goalGaps = gaps;
    for (const t of tokens) {
      if (typeof t !== 'object') continue;
      const { c, ...turn } = t;
      g.goalTurns[c] = turn;
    }
    g.resources = g.resources.filter((id) => !cubes.includes(id));
    say(g, `${me.name} set the Goal: ${textOf(goalTokens(g), g)}`);
    passTurn(g, me, now);
  },

  noGoal(g, me, _action, now) {
    must(g.phase === 'goal' && g.players[g.turn] === me, 'It is not your turn to set the Goal.');
    g.phase = 'vote';
    setClock(g, now, TIME.vote);
    say(g, `${me.name} declared “no Goal”.`);
  },

  vote(g, me, { agree }, now) {
    must(g.phase === 'vote' && g.players[g.setter] !== me, 'There is nothing for you to vote on.');
    must(!(me.id in g.votes), 'You have already answered.');
    g.votes[me.id] = agree === true;
    say(g, `${me.name} ${agree === true ? 'agreed' : 'disagreed'}.`);
    const setter = g.players[g.setter].id;
    if (agree !== true) {
      startWriting(g, 'nogoal', { must: [me.id], may: others(g, me.id, setter) }, now);
      Object.assign(g.writing, { challenger: me.id, mover: setter });
    } else if (Object.keys(g.votes).length === g.players.length - 1) voidShake(g, now);
  },

  move(g, me, { cube, to, bonus = null }, now) {
    must(g.phase === 'play' && g.players[g.turn] === me, 'It is not your turn.');
    must(['forbidden', 'permitted', 'required'].includes(to), 'Choose Forbidden, Permitted or Required.');
    if (bonus !== null) {
      must(bonus !== cube, 'Choose two different cubes for a bonus move.');
      takeBonus(g, me, bonus, 1);
      say(g, `${me.name} made a bonus move: ${faceOf(g, bonus)} to Forbidden.`);
    }
    must(g.resources.includes(cube), 'That cube is not in Resources.');
    must(!(g.resources.length === 1 && to === 'forbidden'), 'The last cube cannot go to Forbidden.');
    g.resources = g.resources.filter((id) => id !== cube);
    g[to].push(cube);
    say(g, `${me.name} moved ${faceOf(g, cube)} to ${to[0].toUpperCase()}${to.slice(1)}.`);
    if (g.resources.length) return passTurn(g, me, now);
    g.lastMover = me.id;
    say(g, 'That was the last cube. Everyone writes an Equation.');
    startWriting(g, 'last', { must: g.players.map((p) => p.id), may: [] }, now);
    g.writing.challengeUntil = now + TIME.lastCubeChallenge * 1000 * g.timeScale;
  },

  challenge(g, me, { kind }, now) {
    must(kind === 'now' || kind === 'impossible', 'Unknown challenge.');
    const lastCube = g.phase === 'write' && g.writing.mode === 'last';
    must(g.phase === 'play' || lastCube, 'You cannot challenge right now.');
    must(me.id !== g.lastMover, 'You cannot challenge your own move.');
    const papers = {};
    if (lastCube) {
      must(kind === 'impossible', 'Only Impossible can be challenged after the last cube.');
      must(now <= g.writing.challengeUntil, 'It is too late to challenge.');
      must(!(me.id in g.writing.papers), 'You have already written an Equation.');
      Object.assign(papers, g.writing.papers);
    }
    if (kind === 'now') {
      must(g.resources.length >= 2, 'A Now challenge needs at least two cubes in Resources.');
      must(g.required.length + g.permitted.length > 0, 'You cannot challenge Now until a cube is in Required or Permitted.');
    }
    const { deadline } = g;
    const mover = g.lastMover;
    const writer = kind === 'now' ? me.id : mover;
    say(g, `${me.name} challenged ${nameOf(g, mover)}: ${kind === 'now' ? 'Now' : 'Impossible'}!`);
    startWriting(g, kind, { must: [writer], may: others(g, me.id, mover) }, now);
    Object.assign(g.writing, { challenger: me.id, mover, papers });
    if (lastCube) g.deadline = deadline; // the original two minutes keep running
    finishIfAllIn(g, now);
  },

  // solution/goal hold cube ids and parentheses; pass: true declines to write.
  submit(g, me, { solution, goal, wild, pass }, now) {
    must(g.phase === 'write', 'Nobody is writing Equations right now.');
    const w = g.writing;
    must(w.must.includes(me.id) || w.may.includes(me.id), 'You may not write an Equation for this challenge.');
    must(!(me.id in w.papers), 'You have already answered.');
    if (pass === true) {
      // For someone who has to write, this forfeits: it scores as no Equation.
      w.papers[me.id] = null;
    } else {
      w.papers[me.id] = {
        solution: readTokens(g, solution),
        goal: readTokens(g, goal),
        wild: typeof wild === 'string' ? wild.slice(0, 1) : null,
      };
    }
    finishIfAllIn(g, now);
  },

  ready(g, me, _action, now, random) {
    must(g.phase === 'result', 'The shake is not over yet.');
    if (!g.ready.includes(me.id)) g.ready.push(me.id);
    if (g.ready.length === g.players.length) nextShake(g, now, random);
  },
};

function passTurn(g, me, now) {
  const first = g.phase === 'goal';
  g.lastMover = me.id;
  g.passes = 0;
  nextTurn(g, now, first ? TIME.firstTurn : TIME.turn);
}

function nextTurn(g, now, seconds) {
  g.phase = 'play';
  g.turn = (g.turn + 1) % g.players.length;
  g.overtime = false;
  setClock(g, now, seconds);
}

function startWriting(g, mode, who, now) {
  g.phase = 'write';
  g.writing = { mode, ...who, papers: {} };
  g.overtime = false;
  setClock(g, now, TIME.write);
}

function finishIfAllIn(g, now) {
  const w = g.writing;
  if ([...w.must, ...w.may].every((id) => id in w.papers)) score(g, now);
}

function voidShake(g, now) {
  g.void = true;
  finishShake(g, `Everyone agreed there was no Goal. ${g.players[g.setter].name} rolls again.`, {}, now);
}

function score(g, now) {
  const w = g.writing;
  w.verdicts = {};
  for (const id of [...w.must, ...w.may]) {
    const paper = w.papers[id];
    if (paper) w.verdicts[id] = judge(g, w.mode, paper);
    else if (w.must.includes(id)) w.verdicts[id] = { correct: false, reason: id in w.papers ? 'Forfeited.' : 'No Equation was written.' };
  }
  const right = (id) => w.verdicts[id]?.correct === true;
  const proven = Object.keys(w.verdicts).some(right);
  const points = {};
  for (const { id } of g.players) {
    let won;
    let prize;
    if (w.mode === 'last') {
      won = right(id);
      prize = POINTS.lastCube;
    } else {
      const wrote = id in w.verdicts;
      won = wrote ? right(id) : !proven;
      if (id === w.challenger || id === w.mover) prize = POINTS.principal;
      else if (w.mode === 'impossible') prize = wrote ? POINTS.third : POINTS.thirdShared;
      else prize = wrote && right(w.challenger) ? POINTS.thirdShared : POINTS.third;
    }
    points[id] = won ? prize : POINTS.wrong;
  }
  const headline = {
    now: () => `${nameOf(g, w.challenger)}’s Now challenge was ${right(w.challenger) ? 'correct' : 'not proven'}.`,
    impossible: () => `${nameOf(g, w.challenger)}’s Impossible challenge was ${proven ? 'wrong: a Solution exists' : 'correct'}.`,
    nogoal: () => (proven ? 'There was a Goal after all.' : `${g.players[g.setter].name}’s “no Goal” stands.`),
    last: () => 'All the cubes were played.',
  }[w.mode]();
  finishShake(g, headline, points, now);
}

function finishShake(g, headline, points, now) {
  for (const p of g.players) p.score += points[p.id] ?? 0;
  g.result = { headline, points };
  g.phase = 'result';
  g.ready = [];
  setClock(g, now, TIME.result);
  say(g, headline);
  if (g.shake >= g.totalShakes && !g.void) endMatch(g);
}

function endMatch(g) {
  g.phase = 'over';
  g.deadline = null;
}

function nextShake(g, now, random) {
  // After a void shake the same player sets the Goal again.
  if (g.void) g.shake--;
  else g.setter = (g.setter + 1) % g.players.length;
  startShake(g, now, random);
}

function penalize(g, id) {
  g.players.find((p) => p.id === id).score -= POINTS.overtimePenalty;
}

function grantExtra(g, now) {
  g.overtime = true;
  setClock(g, now, TIME.extra);
}

/** Handle an expired clock. Returns true if anything changed. */
export function tick(g, now = Date.now(), random = Math.random) {
  if (g.deadline === null || now < g.deadline) return false;
  if (g.phase === 'opening') {
    const { rollers, rolls } = g.opening.at(-1);
    for (const id of rollers) if (!(id in rolls)) rollRed(g, id, random);
    settleRollOff(g, now, random);
  } else if (['vary', 'goal', 'play'].includes(g.phase)) {
    const slow = g.players[g.turn];
    if (g.phase === 'vary' && g.picks[0].optional) {
      g.picks.shift();
      nextPick(g, now);
      g.rev++;
      return true;
    }
    penalize(g, slow.id);
    if (!g.overtime) {
      grantExtra(g, now);
      say(g, `${slow.name} ran out of time and loses 1 point.`);
    } else if (g.phase === 'vary') {
      say(g, `${slow.name} ran out of time again, losing 1 point and the pick.`);
      g.picks = g.picks.filter((p) => p.player !== g.turn);
      nextPick(g, now);
    } else if (g.phase === 'goal') {
      finishShake(g, `${slow.name} did not set a Goal in time.`, {}, now);
    } else if (++g.passes >= g.players.length) {
      finishShake(g, 'Nobody moved in time. The shake is over.', {}, now);
    } else {
      say(g, `${slow.name} ran out of time again, losing 1 point and the turn.`);
      nextTurn(g, now, TIME.turn);
    }
  } else if (g.phase === 'vote') voidShake(g, now);
  else if (g.phase === 'write') {
    // Whoever may write but has not is taken to be passing.
    const w = g.writing;
    for (const id of w.may) if (!(id in w.papers)) w.papers[id] = null;
    const late = w.must.filter((id) => !(id in w.papers));
    for (const id of late) {
      penalize(g, id);
      say(g, `${nameOf(g, id)} ran out of time and loses 1 point.`);
    }
    if (late.length && !g.overtime) grantExtra(g, now);
    else score(g, now);
  }
  else if (g.phase === 'result') nextShake(g, now, random);
  g.rev++;
  return true;
}

/** Take a player out for good. An unfinished shake is thrown out and re-rolled. */
export function removePlayer(g, id, now = Date.now(), random = Math.random) {
  const at = g.players.findIndex((p) => p.id === id);
  if (at < 0 || g.phase === 'over') return;
  const [gone] = g.players.splice(at, 1);
  g.rev++;
  if (g.phase === 'opening' && g.players.length >= MIN_PLAYERS) {
    const current = g.opening.at(-1);
    current.rollers = current.rollers.filter((other) => other !== id);
    delete current.rolls[id];
    return settleRollOff(g, now, random);
  }
  const between = g.phase === 'result';
  if (at < g.setter || (between && !g.void && at === g.setter)) g.setter--;
  if (between && g.void) g.setter %= g.players.length || 1;
  if (g.players.length < MIN_PLAYERS) {
    g.result = { headline: `${gone.name} left the match.`, points: {} };
    g.writing = null;
    say(g, g.result.headline);
    return endMatch(g);
  }
  if (between) {
    say(g, `${gone.name} left the match.`);
    if (g.writing) g.writing = null; // the papers name a player who is gone
    if (g.players.every((p) => g.ready.includes(p.id))) nextShake(g, now, random);
    return;
  }
  g.setter %= g.players.length;
  g.shake--;
  startShake(g, now, random);
  say(g, `${gone.name} left the match, so the cubes were rolled again.`);
}

/** What one player is allowed to see: papers stay hidden until the shake ends. */
export function view(g, playerId) {
  const v = structuredClone(g);
  v.mayBonus = g.players.some((p) => p.id === playerId) && mayBonus(g, playerId);
  if (g.phase === 'write') {
    v.writing.answered = Object.keys(g.writing.papers);
    v.writing.papers = {};
  }
  return v;
}
