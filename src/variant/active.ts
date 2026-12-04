// THE ONE PLACE THAT PICKS THE GAME. The app, the bot (including its Web Worker) and the tests
// all play whatever variant is exported here.
import type { Variant } from "../engine";
import { amnesiaChess } from "./amnesia";

export const VARIANT: Variant = amnesiaChess;
