import { writingProblem, goalProblem, textOf } from '/shared/equation.js';
import { MAX_PLAYERS } from '/shared/config.js';

const app = document.getElementById('app');
const toastBox = document.getElementById('toast');
const rules = document.getElementById('rules');

// --- Small DOM helper -------------------------------------------------------

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const button = (label, onclick, props = {}) => h('button', { type: 'button', class: 'btn', onclick, ...props }, label);

let toastTimer;
function toast(message) {
  toastBox.textContent = message;
  toastBox.className = 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.className = ''; }, 5000);
}

// --- Connection -------------------------------------------------------------

const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
let socket;
let online = false;
let retry = 0;
let clockSkew = 0;
let S = null; // latest snapshot from the server
let tables = [];
let homeDraft = { name: store.get('name') ?? '', code: new URLSearchParams(location.search).get('table') ?? '', open: false, rounds: 2, relaxed: true };

function send(message) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  else toast('Not connected. Trying to reconnect.');
}
const act = (action) => send({ type: 'act', action, rev: S.match.rev });

function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket.onopen = () => {
    online = true;
    retry = 0;
    const seat = store.get('seat');
    if (seat) send({ type: 'resume', ...seat });
    render();
  };
  socket.onclose = () => {
    online = false;
    render();
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.type === 'error') toast(msg.message);
    else if (msg.type === 'tables') {
      tables = msg.tables;
      if (!S) render();
    } else if (msg.type === 'joined') {
      store.set('seat', { code: msg.code, token: msg.token });
      history.replaceState(null, '', `?table=${msg.code}`);
    } else if (msg.type === 'left') {
      store.set('seat', null);
      S = null;
      homeDraft.code = '';
      history.replaceState(null, '', '/');
      if (msg.message) toast(msg.message);
      render();
    } else if (msg.type === 'state') {
      clockSkew = msg.now - Date.now();
      announce(S, msg);
      S = msg;
      syncDraft();
      render();
    }
  };
}

function announce(before, after) {
  const log = after.match?.log ?? [];
  const seen = before?.match && before.match.shake === after.match?.shake ? before.match.log.length : 0;
  const fresh = log.slice(seen);
  if (fresh.length) document.getElementById('announce').append(h('p', {}, fresh.join(' ')));
}

// --- What this player is in the middle of doing ------------------------------

let draft = {};
function syncDraft() {
  const m = S.match;
  if (!m) return;
  const stage = [m.shake, m.phase, m.writing?.mode, m.phase === 'play' ? m.turn : '', m.players.length].join();
  if (draft.stage !== stage) {
    draft = {
      stage,
      cube: null,
      bonusOn: false,
      bonus: null,
      confirm: null,
      active: 'solution',
      solution: { tokens: [], caret: 0 },
      goal: { tokens: [], caret: 0 },
    };
    if (m.phase === 'write' && m.writing.mode !== 'nogoal') draft.goal = { tokens: [...m.goal], caret: m.goal.length };
  }
  if (!m.resources.includes(draft.cube)) draft.cube = null;
}

const me = () => S.match.players.find((p) => p.id === S.you);
const myTurn = () => S.match.players[S.match.turn]?.id === S.you;
const nameOf = (id) => S.match.players.find((p) => p.id === id)?.name ?? 'A player';
const iMayWrite = () => {
  const w = S.match.writing;
  return S.match.phase === 'write' && [...w.must, ...w.may].includes(S.you) && !w.answered.includes(S.you);
};
const editing = () => (S.match.phase === 'goal' && myTurn()) || iMayWrite();
const paperNow = () => ({ solution: draft.solution.tokens, goal: draft.goal.tokens });

function insert(token, field = draft[draft.active]) {
  field.tokens.splice(field.caret, 0, token);
  field.caret++;
}
function erase(field = draft[draft.active]) {
  if (!field.caret) return;
  const goalIsFixed = field === draft.goal && S.match.phase === 'write' && S.match.writing.mode !== 'nogoal';
  if (goalIsFixed && typeof field.tokens[field.caret - 1] === 'number') field.caret--;
  else field.tokens.splice(--field.caret, 1);
}

