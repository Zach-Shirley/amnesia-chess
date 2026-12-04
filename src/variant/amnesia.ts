// AMNESIA CHESS. Each turn you play a real move and then a decoy. Your opponent sees both as
// ghosts, labelled A and B in random order, and only learns which was real one turn later.
// Checks are never forgotten: a real move that gives check (or mates) is shown at once, with no
// decoy. The engine keeps one true board; everything a player sees comes from `view`.
//
// Rules as resolved from the spec (02 Projects/Variant Ideas/Amnesia Chess spec.md):
// - One-turn delay: when a player commits a turn, the opponent's previous pair resolves for them.
// - A decoy is any legal move from the position before the real move, different from it, that
//   does not give check. It never touches the board. Same piece, captures, castling and a
//   different promotion piece are all allowed.
// - No decoy possible (only one legal move, or every other move checks): the move is revealed.
// - You pick moves from what you remember (either ghost may be real). A move that is illegal in
//   the true position is rejected with a generic message and costs nothing.
// - Mate, stalemate and every other draw are judged on the true board and end the game; the
//   full log of real and decoy moves is revealed at game end.
import {
  defineVariant,
  opponentOf,
  playerName,
  type Board,
  type CastlingRights,
  type GameState,
  type Ghost,
  type Move,
  type MoveLogEntry,
  type PieceKind,
  type Player,
  type PlayerView,
  type Square,
  type StdRules
} from "../engine";

export type MoveSketch = {
  from: Square;
  to: Square;
  pieceKind: PieceKind;
  player: Player;
  promotion?: PieceKind;
  rook?: { from: Square; to: Square };
  // Standard notation as seen from the position before the move ("Nf3", "O-O"). Filled in
  // lazily by `named` (computing it on every move would slow the bot's search).
  san: string;
};
// The position before the real move: enough to offer decoys and to rebuild what the opponent saw.
export type Before = { board: Board; castling: CastlingRights; enPassant: Square | null };

// One hidden turn: the real move, the decoy, the position they were both played from, and which
// of them is shown as "A" (random per turn, so the label says nothing).
export type HiddenPair = { by: Player; real: MoveSketch; decoy: MoveSketch; before: Before; realLabel: "A" | "B" };

export type AmnesiaExtra = {
  phase: "move" | "decoy";
  // During the decoy step: the real move just played and the position before it.
  pending: { real: MoveSketch; before: Before } | null;
  // The most recent hidden pair, still unknown to the other player.
  hidden: HiddenPair | null;
  // Per player: the opponent pair that most recently resolved for them (shown as a reveal
  // until that player starts their next turn).
  reveal: Record<Player, HiddenPair | null>;
  // Why the opponent's latest move is shown openly ("check", "forced"), per viewer.
  openReason: Record<Player, "check" | "forced" | null>;
};

export const DECOY = "decoy:";
// Move.tag prefix on offered moves: the text after it is what a rejection of that move proves.
export const REJECT_HINT = "reject-hint:";

const moveKey = (m: { from: Square; to: Square; promotion?: PieceKind }) =>
  `${m.from.row}${m.from.col}${m.to.row}${m.to.col}${m.promotion ?? ""}`;

function sketch(move: Move, san: string): MoveSketch {
  const s: MoveSketch = { from: move.from, to: move.to, pieceKind: move.pieceKind, player: move.player, san };
  if (move.promotion) s.promotion = move.promotion;
  if (move.rook) s.rook = { from: move.rook.from, to: move.rook.to };
  return s;
}

function beforeState(state: GameState<AmnesiaExtra>, before: Before, player: Player): GameState<AmnesiaExtra> {
  return { ...state, board: before.board, castling: before.castling, enPassant: before.enPassant, currentPlayer: player };
}

// A fair coin for the A/B order. It must be truly random: a hash of the moves would let anyone
// who reads this (public) source test both "which is real" hypotheses against the labels shown.
function coin(): boolean {
  const c = globalThis.crypto;
  if (c?.getRandomValues) return (c.getRandomValues(new Uint8Array(1))[0] & 1) === 1;
  return Math.random() < 0.5;
}

export function decoyOptions(state: GameState<AmnesiaExtra>, std: StdRules): Move[] {
  const pending = state.extra.pending;
  if (!pending) return [];
  const realKey = moveKey(pending.real);
  const start = beforeState(state, pending.before, state.currentPlayer);
  return std
    .legalMoves(start)
    .filter((move) => moveKey(move) !== realKey)
    // A decoy may not give check: checks are always announced, so a checking decoy would be a lie.
    .filter((move) => !std.isInCheck(std.applyBoardMove(start, move), opponentOf(move.player)))
    .map((move) => ({ ...move, id: DECOY + move.id, tag: "decoy" }));
}

