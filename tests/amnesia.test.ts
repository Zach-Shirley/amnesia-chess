// Amnesia Chess rules: decoy legality, the one-turn resolution delay, checks never hidden, the
// true board stays authoritative, and the bot plays from what it can see.
import { describe, expect, it } from "vitest";
import { chooseBotMove } from "../src/bot";
import { createEngine, type GameState, type Move } from "../src/engine";
import { amnesiaChess, DECOY, named, tacticalEval, type AmnesiaExtra } from "../src/variant/amnesia";

const engine = createEngine(amnesiaChess);
type S = GameState<AmnesiaExtra>;

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

const byUci = (state: S, uci: string): Move => {
  const move = engine.legalMoves(state).find((m) => m.id === uci || m.id === DECOY + uci);
  if (!move) throw new Error(`no move ${uci} in ${engine.legalMoves(state).map((m) => m.id).join(",")}`);
  return move;
};
// Plays one full turn: real move then decoy (by long algebraic, e.g. "g1f3").
function turn(state: S, real: string, decoy?: string): S {
  let next = engine.apply(state, byUci(state, real).id) as S;
  if (decoy) next = engine.apply(next, byUci(next, decoy).id) as S;
  return next;
}
const pieceAt = (state: S | { board: S["board"] }, sq: string) => {
  const col = sq.charCodeAt(0) - 97;
  const row = 8 - Number(sq[1]);
  return state.board[row][col];
};

describe("decoy legality", () => {
  it("after a real move the same player picks a decoy from the position before it", () => {
    const start = engine.createInitialState() as S;
    const s1 = engine.apply(start, "e2e4") as S;
    expect(s1.currentPlayer).toBe("white");
    expect(s1.extra.phase).toBe("decoy");
    const decoys = engine.legalMoves(s1).map((m) => m.id.replace(DECOY, ""));
    // The 20 opening moves minus the real one.
    expect(decoys).toHaveLength(19);
    expect(decoys).not.toContain("e2e4");
    expect(decoys).toContain("g1f3");
    // A decoy from the position after the real move (e.g. a second pawn step) is not offered.
    expect(decoys).not.toContain("e4e5");
    expect(engine.legalMoves(s1).every((m) => m.id.startsWith(DECOY) && m.tag === "decoy")).toBe(true);
  });

  it("the same piece may decoy, but never to the real square", () => {
    const s1 = engine.apply(engine.createInitialState(), "g1f3") as S;
    const decoys = engine.legalMoves(s1).map((m) => m.id.replace(DECOY, ""));
    expect(decoys).toContain("g1h3");
    expect(decoys).not.toContain("g1f3");
  });

  it("a decoy may not give check", () => {
    // White: Ke1, Qd1, Pa2; Black: Ke8. Real move a2a3; Qd1-d7?? no: Qd1-h5 is legal, Qd1-d8/e2.. some check.
    const state = engine.fromFen("4k3/8/8/8/8/8/P7/3QK3 w - - 0 1") as S;
    const s1 = engine.apply(state, "a2a3") as S;
    const decoys = engine.legalMoves(s1).map((m) => m.id.replace(DECOY, ""));
    // Qd1-d7 and Qd1-e2 give check (d-file to d7 attacks e8 diagonally; e-file), Qd1-h5 checks on the diagonal.
    for (const checking of ["d1d7", "d1e2", "d1h5", "d1d8"]) expect(decoys).not.toContain(checking);
    expect(decoys).toContain("d1c2");
    expect(decoys.length).toBeGreaterThan(5);
  });

  it("captures, castling and different promotions are allowed as decoys", () => {
    const state = engine.fromFen("r3k3/1P6/8/8/8/8/8/R3K2R w KQq - 0 1") as S;
    const s1 = engine.apply(state, "b7b8n") as S;
    expect(s1.extra.phase).toBe("decoy");
    const decoys = engine.legalMoves(s1).map((m) => m.id.replace(DECOY, ""));
    expect(decoys).toContain("b7b8b"); // another promotion piece
    expect(decoys).toContain("b7a8n"); // capture with promotion
    expect(decoys).toContain("e1g1"); // castling
    expect(decoys).not.toContain("b7b8n"); // the real move
    expect(decoys).not.toContain("b7b8q"); // would give check
  });

  it("a decoy never changes the true board", () => {
    const s1 = engine.apply(engine.createInitialState(), "e2e4") as S;
    const s2 = engine.apply(s1, DECOY + "d2d4") as S;
    expect(s2.board).toEqual(s1.board);
    expect(pieceAt(s2, "e4")?.kind).toBe("pawn");
    expect(pieceAt(s2, "d4")).toBeNull();
    expect(pieceAt(s2, "d2")?.kind).toBe("pawn");
    expect(s2.currentPlayer).toBe("black");
    // En passant right exists only for the real double step.
    expect(s2.enPassant).toEqual({ row: 5, col: 4 });
  });

  it("with no possible decoy the move is forced and shown openly", () => {
    // Black king h8 boxed: only one legal move for White? Use a position where White has exactly one legal move.
    const state = engine.fromFen("k7/8/8/8/8/8/r7/7K w - - 0 1") as S;
    // White Kh1, attacked rank 2 by rook: legal moves Kg1 only.
    expect(engine.legalMoves(state).map((m) => m.id)).toEqual(["h1g1"]);
    const s1 = engine.apply(state, "h1g1") as S;
    expect(s1.currentPlayer).toBe("black");
    expect(s1.extra.hidden).toBeNull();
    const view = engine.view(s1, "black");
    expect(view.ghosts).toHaveLength(0);
    expect(pieceAt(view, "g1")?.kind).toBe("king");
    expect(view.notice).toMatch(/no possible decoy/);
  });
});