function tapCube(id) {
  const m = S.match;
  if (draft.bonusOn && draft.bonus === null && m.resources.includes(id) && ![...draft.goal.tokens].includes(id)) {
    draft.bonus = id;
  } else if (draft.bonus === id) {
    draft.bonus = null;
  } else if (m.phase === 'goal' && myTurn()) {
    const at = draft.goal.tokens.indexOf(id);
    if (at < 0) insert(id, draft.goal);
    else removeToken(draft.goal, at);
  } else if (iMayWrite()) {
    for (const name of ['solution', 'goal']) {
      const at = draft[name].tokens.indexOf(id);
      if (at >= 0) {
        removeToken(draft[name], at);
        return render();
      }
    }
    if (m.writing.mode !== 'nogoal') draft.active = 'solution';
    insert(id);
  } else if (m.phase === 'play' && myTurn()) {
    draft.cube = draft.cube === id ? null : id;
  }
  render();
}
function removeToken(field, at) {
  field.tokens.splice(at, 1);
  if (field.caret > at) field.caret--;
}

function moveTo(zone) {
  if (draft.cube === null) return;
  act({ type: 'move', cube: draft.cube, to: zone, bonus: draft.bonus });
}

// --- Pieces -----------------------------------------------------------------

const SIGN_NAMES = { '+': 'plus', '−': 'minus', '×': 'times', '÷': 'divided by', '^': 'to the power', '√': 'root' };

function cube(c, props = {}) {
  const flip = c.face === '6' || c.face === '9' ? ' underlined' : '';
  return h(props.onclick ? 'button' : 'span', {
    type: props.onclick ? 'button' : undefined,
    role: props.onclick ? undefined : 'img',
    'aria-label': `${c.color} ${SIGN_NAMES[c.face] ?? c.face}`,
    'data-key': `cube-${c.id}`,
    ...props,
    class: `cube ${c.color}${flip} ${props.class ?? ''}`,
  }, h('span', { 'aria-hidden': 'true' }, c.face));
}

function zone(name, title, note) {
  const m = S.match;
  const ids = m[name];
  const writing = iMayWrite();
  const usable = writing && m.writing.mode !== 'nogoal' && name !== 'forbidden';
  const mine = m.phase === 'play' && myTurn();
  const target = mine && draft.cube !== null && !(name === 'forbidden' && m.resources.length === 1);
  const used = writing ? paperNow().solution : [];
  const ghost = name === 'forbidden' && draft.bonus !== null ? [draft.bonus] : [];
  return h('section', {
    class: `zone ${name}${target ? ' target' : ''}`,
    'aria-label': title,
    ondragover: (e) => { if (mine) e.preventDefault(); },
    ondrop: (e) => {
      e.preventDefault();
      if (mine && draft.cube !== null) moveTo(name);
    },
  },
  h('header', {}, h('h3', {}, title), h('p', {}, note)),
  h('div', { class: 'cubes' },
    ids.map((id) => cube(m.cubes[id], {
      onclick: usable ? () => tapCube(id) : undefined,
      class: used.includes(id) ? 'used' : '',
      'aria-pressed': usable ? String(used.includes(id)) : undefined,
    })),
    ghost.map((id) => cube(m.cubes[id], { class: 'ghost', onclick: () => tapCube(id) }))),
  target && button(`Move to ${title}`, () => moveTo(name), { class: 'btn move', 'data-key': `to-${name}` }));
}

function resources() {
  const m = S.match;
  const active = editing() || (m.phase === 'play' && myTurn());
  const used = editing() ? [...paperNow().solution, ...paperNow().goal] : [];
  return h('section', { class: 'resources', 'aria-label': 'Resources' },
    h('header', {}, h('h3', {}, 'Resources'), h('p', {}, `${m.resources.length} ${m.resources.length === 1 ? 'cube' : 'cubes'} left`)),
    h('div', { class: 'cubes' }, m.resources.filter((id) => id !== draft.bonus).map((id) => cube(m.cubes[id], {
      onclick: active ? () => tapCube(id) : undefined,
      class: `${draft.cube === id ? 'picked' : ''} ${used.includes(id) ? 'used' : ''}`,
      'aria-pressed': active ? String(draft.cube === id || used.includes(id)) : undefined,
      draggable: m.phase === 'play' && myTurn() ? 'true' : undefined,
      ondragstart: (e) => {
        e.dataTransfer.setData('text/plain', String(id));
        draft.cube = id;
      },
    }))));
}

