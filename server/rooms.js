// Tables people sit at. Holds seats, connections and the running match; the
// rules themselves are in shared/game.js.
import { randomBytes, randomInt } from 'node:crypto';
import { MAX_PLAYERS, MIN_PLAYERS } from '../shared/config.js';
import { DIVISIONS, PICKING } from '../shared/variations.js';
import { decide, thinkingTime } from './ai.js';
import { createMatch, act, tick, removePlayer, view, RuleError } from '../shared/game.js';

const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O
const MAX_ROOMS = 500;
const ABANDONED_AFTER = 10 * 60_000;
export const REMOVABLE_AFTER = 45_000;
const AI_NAMES = ['Pi (AI)', 'Sigma (AI)', 'Delta (AI)'];

const random = () => randomInt(2 ** 32) / 2 ** 32;
const need = (ok, message) => {
  if (!ok) throw new RuleError(message);
};

const humans = (room) => room.seats.filter((s) => !s.ai);
const hasAI = (room) => room.seats.some((s) => s.ai);
const playing = (room) => !!room.match && room.match.phase !== 'over';

export function cleanName(name) {
  const text = typeof name === 'string' ? name.replace(/[\p{C}\s]+/gu, ' ').trim() : '';
  need(text, 'Enter a name first.');
  return [...text].slice(0, 16).join('');
}

export class Rooms {
  constructor(clock = Date.now) {
    this.clock = clock;
    this.rooms = new Map();
  }

