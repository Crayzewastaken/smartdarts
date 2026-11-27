# SmartDarts (offline Android app) — shared contract

The app is a single-page offline web app in `/home/claude/app/www/`, shipped inside an Android
WebView APK. NO network, NO CDNs, NO frameworks, NO build step: plain ES2020 JS files loaded with
`<script>` tags, all in the global namespace `window.SD`. Must work from `file:///android_asset/www/index.html`
(so no ES modules, no fetch of local files). Phone-first (360–430px wide portrait), dark theme
(background #0B0D14, cards #151925, accent #22c55e green, secondary #ef4444 red, text #e5e7eb).
Big touch targets (≥44px). Respect `env(safe-area-inset-*)`.

## Files and owners
| File | Owner |
|---|---|
| `www/index.html`, `www/css/app.css` | Agent A (core). Agent B adds its CSS to `www/css/features.css` (index.html must link it). |
| `www/js/store.js`, `www/js/board.js`, `www/js/ui.js`, `www/js/x01.js`, `www/js/atw.js`, `www/js/players.js`, `www/js/app.js` | Agent A |
| `www/js/stats.js`, `www/js/leaderboard.js`, `www/js/tournament.js`, `www/js/tips.js` | Agent B |

`index.html` loads, in order: store, board, ui, x01, atw, players, stats, leaderboard, tournament, tips, app.
`app.js` runs last and calls `SD.ui.start()`. Each file must tolerate other files being absent (guard with `if (SD.x)`).

## Board geometry (board.js) — coordinates in millimetres
Origin = bull centre, x to the right, y DOWN (SVG convention). Standard radii (mm):
inner bull 6.35, outer bull 15.9, triple ring 99–107, double ring 162–170, board edge (miss area) drawn to ~225.
Segment order clockwise from top: 20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5. Each segment 18°, 20 centred at top.

- `SD.board.scoreAt(x, y)` → `{seg, mult, points}`; seg 1–20, 25 for bull (outer bull mult 1 = 25, inner mult 2 = 50); miss → `{seg:0, mult:0, points:0}`.
- `SD.board.targetPoint(seg, mult)` → `{x, y}` centre of that bed (single = mid of the big single area between triple and double; for seg 25 → 0,0).
- `SD.board.render(container, opts)` → returns controller `{setTarget(seg,mult|null), clearMarks(), addMark(x,y), destroy()}`.
  opts: `{onDart(dart), target:{seg,mult}|null, showMarks:true}`. Renders an SVG dartboard filling the container width; tapping
  converts the tap to mm and calls `onDart({x, y, seg, mult, points})`. Includes a small magnifier/loupe or precise tap so users
  can mark where the dart actually landed. Also renders quick buttons below/beside it via the game screens (not board.js): "Miss", "Undo".
- `SD.board.heatmap(container, darts, opts)` → static SVG board with dots at each dart's x,y (used by tips/stats). opts `{target:{seg,mult}}` draws a crosshair at the target and the mean impact point.
- `SD.board.checkout(remaining, dartsLeft=3, doubleOut=true)` → array of dart labels like `["T20","T19","D12"]` or `null` if no finish.
- `SD.board.label(seg, mult)` → `"T20"`, `"D16"`, `"S5"`, `"BULL"`, `"25"`, `"MISS"`.

## Data model (store.js) — persisted in localStorage key `smartdarts.v1`
```js
Player     { id, name, color, createdAt, isBot?:false }
Dart       { x, y, seg, mult, points, target:{seg, mult}|null }   // x,y mm; target = what the player was aiming at
Turn       { playerId, leg, set:1, darts:[Dart], score, bust:false, remainingBefore, checkout:false }
Game       { id, type:'x01'|'atw', startedAt, finishedAt|null, playerIds:[id], winnerId|null,
             settings:{...}, turns:[Turn], legWinners:[playerId per finished leg],
             tournamentId?:id, matchId?:id }
  x01 settings: { startScore:501|301|701, doubleOut:true, doubleIn:false, legs:1|3|5 (first to ceil(n/2)) }
  atw settings: { mode:'any'|'doubles'|'trebles', includeBull:true }   // ATW: hit 1..20 (then bull) in order
  atw extra per game: game.atw = { [playerId]: { finishedAtDart|null, progress:int } }
Tournament { id, name, format:'knockout'|'roundrobin'|'groups_ko', playerIds, settings:{x01 settings}, createdAt,
             status:'active'|'complete', rounds/matches (owned by tournament.js), winnerId|null }
Match (inside tournament) { id, round, p1, p2, gameId|null, winnerId|null }
```
API:
- `SD.store.players()`, `SD.store.player(id)`, `SD.store.savePlayer(p)` (assigns id if missing), `SD.store.deletePlayer(id)`
- `SD.store.games(filter?)` (newest first; filter fn), `SD.store.game(id)`, `SD.store.saveGame(g)`, `SD.store.deleteGame(id)`
- `SD.store.tournaments()`, `SD.store.tournament(id)`, `SD.store.saveTournament(t)`, `SD.store.deleteTournament(id)`
- `SD.store.settings()`, `SD.store.saveSettings(s)`
- `SD.store.exportJSON()` → string, `SD.store.importJSON(str)`
- `SD.store.uid()` → random id
- `SD.store.on('change', fn)` simple event emitter.
Always save the in-progress game after every turn (so closing the app mid-game is safe; home screen offers "Resume").

## UI shell (ui.js)
- Bottom tab bar: **Play**, **Stats**, **Ranks** (leaderboard), **Cups** (tournaments), **Players**.
- `SD.ui.register(name, {title, tab?, render(el, params)})` — `tab` is one of `'play'|'stats'|'ranks'|'cups'|'players'`.
- `SD.ui.go(name, params)` / `SD.ui.back()` (Android back button calls `window.SD_onBack()` which must return true if handled).
- `SD.ui.toast(msg)`, `SD.ui.modal({title, body(html or element), actions:[{label, primary?, onClick}]})`, `SD.ui.confirm(msg) → Promise<bool>`,
  `SD.ui.pickPlayers({min, max}) → Promise<[ids]>`, `SD.ui.h(tag, attrs, ...children)` tiny DOM helper, `SD.ui.esc(str)`.
- Route names: Agent A owns `home`, `x01-setup`, `x01`, `atw-setup`, `atw`, `players`, `player`, `history`, `game-detail`, `settings`.
  Agent B owns `stats`, `leaderboard`, `tournaments`, `tournament`, `tips`.
- Tab → default route: play→home, stats→stats, ranks→leaderboard, cups→tournaments, players→players.

## Games (Agent A)
- `SD.games.startX01({playerIds, settings, tournamentId?, matchId?, onFinish?(game)})` — navigates to the x01 screen.
  When the game finishes it saves, shows a summary, then calls `onFinish(game)` (tournament uses this to record the winner) and
  `SD.ui.go('tournament', {id})` if tournamentId else `game-detail`.
- `SD.games.startATW({playerIds, settings})`.
- Input on game screens: the tappable board (records real x,y) PLUS a fallback fast keypad mode (S/D/T + number buttons; such
  darts get x,y = targetPoint of what was entered, flagged `estimated:true`). Undo last dart. Shows remaining, 3-dart average,
  darts thrown, checkout suggestion, current target ("Aiming: T20" — user can tap a chip to change aim; default T20 above 170,
  otherwise the first dart of the suggested checkout). ATW target = current number for that player.
- Bust rules, double-out, legs. Announce 180s / ton-plus with a big overlay.

## Stats (Agent B)
`SD.stats.forPlayer(playerId, {type?, since?})` → `{ games, wins, winPct, legsWon, avg3, first9, checkoutPct, checkoutAttempts,
checkoutHits, highestFinish, highestScore, count180, count140, count100, bestLegDarts, atwBestDarts, atwGames, doublesPct,
trebleRate, darts:[Dart] }`. Checkout attempt = a dart thrown while remaining ≤ 50 and even-or-bull reachable (a dart at a double/bull when a one-dart finish was on).
Pages: per-player stats with trend chart (inline SVG, avg per game over time), heatmap of dart positions, records.
Leaderboard: sortable by avg3, first9, checkout%, 180s, wins, win%, highest finish, ATW best, tournament titles; min games filter.
Tournaments: create (name, players 3–32, format, x01 settings), bracket/table view, play next match → `SD.games.startX01({..., tournamentId, matchId, onFinish})`, auto-advance, champion screen, history.
Tips: analyse a player's darts with a target: mean offset from target (mm, direction: "low-left"), spread (σ and radius containing 50%), per-target breakdown (T20, T19, doubles), vertical vs horizontal miss ratio, which neighbours they hit (5/1 around 20), double success by board area, first-9 vs later-dart drop (fatigue), bust frequency, and concrete actionable coaching tips with priority; recommends aiming spot (e.g. T19 instead of T20 when horizontal spread is wide); heatmap with mean point and target. Needs ≥ 30 darts with target for the full analysis; show what's needed otherwise.
