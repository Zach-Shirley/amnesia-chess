// The bot: iterative-deepening negamax with alpha-beta pruning and quiescence search (from the
// Remorse Chess bot). It only touches the rules through the engine (generateMoves,
// generateActions, makeMove, makeAction, outcome, evaluate), so it plays whatever the active
// variant allows: changed movement, multi-step turns (same player to move again), extra actions
// and new win conditions all work without touching this file.
import type { Engine, GameState, Move, MoveGenOptions, Player, TurnAction } from "./engine";

export type BotLevel = "easy" | "medium" | "hard";

export const BOT_LEVELS: Record<BotLevel, { label: string; description: string }> = {
  easy: { label: "Easy", description: "Learning the ropes. Misses things." },
  medium: { label: "Medium", description: "Looks a few moves ahead." },
  hard: { label: "Hard", description: "Thinks deep. Punishes mistakes." }
};

type LevelSettings = {
  maxDepth: number;
  timeLimitMs: number;
  // Random score noise, in centipawns, so weaker bots pick imperfect moves.
  noise: number;
  // Chance of playing a random legal move outright.
  blunderChance: number;
};

export const LEVEL_SETTINGS: Record<BotLevel, LevelSettings> = {
  easy: { maxDepth: 1, timeLimitMs: 300, noise: 90, blunderChance: 0.15 },
  medium: { maxDepth: 4, timeLimitMs: 800, noise: 20, blunderChance: 0.02 },
  hard: { maxDepth: 12, timeLimitMs: 1600, noise: 0, blunderChance: 0 }
};

const WIN_SCORE = 100_000;
const MAX_QUIESCENCE_PLIES = 6;
// Check extensions stop this many plies past the nominal depth, so perpetual checks end.
const MAX_EXTENSION_PLIES = 6;

export type BotOptions = {
  random?: () => number;
  now?: () => number;
  timeLimitMs?: number;
  maxDepth?: number;
};

// A child of a search node: a board move or an extra action.
type Option = { id: string; move: Move | null; action: TurnAction | null };

function optionsOf(engine: Engine, state: GameState, moves: Move[], actions: TurnAction[]): Option[] {
  return [
    ...orderMoves(engine, state, moves).map((move) => ({ id: move.id, move, action: null })),
    ...actions.map((action) => ({ id: action.id, move: null, action }))
  ];
}

function play(engine: Engine, state: GameState, option: Option): GameState {
  return option.move ? engine.makeMove(state, option.move) : engine.makeAction(state, option.action!);
}

function evaluate(engine: Engine, state: GameState, me: Player): number {
  const { variant, std } = engine;
  return variant.evaluate ? variant.evaluate(state, me, std) : std.evaluate(state, me);
}

// Returns the id of a legal move or action for the side to move, or null if there is none.
export function chooseBotMove(engine: Engine, realState: GameState, level: BotLevel, botOptions: BotOptions = {}): string | null {
  const { random = Math.random, now = () => performance.now() } = botOptions;
  const me = realState.currentPlayer;
  const realIds = new Set([...engine.legalMoves(realState), ...engine.actions(realState)].map((entry) => entry.id));
  if (realIds.size === 0) return null;
  const legalOr = (id: string | null) => (id && realIds.has(id) ? id : null);

  const { variant, std } = engine;
  const forced = legalOr(variant.botChoice?.(realState, me, random, std) ?? null);
  if (forced) return forced;

  // With hidden information the bot searches the positions it believes in, never the truth:
  // every world the variant offers (weighted), or the one botState guesses.
  const worlds = variant.botWorlds
    ? variant.botWorlds(realState, me, std).filter((world) => world.weight > 0)
    : [{ state: variant.botState ? variant.botState(realState, me, random, std) : realState, weight: 1 }];
  const settings = LEVEL_SETTINGS[level];
  const totalMs = botOptions.timeLimitMs ?? settings.timeLimitMs;
  const maxDepth = botOptions.maxDepth ?? settings.maxDepth;
  const startedAt = now();
  // Scores mixed across worlds or noised need every option's true score, not an alpha bound.
  const exact = worlds.length > 1 || settings.noise > 0;

  // Per option id: the weighted sum of its scores and the weight of the worlds it was legal in.
  const combined = new Map<string, { sum: number; weight: number }>();
  let blunderPool: string[] = [];
  worlds.forEach((world, index) => {
    const options = optionsOf(engine, world.state, engine.generateMoves(world.state, SEARCH), engine.generateActions(world.state)).filter(
      (option) => realIds.has(option.id)
    );
    if (index === 0) blunderPool = options.map((option) => option.id);
    if (options.length === 0) return;
    // Each world gets an equal share of the clock.
    const deadline = startedAt + (totalMs * (index + 1)) / worlds.length;
    const scores = options.length === 1 ? [{ id: options[0].id, score: 0 }] : searchRoot(engine, world.state, options, me, maxDepth, deadline, now, exact);
    for (const { id, score } of scores) {
      const entry = combined.get(id) ?? { sum: 0, weight: 0 };
      entry.sum += score * world.weight;
      entry.weight += world.weight;
      combined.set(id, entry);
    }
  });

  const randomReal = () => [...realIds][Math.floor(random() * realIds.size)];
  if (combined.size === 0) return randomReal();
  if (combined.size === 1) return [...combined.keys()][0];
  if (random() < settings.blunderChance && blunderPool.length) return blunderPool[Math.floor(random() * blunderPool.length)];

  return [...combined.entries()]
    .map(([id, { sum, weight }]) => ({ id, score: sum / weight + (settings.noise > 0 ? (random() * 2 - 1) * settings.noise : 0) }))
    .sort((a, b) => b.score - a.score)[0].id;
}