function editor(name, label, cubesOnly) {
  const field = draft[name];
  const m = S.match;
  const caret = () => h('span', { class: 'caret', 'aria-hidden': 'true' });
  const place = (at) => (e) => {
    e.stopPropagation();
    draft.active = name;
    field.caret = at;
    render();
  };
  const active = cubesOnly || draft.active === name;
  const parts = [];
  field.tokens.forEach((t, i) => {
    if (active && field.caret === i) parts.push(caret());
    parts.push(typeof t === 'number'
      ? cube(m.cubes[t], { onclick: place(i + 1), 'data-key': `${name}-${i}` })
      : h('button', { type: 'button', class: 'paren', onclick: place(i + 1), 'data-key': `${name}-${i}`, 'aria-label': t === '(' ? 'open parenthesis' : 'close parenthesis' }, t));
  });
  if (active && field.caret === field.tokens.length) parts.push(caret());
  return h('div', { class: `editor${active ? ' active' : ''}`, onclick: place(field.tokens.length) },
    h('button', { type: 'button', class: 'editor-label', onclick: place(field.tokens.length), 'aria-pressed': String(active), 'data-key': `edit-${name}` }, label),
    h('div', { class: 'tokens' }, parts, !field.tokens.length && h('span', { class: 'hint' }, 'Tap cubes to add them')));
}

function editorKeys(parens) {
  const key = (label, fn, aria) => button(label, () => { fn(); render(); }, { class: 'btn key', 'aria-label': aria, 'data-key': `key-${aria}` });
  const step = (d) => () => {
    const f = draft[draft.active];
    f.caret = Math.max(0, Math.min(f.tokens.length, f.caret + d));
  };
  return h('div', { class: 'keys' },
    parens && [key('(', () => insert('('), 'open parenthesis'), key(')', () => insert(')'), 'close parenthesis')],
    key('◀', step(-1), 'move left'), key('▶', step(1), 'move right'), key('⌫', () => erase(), 'delete'));
}

// --- The panel that says what is happening and what you can do ----------------

function headline() {
  const m = S.match;
  const w = m.writing;
  const turnName = m.players[m.turn]?.name;
  switch (m.phase) {
    case 'goal': return myTurn() ? 'Set the Goal' : `${turnName} is setting the Goal`;
    case 'vote': return `${nameOf(m.players[m.setter].id)} says there is no Goal`;
    case 'play': return myTurn() ? 'Your turn' : `${turnName}’s turn`;
    case 'write':
      if (w.mode === 'last') return 'Last cube played. Everyone writes';
      if (w.mode === 'nogoal') return `${w.challenger === S.you ? 'You say' : `${nameOf(w.challenger)} says`} there is a Goal`;
      return `${w.challenger === S.you ? 'You' : nameOf(w.challenger)} challenged ${w.mover === S.you ? 'you' : nameOf(w.mover)}: ${w.mode === 'now' ? 'Now' : 'Impossible'}`;
    case 'result': return m.result.headline;
    default: return 'Final scores';
  }
}

const bonusControl = () => {
  if (!S.match.mayBonus || S.match.resources.length < 2) return null;
  return button(draft.bonusOn ? 'Cancel bonus' : 'Bonus move', () => {
    draft.bonusOn = !draft.bonusOn;
    draft.bonus = null;
    render();
  }, { class: 'btn quiet', 'data-key': 'bonus' });
};

function challengeControls(kinds) {
  const m = S.match;
  if (m.lastMover === S.you) return null;
  if (draft.confirm) {
    const now = draft.confirm === 'now';
    return h('div', { class: 'confirm' },
      h('p', {}, now
        ? 'You will have to write a Solution using the mat and at most one more cube from Resources.'
        : `${nameOf(m.lastMover)} will have to write a Solution using the mat and anything left in Resources.`),
      button(`Challenge ${now ? 'Now' : 'Impossible'}`, () => {
        act({ type: 'challenge', kind: draft.confirm });
        draft.confirm = null;
      }, { class: 'btn danger', 'data-key': 'confirm' }),
      button('Go back', () => { draft.confirm = null; render(); }, { class: 'btn quiet' }));
  }
  return kinds.map((kind) => button(kind === 'now' ? 'Challenge Now' : 'Challenge Impossible',
    () => { draft.confirm = kind; render(); },
    { disabled: kind === 'now' && (m.resources.length < 2 || !(m.required.length + m.permitted.length)), 'data-key': `challenge-${kind}` }));
}

