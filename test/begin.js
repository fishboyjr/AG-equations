import { createMatch, act } from '../shared/game.js';

// Player a rolls a 3 and the rest a 0, so a sets the first Goal.
export function begin(players, opts) {
  const g = createMatch(players, opts, 0);
  players.forEach(({ id }, i) => act(g, id, { type: 'rollRed' }, 0, () => (i ? 0 : 0.5)));
  return g;
}
