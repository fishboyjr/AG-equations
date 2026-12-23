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