function writePanel() {
  const m = S.match;
  const w = m.writing;
  if (!iMayWrite()) {
    const waiting = [...w.must, ...w.may].filter((id) => !w.answered.includes(id));
    return h('p', { class: 'say' }, `Waiting for ${waiting.map(nameOf).join(' and ')}.`);
  }
  const optional = w.may.includes(S.you);
  const tip = {
    now: 'Use every Required cube, any Permitted cubes and at most one from Resources.',
    impossible: 'Use every Required cube and anything you like from Permitted and Resources.',
    last: 'Use every Required cube and any Permitted cubes.',
    nogoal: 'Make a Goal and a Solution that equals it, all from Resources.',
  }[w.mode];
  const problem = draft.solution.tokens.length ? writingProblem(m, w.mode, paperNow()) : null;
  return [
    h('p', { class: 'say' }, optional && `Write an Equation to side with ${nameOf(w.must[0])}, or pass to side against. `, tip),
    h('div', { class: 'equation' }, editor('solution', 'Solution'), h('span', { class: 'equals', 'aria-label': 'equals' }, '='), editor('goal', 'Goal')),
    h('p', { class: 'problem' }, problem ?? (draft.solution.tokens.length ? 'Written correctly. Does it equal the Goal?' : '')),
    h('div', { class: 'row' },
      editorKeys(true),
      button('Submit Equation', () => act({ type: 'submit', ...paperNow() }), { class: 'btn primary', disabled: !draft.solution.tokens.length || !!problem, 'data-key': 'submit' }),
      optional && button('Pass', () => act({ type: 'submit', pass: true }), { 'data-key': 'pass' })),
    w.mode === 'last' && Date.now() + clockSkew < w.challengeUntil && h('div', { class: 'row' }, challengeControls(['impossible'])),
  ];
}

function resultPanel() {
  const m = S.match;
  const w = m.writing;
  const over = m.phase === 'over';
  const equations = w?.verdicts && h('ul', { class: 'verdicts' }, Object.entries(w.verdicts).map(([id, v]) =>
    h('li', { class: v.correct ? 'right' : 'wrong' },
      h('b', {}, `${nameOf(id)}: ${v.correct ? 'correct' : 'not correct'}`),
      w.papers[id] && h('span', { class: 'written' }, `${textOf(w.papers[id].solution, m.cubes) || '(nothing)'} = ${textOf(w.papers[id].goal, m.cubes)}`),
      h('span', {}, v.reason))));
  if (over) {
    const ranked = [...m.players].sort((a, b) => b.score - a.score);
    const winners = ranked.filter((p) => p.score === ranked[0].score);
    return [
      h('p', { class: 'say' }, m.result.headline, ' ', h('b', {}, winners.length > 1 ? `${winners.map((p) => p.name).join(' and ')} tie.` : `${winners[0].name} wins with ${winners[0].score}.`)),
      equations,
      h('div', { class: 'row' },
        S.host === S.you && S.seats.length > 1
          ? button('Play again', () => send({ type: 'start' }), { class: 'btn primary' })
          : S.seats.length > 1 && h('p', { class: 'say' }, 'The host can start another game.'),
        button('Leave table', leave, { class: 'btn quiet' })),
    ];
  }
  const ready = m.ready.includes(S.you);
  return [
    equations,
    h('div', { class: 'row' },
      button(ready ? 'Waiting for the others' : 'Next shake', () => act({ type: 'ready' }), { class: 'btn primary', disabled: ready, 'data-key': 'ready' })),
  ];
}