const SEARCH: MoveGenOptions = { search: true };

// Iterative deepening over the root options of one position; returns every option's score from
// the deepest pass the clock allowed.
function searchRoot(
  engine: Engine,
  state: GameState,
  options: Option[],
  me: Player,
  maxDepth: number,
  deadline: number,
  now: () => number,
  exact: boolean
): { id: string; score: number }[] {
  type Root = { option: Option; next: GameState; fixed: number | null; score: number };
  let root: Root[] = options.map((option) => {
    const next = play(engine, state, option);
    // Wins and draws one move away are scored exactly (including repetition, via positionCounts
    // carried over from the real game).
    const counted = withCount(engine, state, next);
    const result = engine.outcome(counted, { moves: engine.generateMoves(counted, SEARCH), actions: engine.generateActions(counted) });
    const fixed = result ? (result.winner === null ? 0 : result.winner === me ? WIN_SCORE - 1 : -(WIN_SCORE - 1)) : null;
    return { option, next, fixed, score: fixed ?? 0 };
  });

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const search = new Search(engine, deadline, now, depth + MAX_EXTENSION_PLIES);
    const scored: Root[] = [];
    let alpha = -Infinity;
    for (const entry of root) {
      const window = exact ? -Infinity : alpha;
      // A multi-step turn leaves the same side to move: no sign flip.
      const score =
        entry.fixed ??
        (entry.next.currentPlayer === me
          ? search.negamax(entry.next, depth - 1, window, Infinity, 1)
          : -search.negamax(entry.next, depth - 1, -Infinity, -window, 1));
      if (search.timedOut) break;
      scored.push({ ...entry, score });
      alpha = Math.max(alpha, score);
    }
    // A pass cut off by the clock has unreliable scores; keep the previous depth.
    if (search.timedOut) break;
    // Best first, so the next iteration searches the strongest line first (better pruning).
    root = scored.sort((a, b) => b.score - a.score);
    if (Math.abs(root[0].score) >= WIN_SCORE - 100) break;
  }
  return root.map((entry) => ({ id: entry.option.id, score: entry.score }));
}

// The child's repetition count, so draws by repetition are seen at the root.
function withCount(engine: Engine, parent: GameState, child: GameState): GameState {
  const key = engine.std.positionKey(child);
  return { ...child, positionCounts: { ...parent.positionCounts, [key]: (parent.positionCounts[key] ?? 0) + 1 } };
}

class Search {
  timedOut = false;
  private nodes = 0;

  constructor(
    private readonly engine: Engine,
    private readonly deadline: number,
    private readonly now: () => number,
    private readonly maxPly: number
  ) {}

  private tick() {
    if (++this.nodes % 128 === 0 && this.now() > this.deadline) this.timedOut = true;
    return this.timedOut;
  }

