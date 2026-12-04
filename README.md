# Amnesia Chess

Chess where you forget your opponent's last move. Every turn, each player makes a real move and a decoy. The other side sees both as ghosts and only finds out which one was real a turn later. Checks are never forgotten.

**Live:** https://amnesia-chess.vercel.app

**Status:** Playable v1.0 (2026-12-03). Full rules, a bot that plays from the same limited memory you have, and pass-and-play with a hand-over screen.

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

Modes: **Play a Bot** (Easy, Medium, Hard, as either colour) or **Pass & Play** on one device. Pass & Play covers the board between turns, so each player's real choice stays hidden.

## Rule decisions

The source video is 25 seconds long, so several details were decided here. Each one follows the spec's recommendation:

- **Timing:** one-turn delay. Your opponent's earlier pair resolves when you commit your next move, and only their newest move is ever uncertain.
- **Decoys:** must be legal in the position before the real move, must differ from it, and must not give check. They may use the same piece, a capture, castling or a different promotion piece.
- **No decoy possible:** if every other move would give check, or there is only one legal move, the move is forced and shown openly.
- **Illegal attempts:** moves are checked against the real board. An illegal one gets a generic "not legal in the real position" and costs nothing. En passant is offered whenever the double step might be real, and works only if it was.
- **Draws:** stalemate, threefold repetition, the fifty-move rule and insufficient material are all judged on the real board and announced at once.
- **Undo** is off, because it would let you see a reveal and then take your move back.

## The bot

The bot never reads the real board when it doesn't own the information. When your newest move is uncertain, it guesses which ghost is real, leaning towards the move that looks stronger for you, and then searches that world. Its decoys are plausible ones, close in evaluation to its real move, so they are not obviously fake. Because an illegal attempt costs nothing under these rules, the bot only considers moves that are legal in the real position. That is the same information a human gets by trying moves.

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

- **Automated (`npm test`, 121 tests):** the starter's perft, rules and bot suites, plus 17 Amnesia tests:
  - Decoy legality: decoys come from the position before the real move. The real move and checking moves are excluded. Same piece, captures, castling and other promotion pieces are allowed. A decoy never changes the board. A forced move is shown openly.
  - Resolution timing: the opponent sees the pre-move board plus two ghosts and a masked log. The older pair resolves exactly when the opponent commits. A reveal belongs to the player who learned it and clears afterwards. The A/B order varies.
  - Checks: a checking move skips the decoy and is shown with the check highlight. Mate ends the game and reveals every decoy.
  - Playing from memory: moves legal in either world are offered, and the engine rejects the ones illegal in the true position, en passant included. A move legal in only one world carries the deduction its rejection proves.
  - Bot: its belief is the same whichever ghost is actually real. Bot-vs-bot games stay legal and plain JSON. It picks a decoy in the decoy step.
- **Browser:** the starter's `npm run e2e` played a full UI game (random clicks against the Hard bot, 140 plies) with no console errors. A Claude Sonnet browser tester played the live site and beat the Easy bot by checkmate in 25 turns.
  - Every turn went real move then decoy. The bot's A/B ghosts, the reveals and the masked "A or B" log entry all worked.
  - It tried five risky moves that were legal only under one ghost: rejections and acceptances both behaved correctly.
  - Ten checks were shown openly with no decoy, and the "no possible decoy" case and promotion both worked.
  - Pass & Play showed the hand-over cover each turn, the flipped board with only ghosts, and disabled undo.
  - There were no console errors. The deduction hint above came from its feedback.
- **Not tested:** real phones and tablets, installing the app on iOS.

## Known limitations

- No online play yet. The engine is ready for it: `view(state, seat)` is exactly what a server would send each player.
- No clocks and no "strict mode" penalty for illegal attempts (the spec lists one as optional).
- No PGN export. The full real-and-decoy record is shown in the move list at game end.
- The bot's decoys are chosen by static evaluation, not by modelling what you will believe.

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
