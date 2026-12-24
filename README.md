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
| `shared/variations.js` | Divisions and their Adventurous variations. The yearly odd/even lists change here. |
| `shared/expr.js` | Evaluates expressions exactly: PEMDAS for Solutions, every possible grouping for Goals |
| `shared/equation.js` | Checks a written Equation against the mat |
| `shared/game.js` | The match as a state machine, with no I/O |
| `server/ai.js`, `server/solver.js` | The AI players: what they decide, and how they find Solutions |
| `server/` | Tables, seats, reconnecting and the WebSocket server, which decides every move |
| `public/` | The browser client, with no build step |

AI players sit in ordinary seats. They read `view(match, id)` and call `act(match, id, action)`, like a person's browser does. `SKILLS` in `server/ai.js` sets how well they play in each division. A game has two people, or three players of whom one or two may be AI.

## Rules

Follows the [AGLOA Tournament Rules 2026-27](https://agloa.org/wp-content/uploads/EquationsRules2627.pdf). Whoever starts a table picks the division: Basic (no variations), Elementary, Middle, Junior or Senior. The server judges Equations, so there is no checking phase between players.

Differences from tournament play:

- A match is a set number of Goals per player, not a 30-minute round.
- Illegal moves, variations and challenges are refused instead of penalized. So are Goals that no variation in play could make legal.
- Tables pick one variation per player by default. They can also turn picking off or use the tournament rule, where the second of two players picks two.
- A Solution written without parentheses is worked out in the usual order of operations (PEMDAS). In tournaments an ambiguous Solution is wrong.
- A Goal must equal a whole number (0, 1, 2, 3, …), and only its whole-number readings count. Tournaments also allow fractions, negative numbers and irrational roots. A Goal written with a decimal point under Decimal in Goal is exempt.
- An Equation-writer does not have to say how an ungrouped Goal is read. Any reading that equals the Solution counts.
- Basic allows fractions, negative numbers and irrational roots. Elementary applies its whole-number rule for powers and roots.
- The Junior and Senior ban on some number-of-factors Goals is not enforced.

Not built yet: the Senior Imaginary variation, the even-year variations (Average, Smallest Prime, Percent, Decimal Point).