function panel() {
  const m = S.match;
  if (m.phase === 'goal') {
    if (!myTurn()) return h('p', { class: 'say' }, 'Look over the cubes while you wait.');
    const problem = draft.goal.tokens.length ? goalProblem(draft.goal.tokens, m.cubes) : null;
    return [
      h('p', { class: 'say' }, draft.bonusOn && draft.bonus === null ? 'Tap the cube to send to Forbidden.' : 'Tap one to six cubes, in order.'),
      h('div', { class: 'equation' }, editor('goal', 'Goal', true)),
      h('p', { class: 'problem' }, problem ?? ''),
      h('div', { class: 'row' },
        button('Set Goal', () => act({ type: 'goal', cubes: draft.goal.tokens, bonus: draft.bonus }), { class: 'btn primary', disabled: !draft.goal.tokens.length || !!problem || (draft.bonusOn && draft.bonus === null), 'data-key': 'set-goal' }),
        bonusControl(),
        !draft.bonusOn && button('Declare no Goal', () => act({ type: 'noGoal' }), { class: 'btn quiet' })),
    ];
  }
  if (m.phase === 'vote') {
    if (m.players[m.setter].id === S.you || S.you in m.votes) return h('p', { class: 'say' }, 'Waiting for the others to agree or disagree.');
    return [
      h('p', { class: 'say' }, 'If everyone agrees, the cubes are rolled again. If you disagree, you have to write a Goal and a Solution for it.'),
      h('div', { class: 'row' },
        button('Agree', () => act({ type: 'vote', agree: true }), { class: 'btn primary' }),
        button('Disagree', () => act({ type: 'vote', agree: false }))),
    ];
  }
  if (m.phase === 'play') {
    let say = 'You can still challenge the last move.';
    if (myTurn()) {
      say = m.lastMover === S.you ? 'Pick a cube from Resources.' : 'Pick a cube from Resources, or challenge.';
      if (draft.bonusOn && draft.bonus === null) say = 'Pick the cube to send to Forbidden first.';
      else if (draft.bonusOn) say = 'Now pick a second cube and move it anywhere.';
      if (draft.cube !== null) say = 'Choose a section of the mat.';
    } else if (m.lastMover === S.you) say = 'The others may challenge your move.';
    return [
      h('p', { class: 'say' }, say),
      h('div', { class: 'row' }, !draft.confirm && myTurn() && bonusControl(), challengeControls(['now', 'impossible'])),
    ];
  }
  if (m.phase === 'write') return writePanel();
  return resultPanel();
}

// --- Screens ----------------------------------------------------------------

function leave() {
  if (S.match && S.match.phase !== 'over' && !confirm('Leave this game? You cannot come back to it.')) return;
  send({ type: 'leave' });
}

const face = (color, f) => cube({ id: `${color}${f}`, color, face: f });

