# AG Equations

Play the Academic Games game of [Equations](https://agloa.org/equations/) online against one or two other people.

## Run it

```
npm install
npm start        # http://localhost:3000, or set PORT
npm test
```

Start a table, then send the link to the other players. Tables marked "Let anyone online join" are listed on the home page.

To put it online, run the included `Dockerfile` on any host that supports WebSockets. Run a single instance: games are held in memory, so a restart ends any game in progress.

## How it is put together

| Path | What it does |
| --- | --- |
| `shared/config.js` | Cube faces, time limits and points. Rule revisions start here. |
| `shared/expr.js` | Evaluates expressions exactly, under every possible grouping |
| `shared/equation.js` | Checks a written Equation against the mat |
| `shared/game.js` | The match as a state machine, with no I/O |
| `server/` | Tables, seats, reconnecting and the WebSocket server, which decides every move |
| `public/` | The browser client, with no build step |

A computer opponent can be added as another seat: read `view(match, id)`, then call `act(match, id, action)`.

## Rules

Follows the [AGLOA Tournament Rules 2026-27](https://agloa.org/wp-content/uploads/EquationsRules2627.pdf) for the game without variations. The server judges Equations, so there is no checking phase between players.

Differences from tournament play:

- A match is a set number of Goals per player, not a 30-minute round.
- Illegal moves, Goals and challenges are refused instead of penalized.
- The Goal-setter cannot group cubes with spaces, so any grouping of a Goal is allowed.
- Fractions, negative numbers and irrational roots are allowed, as in the older divisions. The Elementary whole-number rule for powers and roots is not applied.

Not built yet: Adventurous variations (section XIII) and computer opponents.