describe("resolution timing (one-turn delay)", () => {
  it("the opponent sees the position before the move plus two ghosts", () => {
    const s = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    const view = engine.view(s, "black");
    expect(pieceAt(view, "e2")?.kind).toBe("pawn");
    expect(pieceAt(view, "d2")?.kind).toBe("pawn");
    expect(pieceAt(view, "e4")).toBeNull();
    const ghostSquares = view.ghosts.map((g) => `${String.fromCharCode(97 + g.to.col)}${8 - g.to.row}`).sort();
    expect(ghostSquares).toEqual(["d4", "e4"]);
    expect(view.ghosts.map((g) => g.label).sort()).toEqual(["A", "B"]);
    // The log hides which one was played.
    expect(view.moveLog.at(-1)?.notation).toBe("A or B");
    expect(view.moveLog.some((e) => e.tag === "decoy")).toBe(false);
    // White still sees the truth.
    expect(pieceAt(engine.view(s, "white"), "e4")?.kind).toBe("pawn");
  });

  it("the older pair resolves when the opponent commits, the newest stays a blur", () => {
    let s = turn(engine.createInitialState() as S, "e2e4", "d2d4"); // W1
    s = turn(s, "g8f6", "b8c6"); // B1: black now knows e4 was real
    expect(named(engine.std, s.extra.reveal.black!.before, s.extra.reveal.black!.real).san).toBe("e4");
    let blackView = engine.view(s, "black");
    // Black sees the true board for White's first move...
    expect(pieceAt(blackView, "e4")?.kind).toBe("pawn");
    expect(pieceAt(blackView, "d2")?.kind).toBe("pawn");
    // ...while White sees B1 as two ghosts on the position before it.
    let whiteView = engine.view(s, "white");
    expect(pieceAt(whiteView, "g8")?.kind).toBe("knight");
    expect(pieceAt(whiteView, "f6")).toBeNull();
    expect(whiteView.ghosts.filter((g) => !g.style)).toHaveLength(2);

    s = turn(s, "b1c3", "g1f3"); // W2: White learns B1 (Nf6 real)
    whiteView = engine.view(s, "white");
    expect(pieceAt(whiteView, "f6")?.kind).toBe("knight");
    expect(pieceAt(whiteView, "g8")).toBeNull();
    expect(whiteView.ghosts.filter((g) => g.style === "reveal-real").map((g) => g.label?.replace(" ✓", ""))).toEqual([s.extra.reveal.white!.realLabel]);
    // Black: White's first move is known, the second is a blur.
    blackView = engine.view(s, "black");
    expect(pieceAt(blackView, "e4")?.kind).toBe("pawn");
    expect(pieceAt(blackView, "b1")?.kind).toBe("knight");
    expect(pieceAt(blackView, "c3")).toBeNull();
    expect(blackView.ghosts.filter((g) => !g.style).map((g) => g.label).sort()).toEqual(["A", "B"]);
  });

  it("the reveal belongs to the player who just learned it and clears on the opponent's next move", () => {
    let s = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    s = engine.apply(s, "g8f6") as S; // Black's real move: the W1 pair resolves for Black at once.
    expect(s.extra.reveal.black?.by).toBe("white");
    expect(engine.view(s, "black").ghosts.some((g) => g.style === "reveal-fake")).toBe(true);
    s = engine.apply(s, byUci(s, "b8c6").id) as S;
    s = turn(s, "b1c3", "g1f3");
    expect(s.extra.reveal.black).toBeNull();
  });

  it("A/B labels do not reveal which move is real", () => {
    let realIsA = 0;
    const openings: [string, string][] = [
      ["e2e4", "d2d4"], ["g1f3", "b1c3"], ["c2c4", "f2f4"], ["d2d4", "e2e4"], ["b1c3", "g1f3"], ["a2a3", "h2h3"],
      ["e2e3", "d2d3"], ["c2c3", "f2f3"], ["g2g3", "b2b3"], ["h2h4", "a2a4"], ["g1h3", "b1a3"], ["d2d3", "e2e3"]
    ];
    // The label is a fair random coin (not a hash of the moves), so even the same pair varies.
    const trials = [...openings, ...openings, ...openings, ...openings, ...openings];
    for (const [real, decoy] of trials) {
      const s = turn(engine.createInitialState() as S, real, decoy);
      if (s.extra.hidden!.realLabel === "A") realIsA += 1;
    }
    expect(realIsA).toBeGreaterThan(trials.length * 0.2);
    expect(realIsA).toBeLessThan(trials.length * 0.8);
    const same = new Set(Array.from({ length: 40 }, () => turn(engine.createInitialState() as S, "e2e4", "d2d4").extra.hidden!.realLabel));
    expect(same.size).toBe(2);
  });
});