  create({ name, open, rounds, relaxed, division, picking }) {
    need(this.rooms.size < MAX_ROOMS, 'The server is full. Try again later.');
    const person = cleanName(name);
    let code;
    do code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    while (this.rooms.has(code));
    const room = {
      code,
      open: open === true,
      rounds: [1, 2, 3].includes(rounds) ? rounds : 2,
      relaxed: relaxed === true,
      division: typeof division === 'string' && Object.hasOwn(DIVISIONS, division) ? division : 'basic',
      picking: typeof picking === 'string' && Object.hasOwn(PICKING, picking) ? picking : 'one',
      seats: [],
      match: null,
      minds: new Map(), // what each AI player has in mind, by seat id
      emptySince: null,
    };
    this.rooms.set(code, room);
    return { room, seat: this.#sit(room, person) };
  }

  join({ code, name }) {
    const room = this.#find(code);
    const person = cleanName(name);
    // Someone who lost their page gets their seat back by code and name.
    const mine = humans(room).find((s) => s.name.toLowerCase() === person.toLowerCase());
    if (mine && !mine.socket) return { room, seat: mine };
    if (playing(room)) {
      need(!mine, `${person} is still connected to that game. If that was you, close the other tab or wait half a minute, then try again.`);
      const away = humans(room).filter((s) => !s.socket).map((s) => s.name);
      need(!away.length, `That game has started. To get back in, use the name you played with: ${away.join(' or ')}.`);
      need(false, 'That game has already started.');
    }
    need(room.seats.length < MAX_PLAYERS, 'That table is full.');
    return { room, seat: this.#sit(room, person) };
  }

  resume({ code, token }) {
    const room = this.rooms.get(code);
    const seat = typeof token === 'string' && room?.seats.find((s) => s.token === token);
    return seat ? { room, seat } : null;
  }

  #find(code) {
    const room = typeof code === 'string' && this.rooms.get(code.trim().toUpperCase());
    need(room, 'There is no table with that code.');
    return room;
  }

  #sit(room, name, ai = false) {
    const taken = new Set(room.seats.map((s) => s.name));
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name} ${n}`;
    const seat = {
      id: randomBytes(6).toString('hex'),
      token: randomBytes(24).toString('hex'),
      name: unique,
      ai,
      socket: null,
      awaySince: ai ? null : this.clock(),
    };
    room.seats.push(seat);
    return seat;
  }

  // AI players only ever fill a table up to three.
  addAI(room, seat) {
    need(room.seats[0] === seat, 'Only the host can add AI players.');
    need(!playing(room), 'The game has already started.');
    need(room.seats.length < MAX_PLAYERS, 'That table is full.');
    this.#sit(room, this.#aiName(room), true);
  }

  #aiName(room) {
    return AI_NAMES.find((name) => !room.seats.some((s) => s.name === name));
  }

  start(room, seat) {
    need(room.seats[0] === seat, 'Only the host can start the game.');
    need(!playing(room), 'The game has already started.');
    need(room.seats.length >= MIN_PLAYERS, 'You need at least one other player.');
    need(!hasAI(room) || room.seats.length === MAX_PLAYERS, 'A game with an AI player needs three players.');
    room.minds.clear();
    room.match = createMatch(room.seats, { rounds: room.rounds, timeScale: room.relaxed ? 3 : 1, division: room.division, picking: room.picking }, this.clock(), random);
  }

  act(room, seat, { action, rev }) {
    need(room.match, 'The game has not started.');
    // A move or challenge aimed at a mat that has since changed must not land
    // on whatever came after it.
    if (['vary', 'goal', 'move', 'challenge'].includes(action?.type)) {
      need(rev === room.match.rev, 'Someone acted just before you. Look again.');
    }
    act(room.match, seat.id, action, this.clock(), random);
  }

  leave(room, seat) {
    if (playing(room) && hasAI(room) && !seat.ai && humans(room).length > 1) return this.#handOver(room, seat);
    room.seats = room.seats.filter((s) => s !== seat);
    if (room.match) removePlayer(room.match, seat.id, this.clock(), random);
    if (!humans(room).length) this.rooms.delete(room.code);
    return undefined;
  }

  // One person against one AI is not a game we offer, so another AI plays on
  // for whoever left, with their score and cubes.
  #handOver(room, seat) {
    const left = seat.name;
    Object.assign(seat, { ai: true, name: this.#aiName(room), socket: null, awaySince: null, token: randomBytes(24).toString('hex') });
    room.seats = [...humans(room), ...room.seats.filter((s) => s.ai)];
    room.match.players.find((p) => p.id === seat.id).name = seat.name;
    room.match.log.push(`${left} left. ${seat.name} plays on for them.`);
    room.match.rev++;
  }

  remove(room, by, id) {
    const seat = room.seats.find((s) => s.id === id);
    need(seat, 'That player has already left.');
    if (seat.ai) {
      need(room.seats[0] === by, 'Only the host can remove AI players.');
      need(!playing(room), 'An AI player cannot be removed during a game.');
      this.leave(room, seat);
      return;
    }
    need(!playing(room) || room.match.players.length > MIN_PLAYERS, 'Removing them would end the game. They can come back with the table code and their name.');
    need(!seat.socket && this.clock() - seat.awaySince >= REMOVABLE_AFTER, 'That player is still connected or has only just dropped.');
    this.leave(room, seat);
  }

  /** Run clocks. Returns the rooms that changed. */
  tick() {
    const now = this.clock();
    const changed = [];
    for (const room of this.rooms.values()) {
      if (room.seats.some((s) => s.socket)) room.emptySince = null;
      else {
        room.emptySince ??= now;
        if (now - room.emptySince > ABANDONED_AFTER) this.rooms.delete(room.code);
        continue;
      }
      if (!room.match) continue;
      const ticked = tick(room.match, now, random);
      if (this.#playAI(room, now) || ticked) changed.push(room);
    }
    return changed;
  }

  // Let one AI player act, if its thinking time is up. Each looks at the game
  // once after every change, through the same view a person gets.
  #playAI(room, now) {
    const { match } = room;
    if (match.phase === 'over') return false;
    for (const { id, ai } of room.seats) {
      if (!ai || !match.players.some((p) => p.id === id)) continue;
      if (!room.minds.has(id)) room.minds.set(id, { rev: null, at: 0, memory: {} });
      const mind = room.minds.get(id);
      if (mind.rev !== match.rev) Object.assign(mind, { rev: match.rev, at: now + thinkingTime(match, id, now, random), done: false });
      if (mind.done || now < mind.at) continue;
      mind.done = true;
      try {
        const action = decide(view(match, id), id, mind.memory, { now, random });
        if (!action) continue;
        act(match, id, action, now, random);
        return true;
      } catch (e) {
        // The clock moves the game on if an AI player ever gets stuck.
        console.error('AI player:', e);
      }
    }
    return false;
  }

  openTables() {
    return [...this.rooms.values()]
      .filter((r) => r.open && !r.match && r.seats.length < MAX_PLAYERS && r.seats.some((s) => s.socket))
      .slice(0, 50)
      .map((r) => ({ code: r.code, players: r.seats.map((s) => s.name), rounds: r.rounds, relaxed: r.relaxed, division: r.division, picking: r.picking }));
  }

  snapshot(room, seat) {
    const now = this.clock();
    return {
      type: 'state',
      now,
      you: seat.id,
      code: room.code,
      open: room.open,
      rounds: room.rounds,
      relaxed: room.relaxed,
      division: room.division,
      picking: room.picking,
      host: room.seats[0].id,
      seats: room.seats.map((s) => ({ id: s.id, name: s.name, ai: s.ai, removableAt: s.ai || s.socket ? null : s.awaySince + REMOVABLE_AFTER })),
      match: room.match && view(room.match, seat.id),
    };
  }
}
