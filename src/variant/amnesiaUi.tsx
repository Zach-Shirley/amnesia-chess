// Amnesia Chess side panel: "Call it". Before your move you can lock in which ghost you think is
// real; when it resolves you hear whether you called it, and your hit rate and streak build up.
// Pure presentation: it reads the state and view, and never changes the game.
import { useEffect, useRef, useState } from "react";
import { playerName, type GameState, type Player } from "../engine";
import { playSound } from "../sound";
import type { AmnesiaExtra, HiddenPair } from "./amnesia";

type Label = "A" | "B";
type Tally = { right: number; total: number; streak: number; best: number };
type Result = { key: string; right: boolean; real: Label };

const EMPTY: Tally = { right: 0, total: 0, streak: 0, best: 0 };

// The tally survives a reload, like the game itself. It is cleared when a new game starts.
type Stored = { guesses: Record<string, Label>; tallies: Record<Player, Tally>; heard: string[] };
const STORE_KEY = "amnesia-chess:call-it:v1";
function loadStored(): Stored | null {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Stored | null;
  } catch {
    return null;
  }
}
function saveStored(value: Stored | null) {
  try {
    if (value) localStorage.setItem(STORE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // Storage full or blocked: the tally just lasts until the page closes.
  }
}

// Identifies a pair by what the viewer sees (the A and B moves), never by which one is real.
function pairKey(pair: HiddenPair): string {
  const [a, b] = pair.realLabel === "A" ? [pair.real, pair.decoy] : [pair.decoy, pair.real];
  const sq = (m: HiddenPair["real"]) => `${m.from.row}${m.from.col}${m.to.row}${m.to.col}${m.promotion ?? ""}`;
  return `${pair.by}|${sq(a)}|${sq(b)}|${pair.before.board.flat().filter(Boolean).length}`;
}

export function CallItPanel({ state, viewer }: { state: GameState; viewer: Player | null }) {
  const extra = (state as GameState<AmnesiaExtra>).extra;
  const [stored] = useState(() => (state.moveLog.length ? loadStored() : null));
  const [guesses, setGuesses] = useState<Record<string, Label>>(stored?.guesses ?? {});
  const [tallies, setTallies] = useState<Record<Player, Tally>>(stored?.tallies ?? { white: EMPTY, black: EMPTY });
  const [result, setResult] = useState<Result | null>(null);
  const heard = useRef(new Set<string>(stored?.heard ?? []));

  // The opponent's newest move, if this viewer may still guess it.
  const open =
    viewer && state.status.phase === "playing" && extra.phase === "move" && state.currentPlayer === viewer && extra.hidden && extra.hidden.by !== viewer
      ? extra.hidden
      : null;
  const openKey = open ? pairKey(open) : null;
  const reveal = viewer ? extra.reveal[viewer] : null;
  const revealKey = reveal ? pairKey(reveal) : null;

  // A new game starts a fresh tally.
  useEffect(() => {
    if (state.moveLog.length === 0) {
      setGuesses({});
      setTallies({ white: EMPTY, black: EMPTY });
      setResult(null);
      heard.current.clear();
      saveStored(null);
    }
  }, [state.moveLog.length]);

  useEffect(() => {
    if (state.moveLog.length) saveStored({ guesses, tallies, heard: [...heard.current] });
  }, [guesses, tallies, state.moveLog.length]);

  // New ghosts on the board: a soft whisper.
  useEffect(() => {
    if (!openKey || heard.current.has(`open:${openKey}`)) return;
    heard.current.add(`open:${openKey}`);
    playSound("ghost");
  }, [openKey]);

  // A pair resolves: score the guess (if any) once, with its own sound.
  useEffect(() => {
    if (!reveal || !revealKey || !viewer || heard.current.has(`reveal:${revealKey}`)) return;
    heard.current.add(`reveal:${revealKey}`);
    const guess = guesses[revealKey];
    // Let the move's own sound land first.
    const delay = window.setTimeout(() => playSound(guess ? (guess === reveal.realLabel ? "called" : "fooled") : "reveal"), 180);
    if (guess) {
      const right = guess === reveal.realLabel;
      setResult({ key: revealKey, right, real: reveal.realLabel });
      setTallies((current) => {
        const t = current[viewer];
        const streak = right ? t.streak + 1 : 0;
        return { ...current, [viewer]: { right: t.right + (right ? 1 : 0), total: t.total + 1, streak, best: Math.max(t.best, streak) } };
      });
    }
    return () => window.clearTimeout(delay);
  }, [reveal, revealKey, viewer, guesses]);

  const tally = viewer ? tallies[viewer] : null;
  const shownResult = result && result.key === revealKey ? result : null;

  // Game over: each player's record.
  if (!viewer) {
    const lines = (["white", "black"] as Player[]).filter((p) => tallies[p].total > 0);
    if (!lines.length) return null;
    return (
      <div className="call-it">
        <p className="call-it-title">Called it</p>
        {lines.map((p) => (
          <p key={p} className="call-it-score">
            {playerName(p)}: {tallies[p].right} of {tallies[p].total} right, best streak {tallies[p].best}
          </p>
        ))}
      </div>
    );
  }

  if (!open && !shownResult && !tally?.total) return null;
  const picked = openKey ? guesses[openKey] : undefined;

  return (
    <div className={`call-it ${shownResult ? (shownResult.right ? "is-right" : "is-wrong") : ""}`}>
      {shownResult ? (
        <p className="call-it-result" role="status">
          {shownResult.right ? `Called it! ${shownResult.real} was real.` : `Fooled! It was ${shownResult.real}.`}
          {shownResult.right && tally && tally.streak > 1 ? <span className="call-it-streak">{tally.streak} in a row</span> : null}
        </p>
      ) : null}
      {open ? (
        <div className="call-it-ask">
          <p className="call-it-title">Call it: which ghost is real?</p>
          <div className="call-it-buttons" role="group" aria-label="Your guess">
            {(["A", "B"] as Label[]).map((label) => (
              <button
                key={label}
                type="button"
                className={`call-it-button ${picked === label ? "picked" : ""}`}
                aria-pressed={picked === label}
                onClick={() => setGuesses((current) => ({ ...current, [openKey!]: label }))}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="call-it-hint">{picked ? `Locked in: ${picked}. You'll know after your move.` : "Optional. Just for bragging rights."}</p>
        </div>
      ) : null}
      {tally && tally.total > 0 ? (
        <p className="call-it-score">
          {tally.right} of {tally.total} called · best streak {tally.best}
        </p>
      ) : null}
    </div>
  );
}