  // Score of `state` for the side to move.
  negamax(state: GameState, depth: number, alpha: number, beta: number, ply: number): number {
    if (this.tick()) return 0;
    const engine = this.engine;
    const player = state.currentPlayer;

    const moves = engine.generateMoves(state, SEARCH);
    const actions = engine.generateActions(state);
    const result = engine.outcome(state, { moves, actions });
    if (result) return result.winner === null ? 0 : result.winner === player ? WIN_SCORE - ply : -WIN_SCORE + ply;

    const inCheck = engine.isInCheck(state, player);
    // Never stop searching while in check: the position is not quiet and may be mate.
    if (inCheck && depth <= 0 && ply < this.maxPly) depth = 1;
    if (depth <= 0) return this.quiesce(state, alpha, beta, 0);

    const children = orderChildren(engine, state, optionsOf(engine, state, moves, actions), depth >= 2);
    // A forced step that keeps the same side to move (a decoy collapsed for search) costs no depth.
    const forcedStep = children.length === 1 && ply < this.maxPly;
    let best = -Infinity;
    for (const child of children) {
      const next = child.next ?? play(engine, state, child.option);
      const score =
        next.currentPlayer === player
          ? this.negamax(next, forcedStep ? depth : depth - 1, alpha, beta, ply + 1)
          : -this.negamax(next, depth - 1, -beta, -alpha, ply + 1);
      if (this.timedOut) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  // Quiescence: keep resolving captures and promotions so the bot does not stop searching in
  // the middle of an exchange.
  private quiesce(state: GameState, alpha: number, beta: number, qply: number): number {
    if (this.tick()) return 0;
    const engine = this.engine;
    const player = state.currentPlayer;
    // The side to move can always decline the exchange ("stand pat").
    const standPat = evaluate(engine, state, player);
    if (standPat >= beta || qply >= MAX_QUIESCENCE_PLIES) return standPat;
    if (standPat > alpha) alpha = standPat;

    let best = standPat;
    // Standard chess cannot end on a capture inside quiescence without the main search seeing it,
    // so only variants with their own outcome hook pay for the extra check (king capture, goals).
    const checkOutcome = Boolean(engine.variant.outcome);
    for (const move of orderMoves(engine, state, engine.generateMoves(state, { tacticalOnly: true }))) {
      const next = engine.makeMove(state, move);
      const result = checkOutcome ? engine.outcome(next) : null;
      const score = result
        ? (result.winner === null ? 0 : result.winner === player ? WIN_SCORE - 50 : -WIN_SCORE + 50)
        : next.currentPlayer === player
          ? this.quiesce(next, alpha, beta, qply + 1)
          : -this.quiesce(next, -beta, -alpha, qply + 1);
      if (this.timedOut) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }
}

// Move ordering: captures by most valuable victim / least valuable attacker, then promotions.
function orderingScore(engine: Engine, state: GameState, move: Move): number {
  let score = 0;
  const capture = move.captures[0];
  if (capture) {
    const victim = state.board[capture.row][capture.col];
    if (victim && victim.player === move.player) score -= 5_000;
    else if (victim && victim.kind === engine.royal) score += 1_000_000;
    else score += 10_000 + (victim ? engine.pieceValue(victim.kind) : 0) * 10 - engine.pieceValue(move.pieceKind);
  }
  if (move.promotion) score += 8_000 + engine.pieceValue(move.promotion);
  if (move.castle) score += 50;
  return score;
}

function orderMoves(engine: Engine, state: GameState, moves: Move[]): Move[] {
  return moves
    .map((move) => ({ move, score: orderingScore(engine, state, move) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.move);
}

// Like orderMoves, and with `withChecks` it also plays each move to rank checking moves early.
// The played states are returned so the search does not make them twice.
type Child = { option: Option; next: GameState | null; score: number };
function orderChildren(engine: Engine, state: GameState, options: Option[], withChecks: boolean): Child[] {
  return options
    .map((option, index): Child => {
      // optionsOf already ordered moves; keep that order as the base score.
      let score = -index;
      let next: GameState | null = null;
      if (withChecks && option.move) {
        next = play(engine, state, option);
        if (next.currentPlayer !== state.currentPlayer && engine.isInCheck(next, next.currentPlayer)) score += 9_000;
        else if (option.move.captures.length > 0 || option.move.promotion) score += 9_000;
      }
      return { option, next, score };
    })
    .sort((a, b) => b.score - a.score);
}