function home() {
  const d = homeDraft;
  const withName = (message) => () => {
    if (!d.name.trim()) {
      toast('Enter your name first.');
      app.querySelector('#name').focus();
      return;
    }
    store.set('name', d.name);
    send({ ...message(), name: d.name });
  };
  const join = withName(() => ({ type: 'join', code: d.code }));
  return h('div', { class: 'home' },
    h('header', { class: 'hero' },
      h('div', { class: 'hero-cubes', 'aria-hidden': 'true' },
        h('span', { class: 'paren' }, '('), face('green', '5'), face('red', '+'), face('blue', '2'), h('span', { class: 'paren' }, ')'), face('blue', '×'), face('red', '3'),
        h('span', { class: 'equals' }, '='), face('blue', '2'), face('red', '1')),
      h('h1', {}, 'Equations'),
      h('p', {}, 'The Academic Games math strategy game, online for two or three players.'),
      button('How to play', () => rules.showModal(), { class: 'btn quiet' })),
    h('div', { class: 'sheet' },
      h('label', { class: 'field' }, 'Your name',
        h('input', { id: 'name', 'data-key': 'name', maxlength: 16, autocomplete: 'nickname', value: d.name, oninput: (e) => { d.name = e.target.value; } })),
      h('form', { class: 'join', onsubmit: (e) => { e.preventDefault(); join(); } },
        h('h2', {}, 'Join a table'),
        h('div', { class: 'row' },
          h('label', { class: 'field code' }, 'Table code',
            h('input', { 'data-key': 'code', maxlength: 4, autocapitalize: 'characters', autocomplete: 'off', value: d.code, oninput: (e) => { d.code = e.target.value; } })),
          h('button', { class: 'btn primary', 'data-key': 'join' }, 'Join')),
        h('h3', {}, 'Open tables'),
        tables.length
          ? h('ul', { class: 'tables' }, tables.map((t) => h('li', {},
            h('span', {}, h('b', {}, t.players.join(' and ')), ` ${t.players.length} of ${MAX_PLAYERS} seats, ${t.relaxed ? 'relaxed' : 'tournament'} clock`),
            button('Join', () => { d.code = t.code; join(); }, { 'aria-label': `Join ${t.players.join(' and ')}` }))))
          : h('p', { class: 'say' }, 'No open tables right now. Start one and others will see it here.')),
      h('form', { class: 'create', onsubmit: (e) => { e.preventDefault(); withName(() => ({ type: 'create', open: d.open, rounds: d.rounds, relaxed: d.relaxed }))(); } },
        h('h2', {}, 'Start a table'),
        h('label', { class: 'field' }, 'Goals set by each player',
          h('select', { 'data-key': 'rounds', onchange: (e) => { d.rounds = Number(e.target.value); } },
            [1, 2, 3].map((n) => h('option', { value: n, selected: d.rounds === n }, String(n))))),
        h('label', { class: 'field' }, 'Clock',
          h('select', { 'data-key': 'clock', onchange: (e) => { d.relaxed = e.target.value === 'relaxed'; } },
            h('option', { value: 'relaxed', selected: d.relaxed }, 'Relaxed: 3 minutes a turn'),
            h('option', { value: 'tournament', selected: !d.relaxed }, 'Tournament: 1 minute a turn'))),
        h('label', { class: 'check' },
          h('input', { type: 'checkbox', 'data-key': 'open', checked: d.open, onchange: (e) => { d.open = e.target.checked; } }), 'Let anyone online join'),
        h('button', { class: 'btn primary', 'data-key': 'create' }, 'Start a table'))));
}

function lobby() {
  const link = `${location.origin}/?table=${S.code}`;
  const host = S.host === S.you;
  return h('div', { class: 'lobby' },
    h('h1', {}, 'Table ', h('span', { class: 'code' }, S.code)),
    h('div', { class: 'sheet' },
      h('p', { class: 'say' }, 'Send this link to one or two other players:'),
      h('div', { class: 'row' }, h('input', { class: 'link', readonly: true, value: link, 'aria-label': 'Table link', 'data-key': 'link', onfocus: (e) => e.target.select() }),
        button('Copy link', async () => {
          try {
            await navigator.clipboard.writeText(link);
            toast('Link copied.');
          } catch { app.querySelector('.link').select(); }
        }, { 'data-key': 'copy' })),
      h('ul', { class: 'seats' }, S.seats.map((s) => h('li', {}, h('b', {}, s.name), s.id === S.you ? ' (you)' : '', s.id === S.host ? ' is hosting' : '', removable(s))),
        Array.from({ length: MAX_PLAYERS - S.seats.length }, (_, i) => h('li', { class: 'empty' }, S.seats.length + i < 2 ? 'Waiting for a player' : 'Optional third player'))),
      h('div', { class: 'row' },
        host ? button('Start game', () => send({ type: 'start' }), { class: 'btn primary', disabled: S.seats.length < 2, 'data-key': 'start' })
          : h('p', { class: 'say' }, 'The host starts the game.'),
        button('Leave table', leave, { class: 'btn quiet' }))));
}

function removable(seat) {
  if (!seat?.removableAt) return null;
  if (Date.now() + clockSkew < seat.removableAt) return h('span', { class: 'away' }, 'disconnected');
  return button('Remove', () => send({ type: 'remove', id: seat.id }), { class: 'btn small', 'aria-label': `Remove ${seat.name}` });
}

