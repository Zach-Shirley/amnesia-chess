# Amnesia Chess

Chess where you forget your opponent's last move. Every turn, each player makes a real move and a decoy. The other side sees both as ghosts and only finds out which one was real a turn later. Checks are never forgotten.

**Live:** https://amnesia-chess.vercel.app

**Status:** v1.2 (2026-12-04). Full rules, a bot that plays from the same limited memory you have, pass-and-play with a hand-over screen, phone layout, and "Call it" guessing with sound.

![A turn: real move, decoy, the bot's two ghosts, a guess and the reveal](docs/screenshots/hero.gif)

**In short:** move, then fake a move. Your opponent sees both and has to play on not knowing which one happened. Next turn the truth comes out. Checks are always shown.

![Home screen](docs/screenshots/home.webp)

![Black's last move is A or B](docs/screenshots/game.webp)

![The reveal: the real move solidifies, the decoy dissolves](docs/screenshots/reveal.webp)

## How to play

1. **Real move.** Play any legal chess move.
2. **Decoy.** Now pick a second move from the same position. It can be any legal move that is different from the real one and does not give check. The decoy never happens on the board.
3. **Distorted memory.** Your opponent sees the board as it was before your move, with both moves drawn on top as ghosts labelled **A** and **B**. The order is random, so the label says nothing about which is real. The piece that might have moved wobbles in place.
4. **One turn later.** After your opponent plays their next real move, your earlier move resolves for them: the real ghost flashes green and settles, and the decoy dissolves. So you always know everything except your opponent's newest move.
5. **Playing from memory.** You can try any move that would be legal if either ghost were real. If it is illegal in the real position, it is rejected and you try again. When the move was only possible under one ghost, the game tells you what that proves ("So A was not real").
6. **You never forget a check.** A real move that gives check or checkmate is shown at once, with no decoy. Stalemate and draws are judged on the real board. If no decoy is possible, the move is shown openly.

When the game ends, the move list reveals every real move and, in brackets, every decoy.

**Call it (optional):** before your move, tap **A** or **B** to guess which ghost is real. At the reveal you hear whether you called it, and the panel keeps your hit rate and best streak.

Modes: **Play a Bot** (Easy, Medium, Hard, Expert, as either colour) or **Pass & Play** on one device. Pass & Play covers the board between turns, so each player's real choice stays hidden.

## Rule decisions

The source video is 25 seconds long, so several details were decided here. Each one follows the spec's recommendation:

- **Timing:** one-turn delay. Your opponent's earlier pair resolves when you commit your next move, and only their newest move is ever uncertain.
- **Decoys:** must be legal in the position before the real move, must differ from it, and must not give check. They may use the same piece, a capture, castling or a different promotion piece.
- **No decoy possible:** if every other move would give check, or there is only one legal move, the move is forced and shown openly.
- **Illegal attempts:** moves are checked against the real board. An illegal one costs nothing: an amber "Rejected" alert with a knock sound says it was not legal in the real position, and what that proves. En passant is offered whenever the double step might be real, and works only if it was.
- **Draws:** stalemate, threefold repetition, the fifty-move rule and insufficient material are all judged on the real board and announced at once.
- **Undo** is off, because it would let you see a reveal and then take your move back.

## The bot

The bot never reads the real board when it doesn't own the information.

- **Both worlds.** When your newest move is uncertain, it searches both worlds and plays the move with the best weighted score. The weight leans towards the ghost that looks stronger for you once captures settle, capped at 92%. A move that would be a disaster if it guessed wrong gets marked down.
- **Decoys that fool.** Its decoy must look about as good as its real move after captures settle, within 0.6 pawns where enough candidates exist. So it never makes a decoy that obviously hangs a piece. It is equally likely to look a bit better or a bit worse, so "the stronger ghost is real" is a coin flip against it.
- **Fair coin.** The A/B label is a true random coin. An earlier version hashed the moves, and anyone reading this public source could have used that to identify the real move half the time.
- **Same rejections as you.** An illegal attempt costs nothing, so the bot only considers moves that are legal in the real position. That is the same information a human gets by trying moves.
- **Faster search.** Its search treats a decoy step as one forced step that costs no depth, because no decoy changes the board. Together with lazily computed move names, this made each searched move over 30 times cheaper to play. At equal time, the new Hard bot scored 7.5/8 against v1.0's Hard bot.
- **Deeper search (v1.2).** A transposition table, killer moves, a history score and principal variation search let it search deeper in the same time. In an 8-game match at 0.4 s a move against the v1.1 search, it won 5, was ahead when the game was cut off in 1, and 2 ended level, with no losses.

Levels: Easy searches 1 move with noise and occasional blunders, Medium 4 moves, and Hard as deep as 1.6 seconds allows.

## Move list, review and polish (v1.3)

- **Review any move.** Click a move in the list, or use the ← and → keys (each step is one move by one side), to see the board as it stood then. Escape or "Back to the game" returns to the live position. You can't move while looking back.
- **Undo stays off** in Amnesia (see Rule decisions). Reviewing past moves is safe, because it only shows what you saw at the time.
- **Rules overlay.** The rules open by themselves on your first visit. After that, press ? or tap Rules.
- **Captured pieces.** Each player bar shows the pieces captured so far.
- **Sound and motion.** There are soft clicks for picking up a piece and for undo, and the newest move and freshly captured pieces animate in. All motion respects reduced-motion settings.
- **Final play-test (v1.3, 2026-12-04):** a Claude Haiku tester played the GitHub Pages build. It confirmed the first-game rules overlay and that undo stays off. It did not reach moves, review or Pass & Play. The "?" key now also works when it arrives as Shift+/.

## Hints and Expert (v1.4)

- **Hint** (button or H) asks the Hard bot for a move and marks it with a teal ring on the piece and a pulsing target. The status line names the move, and the button counts how many hints you've used. It works from what you remember, not the true board. During the decoy step it suggests a convincing decoy instead. Like a free rejected attempt, it never suggests a move the real board would refuse.
- **Expert** is a fourth bot level. It thinks about three seconds a move and searches deeper than Hard. The difficulty picker is now a 2×2 grid.
- **Live play-test (v1.4, 2026-12-04):** a Claude Haiku tester played eight turns against Expert on the live site. Move hints, decoy hints, the H key and move review worked, with no console errors. It saw the same decoy suggested on consecutive turns.

## v1.6

- On phones, a long row of captured pieces no longer stretches the page past the screen (it pushed the result buttons out of reach).
- Long games keep saving: the saved game is several times smaller, so it no longer outgrows the browser's storage.
- The result counts turns, not decoys, as moves.

## Quality pass (v1.5)

- **After the game:** the result shows moves played, hints used and pieces lost, and **Review game** steps through it from the start. The review controls have ‹ › buttons for phones and no longer cover the board.
- **Phones held sideways:** the board fits the screen with the panel beside it, and the rules and result scroll with **Got it** always in reach. Before this, the first-game rules ran off a sideways phone and could not be closed by tapping.
- **Saves:** the browser's Back and Forward return to your game, and the hint count survives a reload.
- **Fixes:** opening the rules after a game no longer brings the result back, and a bot worker that fails to load no longer hangs the game.

## Run it locally

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # engine, perft, bot and Amnesia rule tests
npm run build      # type-check and build to dist/ (with the offline service worker)
```

Build for a sub-path (what the Foundry Arcade does): `npx vite build --base=/play/amnesia-chess/`.

## How it works

The game was copied from the Foundry [chess starter](https://github.com/Zach-Shirley/chess-starter) and is one variant file on top of it: [`src/variant/amnesia.ts`](src/variant/amnesia.ts).

- The engine keeps **one true board**. A decoy is a second step of the same player's turn that never touches the board.
- `view(state, viewer)` builds what each player may see: the board before the opponent's newest move, two ghosts, a masked move list, and the moves that would be legal in either world.
- `botState` gives the bot a guessed world, never the true one. `botChoice` picks a plausible decoy.
- Ghost styling (memory blur, reveal animations, stacked ghosts on one square) is in [`src/theme/variant.css`](src/theme/variant.css).

## Verification

- **Automated (`npm test`, 124 tests):** the starter's perft, rules and bot suites, plus 20 Amnesia tests:
  - Decoy legality: decoys come from the position before the real move. The real move and checking moves are excluded. Same piece, captures, castling and other promotion pieces are allowed. A decoy never changes the board. A forced move is shown openly.
  - Resolution timing: the opponent sees the pre-move board plus two ghosts and a masked log. The older pair resolves exactly when the opponent commits. A reveal belongs to the player who learned it and clears afterwards. The A/B order varies.
  - Checks: a checking move skips the decoy and is shown with the check highlight. Mate ends the game and reveals every decoy.
  - Playing from memory: moves legal in either world are offered, and the engine rejects the ones illegal in the true position, en passant included. A move legal in only one world carries the deduction its rejection proves.
  - A/B labels are a fair random coin, varying even for the same pair of moves.
  - Bot: its belief and world weights are the same whichever ghost is actually real. Its search collapses the decoy step to one move. Its decoys stay within 0.6 pawns of its real move after captures. Bot-vs-bot games stay legal and plain JSON.
- **Browser:** the starter's `npm run e2e` played a full UI game (random clicks against the Hard bot, 140 plies) with no console errors. A Claude Sonnet browser tester played the live site and beat the Easy bot by checkmate in 25 turns.
  - Every turn went real move then decoy. The bot's A/B ghosts, the reveals and the masked "A or B" log entry all worked.
  - It tried five risky moves that were legal only under one ghost: rejections and acceptances both behaved correctly.
  - Ten checks were shown openly with no decoy, and the "no possible decoy" case and promotion both worked.
  - Pass & Play showed the hand-over cover each turn, the flipped board with only ghosts, and disabled undo.
  - There were no console errors. The deduction hint above came from its feedback.
- **Phone width:** `node scripts/mobile-check.mjs <url> <outDir>` taps through turns at 375×812 with touch emulation, using "Call it" each turn. It had no console errors, and the screenshots were checked by eye.
- **Second play-test (v1.2, 2026-12-04):** a Claude Haiku tester played the live site against Hard and Medium, at desktop and phone width. Its findings:
  - It reported moves under an opponent's ghost being "silently dropped". In a local build, both the engine and real mouse clicks accepted and rejected those moves correctly. Another tester's clicks were landing in its tab at the time. The real problem was that a rejection was easy to miss: a line of small grey text, unchanged when a second move was rejected. A rejection now shows an amber alert that shakes and knocks every time.
  - The "Call it" tally reset on reload. It is now saved with the game.
  - On a phone, a dialog taller than the screen now scrolls inside the screen.
  - The "+N" material badge now says what it measures.
- **Not tested:** real phones and tablets, installing the app on iOS.

## Known limitations

- No online play yet. The engine is ready for it: `view(state, seat)` is exactly what a server would send each player.
- No clocks and no "strict mode" penalty for illegal attempts (the spec lists one as optional).
- No PGN export. The full real-and-decoy record is shown in the move list at game end.
- The bot's decoys look plausible but are not chosen to set traps: it does not model which reply your belief would lead you to.

## Story

Zach is building a family of chess variants for the Foundry Arcade, one repo per variant, all copied from a shared starter. Amnesia Chess comes from a short video by Philip Heney, and it was the variant the starter's hidden-information layer was designed for. It was built in one session on 2026-12-03.

## AI assistance and Zach's role

Built by Claude (Anthropic) coding agents working in Zach's Foundry workflow. Zach chose the variant, set the requirements (bot as the main mode with fair limited knowledge, hand-over screen, clear and fun ghost display, tests for timing and decoy legality) and the publication standard. The agent resolved the open rules from the spec's recommendations, then wrote the code, tests and docs. An AI browser tester played the live build.

## Attribution

- **Amnesia Chess:** the idea is from a video by Philip Heney ([Instagram reel](https://www.instagram.com/reel/DgShtidtunI/)), where it is credited to @XypherRoblox. This app is an independent implementation.
- Chess engine, bot, UI and art come from the Foundry chess starter (original three.js renders; bot evaluation tables from Tomasz Michniewski's "Simplified Evaluation Function", Chess Programming Wiki).
- Fonts: Inter and Unbounded (SIL Open Font License), bundled via Fontsource.
- Icons: Lucide (ISC License).

## License

None. All rights reserved; source is public to read.