// Is any decoy possible? Like decoyOptions(...).length > 0, but stops at the first one.
function hasDecoy(state: GameState<AmnesiaExtra>, std: StdRules): boolean {
  const pending = state.extra.pending!;
  const realKey = moveKey(pending.real);
  const start = beforeState(state, pending.before, state.currentPlayer);
  return std
    .pseudoLegalMoves(start, start.currentPlayer)
    .some((move) => moveKey(move) !== realKey && std.isLegal(start, move) && !std.isInCheck(std.applyBoardMove(start, move), opponentOf(move.player)));
}

// The bot's search only needs to know that a decoy step happens, not which decoy: every decoy
// leaves the board the same. One stand-in move keeps the search from branching on them.
function searchDecoy(state: GameState<AmnesiaExtra>): Move[] {
  const real = state.extra.pending!.real;
  return [{ id: `${DECOY}search`, pieceId: "", pieceKind: real.pieceKind, player: real.player, from: real.from, to: real.to, captures: [], tag: "decoy" }];
}

// A quick tactical score for `me`: the static evaluation after the side to move has resolved
// any captures that win material. Catches hanging pieces that a plain static score misses.
export function tacticalEval(state: GameState, me: Player, std: StdRules, depth = 4): number {
  const side = state.currentPlayer;
  const quiesce = (s: GameState, alpha: number, beta: number, left: number): number => {
    const standPat = std.evaluate(s, s.currentPlayer);
    if (standPat >= beta || left === 0) return standPat;
    let best = Math.max(alpha, standPat);
    for (const move of std.legalMoves(s, s.currentPlayer, { tacticalOnly: true })) {
      if (!move.captures.length && !move.promotion) continue;
      const score = -quiesce(std.applyBoardMove(s, move), -beta, -best, left - 1);
      if (score > best) best = score;
      if (best >= beta) break;
    }
    return best;
  };
  const forSide = quiesce(state, -Infinity, Infinity, depth);
  return side === me ? forSide : -forSide;
}

// The two worlds the opponent of `pair.by` believes in: the real move played, or the decoy.
export function worlds(state: GameState<AmnesiaExtra>, pair: HiddenPair, std: StdRules): GameState<AmnesiaExtra>[] {
  const start = beforeState(state, pair.before, pair.by);
  const legal = std.legalMoves(start);
  return [pair.real, pair.decoy].map((m) => {
    const move = legal.find((candidate) => moveKey(candidate) === moveKey(m));
    return move ? { ...std.applyBoardMove(start, move), extra: state.extra } : { ...state };
  });
}

// `m` with its notation, worked out from the position it was played from.
export function named(std: StdRules, before: Before, m: MoveSketch): MoveSketch {
  if (m.san) return m;
  const start = { board: before.board, castling: before.castling, enPassant: before.enPassant, currentPlayer: m.player } as GameState;
  const legal = std.legalMoves(start);
  const move = legal.find((candidate) => moveKey(candidate) === moveKey(m));
  return { ...m, san: move ? std.san(move, legal) : "?" };
}

// A pair with both moves named.
function namedPair(std: StdRules, pair: HiddenPair): HiddenPair {
  return { ...pair, real: named(std, pair.before, pair.real), decoy: named(std, pair.before, pair.decoy) };
}

function asGhosts(m: MoveSketch, label: string, style?: string): Ghost[] {
  const ghosts: Ghost[] = [{ piece: { player: m.player, kind: m.promotion ?? m.pieceKind }, from: m.from, to: m.to, label }];
  if (m.rook) ghosts.push({ piece: { player: m.player, kind: "rook" }, from: m.rook.from, to: m.rook.to, label });
  return style ? ghosts.map((g) => ({ ...g, style })) : ghosts;
}

// How likely ghost A is real, from `me`'s side: the move that leaves `by` better off after
// captures settle is the likelier one, but never certain.
function believeA(worldA: GameState, worldB: GameState, me: Player, by: Player, std: StdRules): number {
  const scoreA = tacticalEval({ ...worldA, currentPlayer: me }, by, std);
  const scoreB = tacticalEval({ ...worldB, currentPlayer: me }, by, std);
  const p = 1 / (1 + Math.exp(-(scoreA - scoreB) / 120));
  return Math.min(0.92, Math.max(0.08, p));
}