function table() {
  const m = S.match;
  const goalShown = m.goal.length > 0;
  return h('div', { class: 'table' },
    h('header', { class: 'players' },
      m.players.map((p, i) => {
        const active = (m.phase === 'goal' || m.phase === 'play') && m.turn === i;
        const won = m.result && m.result.points[p.id];
        return h('div', { class: `player${active ? ' active' : ''}` },
          h('span', { class: 'who' }, p.name, p.id === S.you && ' (you)'),
          h('span', { class: 'score' }, String(p.score).replace('-', '−')),
          won !== undefined && won !== null && h('span', { class: 'won' }, `+${won}`),
          removable(S.seats.find((s) => s.id === p.id)));
      })),
    h('section', { class: 'panel', 'aria-label': 'What to do' },
      h('div', { class: 'headline' }, h('h2', {}, headline()), h('time', { class: 'clock', id: 'clock' })),
      panel()),
    h('div', { class: 'mat' },
      h('section', { class: 'goal', 'aria-label': 'Goal' }, h('h3', {}, 'Goal'),
        h('div', { class: 'cubes' }, goalShown ? m.goal.map((id) => cube(m.cubes[id])) : h('span', { class: 'hint' }, 'Not set yet'))),
      zone('forbidden', 'Forbidden', 'Cannot be used'),
      zone('permitted', 'Permitted', 'May be used'),
      zone('required', 'Required', 'Must be used'),
      resources()),
    h('footer', { class: 'foot' },
      h('details', { class: 'log', open: draft.logOpen, ontoggle: (e) => { draft.logOpen = e.target.open; } },
        h('summary', {}, `Shake ${m.shake} of ${m.totalShakes}: moves so far`),
        h('ol', {}, m.log.map((line) => h('li', {}, line)))),
      h('div', { class: 'row' },
        button('How to play', () => rules.showModal(), { class: 'btn quiet' }),
        button('Leave', leave, { class: 'btn quiet' }))));
}

function render() {
  const focused = document.activeElement;
  const key = focused?.dataset?.key;
  const range = focused?.tagName === 'INPUT' && focused.type === 'text' ? [focused.selectionStart, focused.selectionEnd] : null;
  app.replaceChildren(...[
    !online && h('p', { class: 'offline', role: 'status' }, 'Connecting…'),
    !S ? home() : S.match ? table() : lobby(),
  ].filter(Boolean));
  if (key) {
    const el = app.querySelector(`[data-key="${CSS.escape(key)}"]`);
    el?.focus({ preventScroll: true });
    if (range && el?.setSelectionRange) el.setSelectionRange(...range);
  }
  drawClock();
}

// --- Clock ------------------------------------------------------------------

let wasRemovable = '';
function drawClock() {
  if (!S) return;
  const now = Date.now() + clockSkew;
  const el = document.getElementById('clock');
  if (el && S.match.deadline) {
    const left = Math.max(0, Math.ceil((S.match.deadline - now) / 1000));
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    el.classList.toggle('low', left <= 15 || S.match.overtime);
  }
  // Hand in whatever is written just before the extra minute runs out.
  if (S.match && online && iMayWrite() && draft.solution.tokens.length && !draft.sent && S.match.overtime && S.match.deadline - now < 1000) {
    draft.sent = true;
    act({ type: 'submit', ...paperNow() });
  }
}
setInterval(() => {
  drawClock();
  if (!S) return;
  const now = Date.now() + clockSkew;
  const w = S.match?.writing;
  const timed = JSON.stringify([S.seats.map((s) => s.removableAt !== null && now >= s.removableAt), !!w?.challengeUntil && now >= w.challengeUntil]);
  if (timed !== wasRemovable) {
    wasRemovable = timed;
    render();
  }
}, 250);

document.addEventListener('keydown', (e) => {
  if (!S?.match || !editing() || rules.open || e.ctrlKey || e.metaKey || e.altKey) return;
  const field = S.match.phase === 'goal' ? draft.goal : draft[draft.active];
  if (S.match.phase === 'goal') draft.active = 'goal';
  if ((e.key === '(' || e.key === ')') && S.match.phase === 'write') insert(e.key);
  else if (e.key === 'Backspace') erase(field);
  else if (e.key === 'ArrowLeft') field.caret = Math.max(0, field.caret - 1);
  else if (e.key === 'ArrowRight') field.caret = Math.min(field.tokens.length, field.caret + 1);
  else return;
  e.preventDefault();
  render();
});

render();
connect();
