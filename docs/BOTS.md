# Bots, Bob's 27 and Career — shared contract

Read docs/ARCHITECTURE.md first (board coordinates in mm, y down, data model, SD.ui/SD.store/SD.board APIs).

## Ownership
| Area | Owner |
|---|---|
| `www/js/bots.js` (new), bot integration in `x01.js` + `atw.js`, bot creation/picking in `players.js`/`ui.js`, Bot Ladder route `bots`, the `legsControl` "First to" truncation fix (x01.js) | Agent A |
| `www/js/bobs27.js` (new), Career mode + bots in `tournament.js`, bot handling in `stats.js`/`leaderboard.js`/`tips.js`, home tile wiring for Bob's 27 + Career in `app.js` | Agent B |
| `index.html` | Owned by the lead (being rewritten into an over-the-air update loader). DO NOT EDIT. `js/bots.js` (after ui.js) and `js/bobs27.js` (after atw.js) are already registered in its load list; if you need any other new file loaded, say so in your report. |

## Bot players
A bot is a normal `Player` record with `isBot: true, botLevel: 1..20`. `SD.bots.player(level)` returns (creating once, then reusing) the bot for that level,
named from `SD.bots.LEVELS[level].name` (e.g. "Rookie Rob (L1)"). Bots are hidden from the normal Players list (shown in their own section) and never
count as "the user" for unlocks.

## SD.bots API (Agent A, bots.js)
- `SD.bots.LEVELS[1..20]` → `{ level, name, avg3, sigma }`. Target 3-dart averages in 501 (double out), calibrated by Monte Carlo so the simulated
  average is within ±2 of target: L1 15, L2 20, L3 25, L4 30, L5 35, L6 40, L7 45, L8 50, L9 55, L10 60, L11 64, L12 68, L13 72, L14 76, L15 80,
  L16 84, L17 88, L18 92, L19 97, L20 102. `sigma` = std-dev (mm) of a circular Gaussian around the aim point; store the calibrated table as constants
  (also keep the calibration script in tests/).
- `SD.bots.throwAt(level, aim)` → `{x, y, seg, mult, points, target:{seg,mult}, bot:true}`; `aim` = `{seg, mult}` (aims at `SD.board.targetPoint`,
  bull centre for 25) — seeded-random friendly: `SD.bots.rng` defaults to Math.random but can be replaced.
- `SD.bots.x01Aim(remaining, dartsLeft, settings, isIn)` → `{seg, mult}` (T20 scoring, sensible set-up shots, checkout table, double-in).
- `SD.bots.atwAim(settings, stage)` → `{seg, mult}` (house/any: aims treble of the number for lower levels? no — aim big single for L1–10, treble for L11+; green/bull centre).
- `SD.bots.bobsAim(stage)` → `{seg: n, mult: 2}` or bull `{seg:25, mult:2}`.
- `SD.bots.simulateX01({playerIds, settings, tournamentId?, matchId?})` → finished Game object built with real turns/darts (no UI, not saved). Used for
  bot-vs-bot tournament matches. Same data shape as a played game, plus `simulated: true`.
- `SD.bots.speed()` → ms between bot darts from settings (`botSpeed`: 'slow' 900, 'normal' 550, 'fast' 200, 'instant' 0).
- Ladder: `SD.bots.ladder(mode)` → `{ unlocked: highest level the user may pick, beaten: [levels beaten] }` for mode `'x01'|'atw'|'bobs27'`;
  `SD.bots.recordResult(mode, level, userWon)` — called by game screens when a human beats a bot (unlocks level+1). Stored in settings `botLadder`.

## Game screens
In X01, ATW and Bob's 27: when the current player `isBot`, input is disabled and the bot throws its darts one at a time with `SD.bots.speed()` delay,
marks shown on the board (and the board zoom/target follow the bot). Undo during a bot turn is disabled; Undo after a bot turn undoes back to the last
human dart. Bot-vs-bot games run unattended with a "Skip to end" button that finishes instantly. Setup screens: "Add bot" opens a level picker
(levels above the ladder unlock are locked with a padlock, except in a free "Practice" toggle that allows any level).

## Bob's 27 (Agent B, bobs27.js) — `type: 'bobs27'`
Start on 27. Rounds D1..D20 then Bull (setting `includeBull`, default on). Each round 3 darts at that double; each hit adds the double's value
(D5 hit = +10, bull = +50). Zero hits in a round subtracts the double's value. If score drops to 0 or below the player is out (setting
`allowNegative: false` default; option to keep playing). Game: 1–4 players incl. bots, turns rotate per round. Turn: `{playerId, round, darts, score (delta), remainingBefore (score before)}`, darts carry `target:{seg:n,mult:2}`. Highest final score wins (or last surviving). `SD.games.startBobs27({playerIds, settings, onFinish})`.
Stats: best score, average score, doubles hit % per double (feeds tips doubles analysis). Bot ladder mode `'bobs27'`.

## Career (Agent B, tournament.js)
A "Career" section on the Cups tab: 6 tiers, each an X01 knockout vs bots, unlocked in order by winning the previous:
1 Pub Night (8 players, 301 Bo3→F Bo5, bots L2–L6), 2 Club Championship (8, 501, L5–L9), 3 County Open (16, L8–L12), 4 National Open (16, L11–L15),
5 Pro Tour Event (32, L14–L18), 6 World Championship (32, L16–L20, sets-length rounds Bo7→F Bo11).
Bots' levels rise by round (realistic, not brutal: early rounds near the bottom of the tier range, final near the top). Bot-vs-bot matches are
simulated with `SD.bots.simulateX01` when the user taps "Play round" (or automatically). The user plays their own match normally. Career progress
stored in settings `career`. Also: any normal tournament can include bots (player picker shows bots) and bot-vs-bot matches get a "Simulate" button.