const decoyLabel = (pair: HiddenPair) => (pair.realLabel === "A" ? "B" : "A");

// Reveal ghosts: the real move glows and settles, the decoy dissolves.
function revealGhosts(pair: HiddenPair): Ghost[] {
  const real = asGhosts(pair.real, `${pair.realLabel} ✓`, "reveal-real");
  const fake = asGhosts(pair.decoy, decoyLabel(pair), "reveal-fake");
  return pair.realLabel === "A" ? [...real, ...fake] : [...fake, ...real];
}

// Expects a named pair (see namedPair).
export function revealText(pair: HiddenPair) {
  return `${playerName(pair.by)}'s earlier move was ${pair.realLabel}: ${pair.real.san}. ${decoyLabel(pair)} (${pair.decoy.san}) was the decoy.`;
}

// Log entries as `viewer` may see them: decoys never move material; the opponent's decoys are
// hidden while the game is on, and shown in brackets afterwards.
function logFor(log: MoveLogEntry[], viewer: Player | null): MoveLogEntry[] {
  return log
    .filter((entry) => entry.tag !== "decoy" || viewer === null || entry.player === viewer)
    .map((entry) => (entry.tag === "decoy" ? { ...entry, captured: [], notation: `(${entry.notation})` } : entry));
}

export const amnesiaChess = defineVariant<AmnesiaExtra>({
  id: "amnesia-chess",
  name: "Amnesia Chess",
  tagline: "Foundry Chess",
  summary: "Every move comes with a decoy. You only ever remember your opponent's last move as two possibilities, until it is too late.",
  hiddenInformation: true,
  rules: [
    {
      title: "Real and decoy",
      text: "On your turn, play your real move, then pick a decoy: any other legal move from the same position that does not give check. The decoy never happens on the board."
    },
    {
      title: "Distorted memory",
      text: "Your opponent sees both moves as ghosts, labelled A and B in random order. The board shows the position before the move, with the two possibilities on top."
    },
    {
      title: "One turn later",
      text: "When you commit your next turn, your opponent's earlier move resolves: the real one solidifies and the decoy dissolves. So you always know everything except their newest move."
    },
    {
      title: "Playing from memory",
      text: "You may try any move that would be legal if either ghost were real. If it is not legal in the real position it is rejected and you try again. That tells you something, too."
    },
    {
      title: "Call it",
      text: "Optional: before your move, tap A or B to guess which ghost is real. The reveal tells you if you called it, and your hit rate and streak build up through the game."
    },
    {
      title: "You never forget a check",
      text: "A real move that gives check or checkmate is shown at once, with no decoy. Stalemate and draws are judged on the real board. If no decoy is possible the move is shown openly."
    }
  ],
  credit:
    "Amnesia Chess is from a video by Philip Heney (instagram.com/reel/DgShtidtunI), idea credited there to @XypherRoblox. This app is an independent implementation by Foundry.",

  initExtra: () => ({ phase: "move", pending: null, hidden: null, reveal: { white: null, black: null }, openReason: { white: null, black: null } }),

  legalMoves(state, std, options) {
    if (state.extra.phase === "decoy") return options.tacticalOnly ? [] : options.search ? searchDecoy(state) : decoyOptions(state, std);
    return std.legalMoves(state, state.currentPlayer, options);
  },

  applyMove(state, move, std) {
    const mover = move.player;
    const enemy = opponentOf(mover);
    const extra = state.extra;
    if (extra.phase === "decoy") {
      // The decoy never touches the board. Hand the turn over; the opponent's older pair now
      // resolves for the mover.
      const pending = extra.pending!;
      const decoy = sketch(move, "");
      const realLabel = coin() ? "A" : "B";
      return {
        ...state,
        currentPlayer: enemy,
        extra: {
          phase: "move",
          pending: null,
          hidden: { by: mover, real: pending.real, decoy, before: pending.before, realLabel },
          reveal: extra.reveal,
          openReason: { ...extra.openReason, [enemy]: null }
        }
      };
    }

    // A real move. The opponent's hidden pair (if any) resolves for the mover now or after the decoy.
    const resolved = extra.hidden && extra.hidden.by === enemy ? extra.hidden : null;
    // The mover sees that reveal from now until the opponent's next move; the opponent's own
    // older reveal is stale.
    const reveal = { [mover]: resolved, [enemy]: null } as Record<Player, HiddenPair | null>;
    const openReason = { ...extra.openReason, [mover]: null };
    const real = sketch(move, "");
    const next = std.applyBoardMove(state, move);
    const before: Before = { board: state.board, castling: state.castling, enPassant: state.enPassant };
    const open = (reason: "check" | "forced"): GameState<AmnesiaExtra> => ({
      ...next,
      extra: { phase: "move", pending: null, hidden: null, reveal, openReason: { ...openReason, [enemy]: reason } }
    });
    // Checks are never forgotten: no decoy, nothing hidden.
    if (std.isInCheck(next, enemy)) return open("check");
    const decoyStep: GameState<AmnesiaExtra> = {
      ...next,
      currentPlayer: mover,
      extra: { phase: "decoy", pending: { real, before }, hidden: null, reveal, openReason }
    };
    // No decoy possible: the move is simply revealed.
    if (!hasDecoy(decoyStep, std)) return open("forced");
    return decoyStep;
  },

  turnPrompt(state) {
    if (state.extra.phase === "decoy") return `${playerName(state.currentPlayer)}: pick a decoy move`;
    return null;
  },

  positionKeyExtra: (state) => state.extra.phase,

  view(state, viewer, std) {
    const full = std.view(state, viewer);
    const extra = state.extra;
    const moveLog = logFor(full.moveLog, viewer);
    if (viewer === null) {
      const over = state.status.phase !== "playing";
      return { ...full, moveLog, notice: over ? "Game over. The log now shows every real move and, in brackets, every decoy." : full.notice };
    }

    const rawReveal = extra.reveal[viewer];
    const reveal = rawReveal ? namedPair(std, rawReveal) : null;
    const revealNote = reveal ? revealText(reveal) : null;

    // The mover choosing a decoy: the position before the real move, with the real move as a ghost.
    if (extra.phase === "decoy" && extra.pending && viewer === state.currentPlayer) {
      const real = named(std, extra.pending.before, extra.pending.real);
      return {
        ...full,
        board: extra.pending.before.board,
        lastMove: null,
        checkSquare: null,
        moveLog,
        ghosts: [...(reveal ? revealGhosts(reveal) : []), ...asGhosts(real, "Real", "own-real")],
        notice: `Your real move (${real.san}) is the glowing ghost. Now pick a decoy: a different move your opponent might believe.`
      };
    }

    // The other player while the mover is still choosing: nothing new to see yet.
    if (extra.phase === "decoy" && extra.pending && viewer !== state.currentPlayer) {
      return {
        ...full,
        board: extra.pending.before.board,
        lastMove: null,
        checkSquare: null,
        moveLog: moveLog.slice(0, -1),
        ghosts: reveal ? revealGhosts(reveal) : [],
        notice: `${playerName(state.currentPlayer)} is choosing a decoy.`
      };
    }

    const pair = extra.hidden && extra.hidden.by !== viewer ? namedPair(std, extra.hidden) : null;
    if (!pair) {
      const reason = extra.openReason[viewer];
      const opponent = opponentOf(viewer);
      const openNote =
        reason === "check"
          ? `Check! You never forget a check: ${playerName(opponent)}'s real move is shown.`
          : reason === "forced"
            ? `${playerName(opponent)} had no possible decoy, so their move is shown.`
            : null;
      return {
        ...full,
        moveLog,
        ghosts: reveal ? revealGhosts(reveal) : [],
        notice: [openNote, revealNote].filter(Boolean).join(" ") || full.notice
      };
    }

    // The opponent's newest move is a blur of two possibilities, always listed A then B.
    const [a, b] = pair.realLabel === "A" ? [pair.real, pair.decoy] : [pair.decoy, pair.real];
    const ghosts = [...asGhosts(a, "A"), ...asGhosts(b, "B")];
    let maskIndex = -1;
    for (let i = moveLog.length - 1; i >= 0; i -= 1) {
      if (moveLog[i].player === pair.by && moveLog[i].tag !== "decoy") {
        maskIndex = i;
        break;
      }
    }
    const masked = moveLog.map((entry, index) => (index === maskIndex ? { ...entry, notation: "A or B", captured: [], check: false } : entry));
    // Offer every move that would be legal in either world; the engine rejects the rest. A move
    // legal in only one world carries the deduction a rejection proves (shown by the UI).
    const [realWorld, decoyWorld] = worlds(state, pair, std);
    const byLabel = pair.realLabel === "A" ? { A: realWorld, B: decoyWorld } : { A: decoyWorld, B: realWorld };
    const movesA = std.legalMoves({ ...byLabel.A, currentPlayer: viewer });
    const movesB = std.legalMoves({ ...byLabel.B, currentPlayer: viewer });
    const idsA = new Set(movesA.map((m) => m.id));
    const idsB = new Set(movesB.map((m) => m.id));
    const offered = new Map<string, Move>();
    for (const move of [...movesA, ...movesB]) {
      if (offered.has(move.id)) continue;
      const onlyIn = idsA.has(move.id) && !idsB.has(move.id) ? "A" : idsB.has(move.id) && !idsA.has(move.id) ? "B" : null;
      offered.set(move.id, onlyIn ? { ...move, tag: `${REJECT_HINT}So ${onlyIn} was not real: ${playerName(pair.by)} played ${onlyIn === "A" ? "B" : "A"} (${onlyIn === "A" ? b.san : a.san}).` } : move);
    }
    const view: PlayerView = {
      board: pair.before.board,
      lastMove: null,
      checkSquare: null,
      ghosts: [...(reveal ? revealGhosts(reveal) : []), ...ghosts],
      moveLog: masked,
      notice: `${playerName(pair.by)} played A (${a.san}) or B (${b.san}). You'll find out which after your move.${revealNote ? ` ${revealNote}` : ""}`,
      moves: [...offered.values()]
    };
    return view;
  },

  // The bot never peeks. When the opponent's newest move is uncertain it searches both worlds,
  // weighted by how likely each ghost is to be real: a move that looks stronger for the
  // opponent (after captures settle) is more likely real. Weights are computed in A/B label
  // order, so they cannot depend on which ghost is actually real.
  botWorlds(state, me, std) {
    const pair = state.extra.hidden;
    if (!pair || pair.by === me) return [{ state, weight: 1 }];
    const [realWorld, decoyWorld] = worlds(state, pair, std);
    const [worldA, worldB] = pair.realLabel === "A" ? [realWorld, decoyWorld] : [decoyWorld, realWorld];
    const pA = believeA(worldA, worldB, me, pair.by, std);
    return [
      { state: { ...worldA, currentPlayer: me, extra: state.extra }, weight: pA },
      { state: { ...worldB, currentPlayer: me, extra: state.extra }, weight: 1 - pA }
    ];
  },

  // A single guessed world, for callers that want one position (sampled from the same belief).
  botState(state, me, random, std) {
    const pair = state.extra.hidden;
    if (!pair || pair.by === me) return state;
    const [realWorld, decoyWorld] = worlds(state, pair, std);
    const [worldA, worldB] = pair.realLabel === "A" ? [realWorld, decoyWorld] : [decoyWorld, realWorld];
    const guess = random() < believeA(worldA, worldB, me, pair.by, std) ? worldA : worldB;
    return { ...guess, currentPlayer: me, extra: state.extra };
  },

  // Decoys: the bot picks one that would fool a careful player. It must look about as good as
  // the real move once captures settle (no hanging-piece decoys that give the game away), and it
  // is as likely to look a little better as a little worse, so "the stronger ghost is real" is
  // no better than a coin flip against it.
  botChoice(state, me, random, std) {
    if (state.extra.phase !== "decoy" || !state.extra.pending) return null;
    const options = decoyOptions(state, std);
    if (!options.length) return null;
    const start = beforeState(state, state.extra.pending.before, me);
    const enemy = opponentOf(me);
    const realScore = tacticalEval({ ...state, currentPlayer: enemy }, me, std);
    const scored = options.map((move) => {
      const after = std.applyBoardMove(start, { ...move, id: move.id.replace(DECOY, "") });
      return { move, gap: tacticalEval({ ...after, currentPlayer: enemy }, me, std) - realScore };
    });
    scored.sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap));
    const close = scored.filter((entry) => Math.abs(entry.gap) <= 60);
    const pool = close.length >= 3 ? close : scored.slice(0, Math.min(3, scored.length));
    // Balance the pool: an even chance of a decoy that looks better or worse than the real move.
    const better = pool.filter((entry) => entry.gap > 0);
    const worse = pool.filter((entry) => entry.gap <= 0);
    const side = better.length && worse.length ? (random() < 0.5 ? better : worse) : pool;
    return side[Math.floor(random() * side.length)].move.id;
  }
});