describe("checks are never forgotten", () => {
  it("a real move that gives check skips the decoy and is shown at once", () => {
    let s = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    s = turn(s, "f7f6", "a7a6");
    // Qh5+ gives check.
    s = engine.apply(s, "d1h5") as S;
    expect(s.currentPlayer).toBe("black");
    expect(s.extra.phase).toBe("move");
    expect(s.extra.hidden).toBeNull();
    const view = engine.view(s, "black");
    expect(view.ghosts.filter((g) => !g.style)).toHaveLength(0);
    expect(pieceAt(view, "h5")?.kind).toBe("queen");
    expect(view.checkSquare).toEqual({ row: 0, col: 4 });
    expect(view.notice).toMatch(/Check!/);
    expect(s.status.phase === "playing" && s.status.check).toBe(true);
  });

  it("checkmate ends the game immediately and reveals everything", () => {
    let s = turn(engine.createInitialState() as S, "f2f3", "a2a3");
    s = turn(s, "e7e5", "a7a6");
    s = turn(s, "g2g4", "h2h3");
    s = engine.apply(s, "d8h4") as S;
    expect(s.status.phase).toBe("won");
    const end = engine.view(s, null);
    expect(end.moveLog.filter((e) => e.tag === "decoy").map((e) => e.notation)).toEqual(["(a3)", "(a6)", "(h3)"]);
  });
});

describe("playing from memory", () => {
  it("offers moves legal in either world; the engine rejects ones illegal in the true position", () => {
    // White real e4, decoy d4. Black's ...d5 then exd5 would be legal only if e4 was real.
    let s = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    s = turn(s, "d7d5", "a7a6");
    // White now knows nothing new about d5? White sees B1 as d5 or a6.
    const offered = engine.view(s, "white").moves!.map((m) => m.id);
    expect(offered).toContain("e4d5"); // legal if d5 was real
    expect(engine.legalMoves(s).map((m) => m.id)).toContain("e4d5");
    // A blind attempt that is illegal in truth throws (the UI shows "not legal in the real position").
    let fake = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    fake = turn(fake, "a7a6", "d7d5");
    expect(engine.view(fake, "white").moves!.map((m) => m.id)).toContain("e4d5");
    expect(() => engine.apply(fake, "e4d5")).toThrow();
    // e4xd5 is legal only in the d5 world, so its rejection proves the other ghost was real.
    const hint = engine.view(fake, "white").moves!.find((m) => m.id === "e4d5")!.tag!;
    expect(hint).toMatch(/was not real: Black played [AB] \(a6\)/);
    // A move legal in both worlds carries no hint.
    expect(engine.view(fake, "white").moves!.find((m) => m.id === "g1f3")!.tag).toBeUndefined();
  });

  it("en passant is offered when the double step might be real, and works only if it was", () => {
    let s = engine.fromFen("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1") as S;
    s = turn(s, "d7d5", "e8f7");
    const offered = engine.view(s, "white").moves!.map((m) => m.id);
    expect(offered).toContain("e5d6");
    const after = engine.apply(s, "e5d6") as S;
    expect(pieceAt(after, "d5")).toBeNull();

    let t = engine.fromFen("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1") as S;
    t = turn(t, "e8f7", "d7d5");
    expect(engine.view(t, "white").moves!.map((m) => m.id)).toContain("e5d6");
    expect(() => engine.apply(t, "e5d6")).toThrow();
  });
});

