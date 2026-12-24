import { writingProblem, goalProblem, goalTokens, usesOf, turnsOf, cubesIn, cubeOf } from '/shared/equation.js';
import { DIVISIONS, PICKING, describe, labelOf, variationProblem, rulesOf, wildMeanings } from '/shared/variations.js';
import { MAX_PLAYERS, POINTS } from '/shared/config.js';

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
let elsewhere = false; // this player's seat is in use in another tab
const version = document.querySelector('meta[name=version]').content; // of the server this page came from
let retry = 0;
let clockSkew = 0;
let S = null; // latest snapshot from the server
let tables = [];
let homeDraft = { name: store.get('name') ?? '', code: new URLSearchParams(location.search).get('table') ?? '', open: false, rounds: 2, relaxed: true, division: DIVISIONS[store.get('division')] ? store.get('division') : 'basic', picking: PICKING[store.get('picking')] ? store.get('picking') : 'one' };

function send(message) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  else toast('Not connected. Trying to reconnect.');
}
const act = (action) => send({ type: 'act', action, rev: S.match.rev });

function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?v=${version}`);
  socket.onopen = () => {
    online = true;
    retry = 0;
    const seat = store.get('seat');
    if (seat && !elsewhere) send({ type: 'resume', ...seat });
    render();
  };
  socket.onclose = () => {
    online = false;
    render();
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.type === 'version') {
      // Reload once per update; if that somehow brings the old page back, say so instead of looping.
      if (version === msg.version) return;
      if (store.get('reloadedFor') === msg.version) return toast('The game has been updated. Please refresh this page.');
      store.set('reloadedFor', msg.version);
      location.reload();
    } else if (msg.type === 'error') toast(msg.message);
    else if (msg.type === 'tables') {
      tables = msg.tables;
      if (!S) render();
    } else if (msg.type === 'joined') {
      store.set('seat', { code: msg.code, token: msg.token });
      history.replaceState(null, '', `?table=${msg.code}`);
    } else if (msg.type === 'left' && msg.elsewhere) {
      // Another tab or device has the seat. Keep it on file and offer it back.
      S = null;
      elsewhere = true;
      render();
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
  const stage = [m.shake, m.phase, m.writing?.mode, m.phase === 'play' ? m.turn : '', m.variations.length, m.opening.length, m.players.length].join();
  if (draft.stage !== stage) {
    draft = {
      stage,
      cube: null,
      bonusOn: false,
      bonus: null,
      confirm: null,
      forfeit: false,
      wild: null,
      choices: {},
      active: 'solution',
      solution: { tokens: [], caret: 0 },
      goal: { tokens: [], caret: 0 },
    };
    if (m.phase === 'write' && m.writing.mode !== 'nogoal') draft.goal = { tokens: goalTokens(m), caret: 0 };
    draft.goal.caret = draft.goal.tokens.length;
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
const paperNow = () => ({ solution: draft.solution.tokens, goal: draft.goal.tokens, wild: draft.wild });
const isCube = (t) => typeof t !== 'string';

function insert(token, field = draft[draft.active]) {
  field.tokens.splice(field.caret, 0, token);
  field.caret++;
}
function erase(field = draft[draft.active]) {
  if (!field.caret) return;
  const goalIsFixed = field === draft.goal && S.match.phase === 'write' && S.match.writing.mode !== 'nogoal';
  if (goalIsFixed && isCube(field.tokens[field.caret - 1])) field.caret--;
  else field.tokens.splice(--field.caret, 1);
}

function tapCube(id) {
  const m = S.match;
  if (draft.bonusOn && draft.bonus === null && m.resources.includes(id) && !cubesIn(draft.goal.tokens).includes(id)) {
    draft.bonus = id;
  } else if (draft.bonus === id) {
    draft.bonus = null;
  } else if (m.phase === 'goal' && myTurn()) {
    const at = draft.goal.tokens.findIndex((t) => isCube(t) && cubeOf(t) === id);
    if (at < 0) insert(id, draft.goal);
    else removeToken(draft.goal, at);
  } else if (iMayWrite()) {
    const again = rulesOf(m).multipleOps && draft.active === 'solution' && !/[0-9]/.test(symbolOf(id));
    for (const name of ['solution', 'goal']) {
      const at = draft[name].tokens.findIndex((t) => isCube(t) && cubeOf(t) === id);
      if (at >= 0 && again && name === 'solution') break;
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
// What a cube stands for once this player's choice for wild cubes is applied.
function symbolOf(id) {
  const { face } = S.match.cubes[id];
  return draft.wild && face === rulesOf(S.match).wild ? draft.wild : face;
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

const USES = {
  sw: 'Sideways', ud: 'Upside down', exp: 'Exponent', rem: 'Remainder', log: 'Log', lcm: 'LCM', gcf: 'GCF', ten: 'Digit ten', eleven: 'Digit eleven',
};
// A token's special use as classes and a caption for its cube.
function dress(t) {
  if (typeof t !== 'object') return {};
  const turned = `${t.sw || t.as === 'rem' || t.as === 'log' ? ' sw' : ''}${t.ud ? ' ud' : ''}${t.exp ? ' exp' : ''}`;
  const tag = t.p ? `10${[...String(t.p)].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c] ?? '⁻').join('')}` : { rem: 'rem', log: 'log', lcm: 'LCM', gcf: 'GCF', ten: 'ten', eleven: 'elev' }[t.as];
  const said = [t.sw && 'sideways', t.ud && 'upside down', t.exp && 'exponent', t.as && USES[t.as], t.p && `power ${t.p}`].filter(Boolean).join(', ');
  return { turned, tag, said };
}

function cube(c, { token, ...props } = {}) {
  const { turned = '', tag, said } = dress(token);
  const flip = (c.face === '6' || c.face === '9' ? ' underlined' : '') + turned;
  return h(props.onclick ? 'button' : 'span', {
    type: props.onclick ? 'button' : undefined,
    role: props.onclick ? undefined : 'img',
    'aria-label': `${c.color} ${SIGN_NAMES[c.face] ?? c.face}${said ? `, ${said}` : ''}`,
    'data-key': `cube-${c.id}`,
    ...props,
    class: `cube ${c.color}${flip} ${props.class ?? ''}`,
  }, h('span', { 'aria-hidden': 'true' }, c.face), tag && h('small', { 'aria-hidden': 'true' }, tag));
}

function zone(name, title, note) {
  const m = S.match;
  const ids = m[name];
  const writing = iMayWrite();
  const usable = writing && m.writing.mode !== 'nogoal' && name !== 'forbidden';
  const mine = m.phase === 'play' && myTurn();
  const target = mine && draft.cube !== null && !(name === 'forbidden' && m.resources.length === 1);
  const used = writing ? cubesIn(draft.solution.tokens) : [];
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
  const used = editing() ? cubesIn([...draft.solution.tokens, ...draft.goal.tokens]) : [];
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

const WRITTEN = { ' ': 'space', '(': 'open parenthesis', ')': 'close parenthesis', '!': 'factorial', '.': 'decimal point' };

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
    parts.push(isCube(t)
      ? cube(m.cubes[cubeOf(t)], { token: t, onclick: place(i + 1), 'data-key': `${name}-${i}` })
      : h('button', { type: 'button', class: t === ' ' ? 'gap' : 'paren', onclick: place(i + 1), 'data-key': `${name}-${i}`, 'aria-label': WRITTEN[t] }, t));
  });
  if (active && field.caret === field.tokens.length) parts.push(caret());
  return h('div', { class: `editor${active ? ' active' : ''}`, onclick: place(field.tokens.length) },
    h('button', { type: 'button', class: 'editor-label', onclick: place(field.tokens.length), 'aria-pressed': String(active), 'data-key': `edit-${name}` }, label),
    h('div', { class: 'tokens' }, parts, !field.tokens.length && h('span', { class: 'hint' }, 'Tap cubes to add them')));
}

function editorKeys(parens) {
  const key = (label, fn, aria) => button(label, () => { fn(); render(); }, { class: 'btn key', 'aria-label': aria, 'data-key': `key-${aria}` });
  const step = (d) => () => {
    const f = parens ? draft[draft.active] : draft.goal;
    f.caret = Math.max(0, Math.min(f.tokens.length, f.caret + d));
  };
  const r = rulesOf(S.match);
  const written = [...'()', ' ', r.factorial && '!', r.decimalGoal && draft.active === 'goal' && '.'].filter(Boolean);
  return h('div', { class: 'keys' },
    parens ? written.map((t) => key(t === ' ' ? 'Space' : t, () => insert(t), WRITTEN[t])) : key('Space', () => insert(' ', draft.goal), 'space'),
    key('◀', step(-1), 'move left'), key('▶', step(1), 'move right'), key('⌫', () => erase(parens ? undefined : draft.goal), 'delete'));
}

// Special ways to use the cube just before the caret, when the variations in
// play give it any, and what wild cubes stand for.
function cubeOptions() {
  const m = S.match;
  const r = rulesOf(m);
  const setting = m.phase === 'goal';
  const field = setting ? draft.goal : draft[draft.active];
  const at = field.caret - 1;
  const t = field.tokens[at];
  const out = [];
  if (!setting && r.wild && m.cubes.some((c) => c.face === r.wild)) {
    out.push(h('label', { class: 'choice' }, `Each ${r.wild} stands for`,
      h('select', { 'data-key': 'wild', onchange: (e) => { draft.wild = e.target.value === r.wild ? null : e.target.value; render(); } },
        wildMeanings(r).map((s) => h('option', { value: s, selected: s === (draft.wild ?? r.wild) }, s)))));
  }
  if (t !== undefined && isCube(t)) {
    const id = cubeOf(t);
    const fixed = draft.active === 'goal' && !setting && m.writing.mode !== 'nogoal';
    const uses = setting ? turnsOf(id, m) : usesOf(id, m, { inGoal: fixed, wild: draft.wild });
    const now = typeof t === 'object' ? t : { c: id };
    const put = (next) => {
      field.tokens[at] = Object.keys(next).some((k) => k !== 'c') ? next : id;
      render();
    };
    const toggle = (use) => () => {
      const next = { ...now };
      const named = !['sw', 'ud', 'exp'].includes(use);
      if (named) {
        if (next.as === use) delete next.as;
        else next.as = use;
      } else if (next[use]) delete next[use];
      else {
        next[use] = true;
        // A Goal cube can be turned only one way.
        if (setting || draft.active === 'goal') delete next[{ sw: 'ud', ud: 'sw' }[use]];
      }
      put(next);
    };
    const power = (d) => () => {
      const next = { ...now, p: (now.p ?? 0) + d };
      if (!next.p) delete next.p;
      if (Math.abs(next.p ?? 0) <= 12) put(next);
    };
    if (uses.length) {
      out.push(h('div', { class: 'choice' }, `Use this ${m.cubes[id].face} as`,
        uses.map((use) => (use === 'p'
          ? h('span', { class: 'stepper' },
            button('−', power(-1), { class: 'btn key', 'aria-label': 'lower power', 'data-key': 'use-p-' }),
            h('b', {}, `${r.base}${now.p ? '' : '⁰'}${now.p ? [...String(now.p)].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c] ?? '⁻').join('') : ''}`),
            button('+', power(1), { class: 'btn key', 'aria-label': 'higher power', 'data-key': 'use-p+' }))
          : button(USES[use], toggle(use), { class: 'btn toggle', 'aria-pressed': String(now[use] === true || now.as === use), 'data-key': `use-${use}` })))));
    }
  }
  return out.length ? h('div', { class: 'row' }, out) : null;
}

// The writer's cubes, as handed in.
function written(paper) {
  const m = S.match;
  const side = (tokens) => tokens.map((t) => (isCube(t) ? cube(m.cubes[cubeOf(t)], { token: t }) : h('span', { class: t === ' ' ? 'space' : 'paren' }, t)));
  return [
    h('div', { class: 'written' }, paper.solution.length ? side(paper.solution) : 'nothing', h('span', { class: 'equals' }, '='), side(paper.goal)),
    paper.wild && h('span', {}, `Each ${rulesOf(m).wild} stands for ${paper.wild}.`),
  ];
}

function variationPicker() {
  const m = S.match;
  const { optional } = m.picks[0];
  const required = m.picks.filter((p) => p.player === m.turn && !p.optional).length;
  const two = S.picking === 'official' && m.players.length === 2 && m.turn !== m.setter;
  let say = 'It applies to everyone for this shake. Look over the cubes below first.';
  if (optional) say = 'You may pick a second one.';
  else if (two) say = `Pick ${required === 2 ? 1 : 2} of 2. With two players, the one who is not setting the Goal picks two.`;
  const list = DIVISIONS[m.division].choose.map((id) => {
    const v = describe(id, m.division);
    const problem = variationProblem(m, id);
    const allowed = (v.choices ?? []).filter((c) => !variationProblem(m, id, c));
    const choice = allowed.includes(draft.choices[id]) ? draft.choices[id] : allowed[0];
    const stuck = problem ?? (v.choices && !allowed.length ? 'It would have no effect on these cubes.' : null);
    return h('li', { class: stuck ? 'off' : '' },
      h('div', {}, h('b', {}, v.name), h('p', {}, stuck ?? v.text)),
      !stuck && v.choices && h('select', {
        'aria-label': `${v.name}: value`, 'data-key': `choice-${id}`,
        onchange: (e) => { draft.choices[id] = allowed[e.target.selectedIndex]; render(); },
      }, allowed.map((c) => h('option', { selected: c === choice }, String(c)))),
      !stuck && button('Pick', () => act({ type: 'vary', variation: id, choice: v.choices ? choice : undefined }), { 'aria-label': `Pick ${v.name}`, 'data-key': `pick-${id}` }));
  });
  return [
    h('p', { class: 'say' }, say),
    h('ul', { class: 'variations' }, list),
    optional && button('No more for me', () => act({ type: 'noMoreVariations' }), { 'data-key': 'no-more' }),
  ];
}

// The red cubes rolled to decide who sets the first Goal.
function rollOffs() {
  const m = S.match;
  return m.opening.map(({ rollers, rolls }) => h('div', { class: 'rolls' }, rollers.map((id) => h('div', {},
    rolls[id] ? cube({ id: `roll-${id}`, color: 'red', face: rolls[id] }) : h('span', { class: 'cube blank', role: 'img', 'aria-label': 'not rolled yet' }),
    h('span', {}, id === S.you ? 'You' : nameOf(id))))));
}

function openingPanel() {
  const { rollers, rolls } = S.match.opening.at(-1);
  const mine = rollers.includes(S.you) && !(S.you in rolls);
  const waiting = rollers.filter((id) => !(id in rolls)).map(nameOf);
  return [
    h('p', { class: 'say' }, 'The highest red cube sets the first Goal. + and − are worth less than 0.'),
    rollOffs(),
    mine ? h('div', { class: 'row' }, button('Roll a red cube', () => act({ type: 'rollRed' }), { class: 'btn primary', 'data-key': 'roll' }))
      : h('p', { class: 'say' }, `Waiting for ${waiting.join(' and ')}.`),
  ];
}

function inPlay() {
  const m = S.match;
  const all = [...DIVISIONS[m.division].always.map((id) => ({ id })), ...m.variations];
  if (!all.length) return null;
  return h('details', { class: 'inplay', open: draft.rulesOpen, ontoggle: (e) => { draft.rulesOpen = e.target.open; } },
    h('summary', {}, h('b', {}, 'In play: '), all.map((v) => labelOf(v, m.division)).join(', ')),
    h('ul', {}, all.map((v) => h('li', {}, h('b', {}, labelOf(v, m.division)), ` ${describe(v.id, m.division).text}`))));
}

// --- The panel that says what is happening and what you can do ----------------

function headline() {
  const m = S.match;
  const w = m.writing;
  const turnName = m.players[m.turn]?.name;
  switch (m.phase) {
    case 'opening': return m.opening.length > 1 ? 'Tied. Roll again' : 'Who goes first?';
    case 'vary': return myTurn() ? 'Pick a variation' : `${turnName} is picking a variation`;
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
    h('p', { class: 'say' }, optional && `Write an Equation to side with ${nameOf(w.must[0])}, or pass to side against. `, tip, ' Parentheses are optional: without them, × and ÷ come before + and −.'),
    h('div', { class: 'equation' }, editor('solution', 'Solution'), h('span', { class: 'equals', 'aria-label': 'equals' }, '='), editor('goal', 'Goal')),
    cubeOptions(),
    h('p', { class: 'problem' }, problem ?? (draft.solution.tokens.length ? (rulesOf(m).k ? `Written correctly. Does it differ from the Goal by a multiple of ${rulesOf(m).k}?` : 'Written correctly. Does it equal the Goal?') : '')),
    draft.forfeit ? h('div', { class: 'confirm' },
      h('p', {}, `Forfeit? You will not write an Equation and will score ${POINTS.wrong} for this shake.`),
      button('Yes, forfeit', () => act({ type: 'submit', pass: true }), { class: 'btn danger', 'data-key': 'confirm-forfeit' }),
      button('Keep writing', () => { draft.forfeit = false; render(); }, { class: 'btn quiet', 'data-key': 'keep-writing' })) : h('div', { class: 'row' },
      editorKeys(true),
      button('Submit Equation', () => act({ type: 'submit', ...paperNow() }), { class: 'btn primary', disabled: !draft.solution.tokens.length || !!problem, 'data-key': 'submit' }),
      optional ? button('Pass', () => act({ type: 'submit', pass: true }), { 'data-key': 'pass' })
        : button('Forfeit', () => { draft.forfeit = true; render(); }, { class: 'btn quiet', 'data-key': 'forfeit' })),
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
      w.papers[id] && written(w.papers[id]),
      h('span', {}, v.reason))));
  if (over) {
    const ranked = [...m.players].sort((a, b) => b.score - a.score);
    const winners = ranked.filter((p) => p.score === ranked[0].score);
    return [
      h('p', { class: 'say' }, m.result.headline, ' ', h('b', {}, winners.length > 1 ? `${winners.map((p) => p.name).join(' and ')} tie.` : `${winners[0].name} wins with ${winners[0].score}.`)),
      equations,
      S.host === S.you && cannotStart() && h('p', { class: 'say' }, cannotStart()),
      h('div', { class: 'row' },
        S.host === S.you
          ? [button('Play again', () => send({ type: 'start' }), { class: 'btn primary', disabled: !!cannotStart(), 'data-key': 'again' }), addAI()]
          : h('p', { class: 'say' }, 'The host can start another game.'),
        button('Leave table', leave, { class: 'btn quiet' })),
    ];
  }
  const ready = m.ready.includes(S.you);
  const others = m.players.filter((p) => p.id !== S.you);
  const waiting = others.filter((p) => !m.ready.includes(p.id)).map((p) => p.name).join(' and ');
  const done = others.filter((p) => m.ready.includes(p.id)).map((p) => p.name);
  const news = done.length > 0 && `${done.join(' and ')} ${done.length > 1 ? 'are' : 'is'} ready for the next shake.`;
  return [
    equations,
    news && h('p', { class: 'say' }, h('b', {}, news)),
    h('div', { class: 'row' },
      button(ready ? `Waiting for ${waiting}` : 'Next shake', () => act({ type: 'ready' }), { class: 'btn primary', disabled: ready, 'data-key': 'ready' })),
  ];
}

function panel() {
  const m = S.match;
  if (m.phase === 'opening') return openingPanel();
  if (m.phase === 'vary') return myTurn() ? variationPicker() : h('p', { class: 'say' }, 'Look over the cubes while you wait.');
  if (m.phase === 'goal') {
    if (!myTurn()) return h('p', { class: 'say' }, 'Look over the cubes while you wait.');
    const problem = draft.goal.tokens.length ? goalProblem(draft.goal.tokens, m) : null;
    return [
      h('p', { class: 'say' }, draft.bonusOn && draft.bonus === null ? 'Tap the cube to send to Forbidden.' : 'Tap one to six cubes, in order. To group them like parentheses, leave a space: 2×\u00a0\u00a0\u00a03+5 means 2×(3+5).'),
      h('div', { class: 'equation' }, editor('goal', 'Goal', true)),
      editorKeys(false),
      cubeOptions(),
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

// "Elementary division, variations off"
function tableRules({ division, picking }) {
  const { name, choose } = DIVISIONS[division];
  return `${name} division${choose.length ? `, variations ${{ one: 'one each', off: 'off', official: 'tournament' }[picking]}` : ''}`;
}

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
      h('p', {}, 'The Academic Games math strategy game, online with friends or AI players.'),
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
        h('p', { class: 'say' }, 'Lost your page during a game? Enter the same name and code to get back in.'),
        h('h3', {}, 'Open tables'),
        tables.length
          ? h('ul', { class: 'tables' }, tables.map((t) => h('li', {},
            h('span', {}, h('b', {}, t.players.join(' and ')), ` ${tableRules(t)}, ${t.players.length} of ${MAX_PLAYERS} seats, ${t.relaxed ? 'relaxed' : 'tournament'} clock`),
            button('Join', () => { d.code = t.code; join(); }, { 'aria-label': `Join ${t.players.join(' and ')}` }))))
          : h('p', { class: 'say' }, 'No open tables right now. Start one and others will see it here.')),
      h('form', { class: 'create', onsubmit: (e) => { e.preventDefault(); withName(() => ({ type: 'create', open: d.open, rounds: d.rounds, relaxed: d.relaxed, division: d.division, picking: d.picking }))(); } },
        h('h2', {}, 'Start a table'),
        h('label', { class: 'field' }, 'Division',
          h('select', { 'data-key': 'division', onchange: (e) => { d.division = e.target.value; store.set('division', d.division); render(); } },
            Object.entries(DIVISIONS).map(([id, v]) => h('option', { value: id, selected: d.division === id }, `${v.name}: ${v.note}`)))),
        DIVISIONS[d.division].choose.length > 0 && h('label', { class: 'field' }, 'Variations',
          h('select', { 'data-key': 'picking', onchange: (e) => { d.picking = e.target.value; store.set('picking', d.picking); } },
            Object.entries(PICKING).map(([id, v]) => h('option', { value: id, selected: d.picking === id }, `${v.name}: ${v.note}`)))),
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

function movedAway() {
  return h('div', { class: 'lobby' },
    h('h1', {}, 'Open in another tab'),
    h('div', { class: 'sheet' },
      h('p', { class: 'say' }, 'You are playing this game in another tab or window. You can carry on there, or move it here.'),
      h('div', { class: 'row' }, button('Play here', () => {
        const seat = store.get('seat');
        elsewhere = false;
        if (seat) send({ type: 'resume', ...seat });
        else render();
      }, { class: 'btn primary', 'data-key': 'play-here' }))));
}

// Two people, three people, or a table of three with one or two AI players.
function cannotStart() {
  const ai = S.seats.filter((s) => s.ai).length;
  if (S.seats.length === MAX_PLAYERS) return null;
  if (ai) return 'A game with an AI player needs three players. Add another AI player or invite someone.';
  return S.seats.length < 2 ? 'Invite someone, or add two AI players.' : null;
}

const addAI = () => S.host === S.you && S.seats.length < MAX_PLAYERS
  && button('Add AI player', () => send({ type: 'addAI' }), { 'data-key': 'add-ai' });

function seatList() {
  const empty = MAX_PLAYERS - S.seats.length;
  const optional = empty === 1 && !cannotStart();
  return h('ul', { class: 'seats' }, S.seats.map((s) => h('li', {}, h('b', {}, s.name),
    s.ai ? ` plays at ${DIVISIONS[S.division].name} level` : `${s.id === S.you ? ' (you)' : ''}${s.id === S.host ? ' is hosting' : ''}`,
    s.ai && S.host === S.you ? button('Remove', () => send({ type: 'remove', id: s.id }), { class: 'btn small', 'aria-label': `Remove ${s.name}` }) : removable(s))),
  Array.from({ length: empty }, () => h('li', { class: 'empty' }, optional ? 'Optional third player' : 'Waiting for a player')));
}

function lobby() {
  const link = `${location.origin}/?table=${S.code}`;
  const host = S.host === S.you;
  return h('div', { class: 'lobby' },
    h('h1', {}, 'Table ', h('span', { class: 'code' }, S.code)),
    h('div', { class: 'sheet' },
      h('p', {}, h('b', {}, tableRules(S)), `, ${S.relaxed ? 'relaxed' : 'tournament'} clock`),
      h('p', { class: 'say' }, 'Send this link to one or two other players:'),
      h('div', { class: 'row' }, h('input', { class: 'link', readonly: true, value: link, 'aria-label': 'Table link', 'data-key': 'link', onfocus: (e) => e.target.select() }),
        button('Copy link', async () => {
          try {
            await navigator.clipboard.writeText(link);
            toast('Link copied.');
          } catch { app.querySelector('.link').select(); }
        }, { 'data-key': 'copy' })),
      seatList(),
      host && cannotStart() && h('p', { class: 'say' }, cannotStart()),
      h('div', { class: 'row' },
        host ? button('Start game', () => send({ type: 'start' }), { class: 'btn primary', disabled: !!cannotStart(), 'data-key': 'start' })
          : h('p', { class: 'say' }, 'The host starts the game.'),
        addAI(),
        button('Leave table', leave, { class: 'btn quiet' }))));
}

function removable(seat) {
  if (!seat?.removableAt) return null;
  if (Date.now() + clockSkew < seat.removableAt) return h('span', { class: 'away' }, 'disconnected');
  const m = S.match;
  // With two players this would end the game, and they may only have dropped off.
  if (m && m.phase !== 'over' && m.players.length === 2) return h('span', { class: 'away' }, 'disconnected');
  return button('Remove', () => {
    if (confirm(`Remove ${seat.name}? They will not be able to come back to this game.`)) send({ type: 'remove', id: seat.id });
  }, { class: 'btn small', 'aria-label': `Remove ${seat.name}` });
}

function table() {
  const m = S.match;
  const goalShown = m.goal.length > 0;
  return h('div', { class: 'table' },
    h('header', { class: 'players' },
      m.players.map((p, i) => {
        const active = ['vary', 'goal', 'play'].includes(m.phase) && m.turn === i;
        const won = m.result && m.result.points[p.id];
        return h('div', { class: `player${active ? ' active' : ''}` },
          h('span', { class: 'who' }, p.name, p.id === S.you && ' (you)'),
          h('span', { class: 'score' }, String(p.score).replace('-', '−')),
          won !== undefined && won !== null && h('span', { class: 'won' }, `+${won}`),
          m.phase === 'result' && m.ready.includes(p.id) && h('span', { class: 'ready' }, '✓ Ready'),
          removable(S.seats.find((s) => s.id === p.id)));
      })),
    h('section', { class: 'panel', 'aria-label': 'What to do' },
      h('div', { class: 'headline' }, h('h2', {}, headline()), h('time', { class: 'clock', id: 'clock' })),
      panel()),
    m.shake === 1 && ['vary', 'goal'].includes(m.phase) && h('section', { class: 'decided', 'aria-label': 'Who goes first' },
      h('p', {}, `${m.setter === m.players.findIndex((p) => p.id === S.you) ? 'You' : m.players[m.setter].name} rolled highest and ${m.players[m.setter].id === S.you ? 'set' : 'sets'} the first Goal.`), rollOffs()),
    m.cubes.length > 0 && inPlay(),
    m.cubes.length > 0 && h('div', { class: 'mat' },
      h('section', { class: 'goal', 'aria-label': 'Goal' }, h('h3', {}, 'Goal'),
        h('div', { class: 'cubes' }, goalShown ? m.goal.map((id, i) => cube(m.cubes[id], { token: { c: id, ...m.goalTurns[id] }, class: m.goalGaps.includes(i) ? 'after-gap' : '' })) : h('span', { class: 'hint' }, 'Not set yet'))),
      zone('forbidden', 'Forbidden', 'Cannot be used'),
      zone('permitted', 'Permitted', 'May be used'),
      zone('required', 'Required', 'Must be used'),
      resources()),
    h('footer', { class: 'foot' },
      m.cubes.length > 0 && h('details', { class: 'log', open: draft.logOpen, ontoggle: (e) => { draft.logOpen = e.target.open; } },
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
  const scrolled = app.querySelector('.variations')?.scrollTop;
  app.replaceChildren(...[
    !online && h('p', { class: 'offline', role: 'status' }, 'Connecting…'),
    elsewhere ? movedAway() : !S ? home() : S.match ? table() : lobby(),
  ].filter(Boolean));
  if (scrolled) app.querySelector('.variations')?.scrollTo(0, scrolled);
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
  if (e.target.tagName === 'SELECT') return;
  // The space bar leaves a gap, unless it is pressing a button other than a cube.
  if (e.key === ' ' && (e.target === document.body || e.target.closest('.cube, .gap, .paren, .editor-label'))) {
    e.preventDefault();
    insert(' ', S.match.phase === 'goal' ? draft.goal : draft[draft.active]);
    render();
    return;
  }
  const r = rulesOf(S.match);
  const writable = '()'.includes(e.key) || (e.key === '!' && r.factorial) || (e.key === '.' && r.decimalGoal && draft.active === 'goal');
  if (writable && S.match.phase === 'write') insert(e.key);
  else if (e.key === 'Backspace') erase(field);
  else if (e.key === 'ArrowLeft') field.caret = Math.max(0, field.caret - 1);
  else if (e.key === 'ArrowRight') field.caret = Math.min(field.tokens.length, field.caret + 1);
  else return;
  e.preventDefault();
  render();
});

render();
connect();