describe("bot", () => {
  it("never reads the hidden move: its guess is the same whichever ghost is real", () => {
    // Two games identical except which of the two moves was real.
    const a = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    const b = turn(engine.createInitialState() as S, "d2d4", "e2e4");
    // Same picture for Black: A = e4, B = d4 in both games.
    const label = (s: S, realLabel: "A" | "B"): S => ({ ...s, extra: { ...s.extra, hidden: { ...s.extra.hidden!, realLabel } } });
    const sa = label(a, "A");
    const sb = label(b, "B");
    expect(engine.view(sa, "black").ghosts).toEqual(engine.view(sb, "black").ghosts);
    const guessA = engine.variant.botState!(sa, "black", seeded(3), engine.std);
    const guessB = engine.variant.botState!(sb, "black", seeded(3), engine.std);
    expect(guessA.board).toEqual(guessB.board);
  });

  it("plays whole bot-vs-bot games with legal, serializable states", () => {
    const random = seeded(11);
    let state = engine.createInitialState() as S;
    for (let ply = 0; ply < 80 && state.status.phase === "playing"; ply += 1) {
      const id = chooseBotMove(engine, state, ply % 2 ? "easy" : "medium", { random, timeLimitMs: 25 });
      expect(id).not.toBeNull();
      expect(engine.legalMoves(state).map((m) => m.id)).toContain(id);
      state = engine.apply(state, id!) as S;
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    }
    expect(state.moveLog.some((e) => e.tag === "decoy")).toBe(true);
  }, 30_000);

  it("weighs both worlds, with weights that do not depend on which ghost is real", () => {
    const a = turn(engine.createInitialState() as S, "e2e4", "d2d4");
    const b = turn(engine.createInitialState() as S, "d2d4", "e2e4");
    const label = (s: S, realLabel: "A" | "B"): S => ({ ...s, extra: { ...s.extra, hidden: { ...s.extra.hidden!, realLabel } } });
    const wa = engine.variant.botWorlds!(label(a, "A"), "black", engine.std);
    const wb = engine.variant.botWorlds!(label(b, "B"), "black", engine.std);
    expect(wa.map((w) => w.weight)).toEqual(wb.map((w) => w.weight));
    expect(wa.map((w) => w.state.board)).toEqual(wb.map((w) => w.state.board));
    expect(wa).toHaveLength(2);
    expect(wa[0].weight + wa[1].weight).toBeCloseTo(1);
  });

  it("collapses the decoy step to one stand-in move inside its search", () => {
    const s1 = engine.apply(engine.createInitialState(), "e2e4") as S;
    expect(engine.generateMoves(s1, { search: true })).toHaveLength(1);
    expect(engine.generateMoves(s1).length).toBeGreaterThan(10);
  });

  it("picks decoys that look about as good as its real move (no hanging-piece giveaways)", () => {
    // White's real move (Nf3) is quiet and safe. Several legal decoys would drop material (Bb5
    // into ...cxb5, Qg4 into ...Bxg4), which would mark them as fake at a glance.
    let s = engine.createInitialState() as S;
    s = turn(s, "e2e4", "d2d4");
    s = turn(s, "c7c6", "e7e5");
    s = engine.apply(s, "g1f3") as S;
    const start = { ...s, board: s.extra.pending!.before.board, castling: s.extra.pending!.before.castling, enPassant: s.extra.pending!.before.enPassant, currentPlayer: "white" as const };
    const realScore = tacticalEval({ ...s, currentPlayer: "black" }, "white", engine.std);
    for (let seed = 1; seed <= 15; seed += 1) {
      const id = chooseBotMove(engine, s, "hard", { random: seeded(seed), timeLimitMs: 20 })!;
      const move = engine.std.legalMoves(start).find((m) => m.id === id.replace(DECOY, ""))!;
      const after = engine.std.applyBoardMove(start, move);
      expect(Math.abs(tacticalEval({ ...after, currentPlayer: "black" }, "white", engine.std) - realScore)).toBeLessThanOrEqual(60);
    }
  });

  it("picks a decoy in the decoy step", () => {
    const s1 = engine.apply(engine.createInitialState(), "e2e4") as S;
    const id = chooseBotMove(engine, s1, "hard", { random: seeded(5), timeLimitMs: 50 });
    expect(id?.startsWith(DECOY)).toBe(true);
  });
});
