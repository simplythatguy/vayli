// Lists every hand-labelled read-back of the recorded runs (oracle label `R|n`: the session said line n back in n's own
// language) and what the session owed when it came: the lines in the other language it translates that had begun at
// least 1.2 s before (the earliest a translation has come) and had no translation piece yet, how long after each began
// the read-back came, and whether that line then got its own translation, and when.
//   bun tools/live-probe/readbacks.ts
// Lines are the clip's parts (as labelled); a piece's time is as the tracker replay computes it (t - 1000 + chunkMs).
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
const tests = join(root, "Modules/LiveInterpreter/tests/swift/tracker");
type Part = { who: string; language: string; text: string; startMs: number; endMs: number };
type Piece = { at: number; session: string; text: string; lines: number[]; readBack: boolean };

const family = (language: string) => (language.startsWith("zh") ? "zh" : "en");
const runs = readFileSync(join(tests, "runs.tsv"), "utf8").trim().split("\n").map((row) => row.split("\t"));
const rows: string[] = [];
let owedCount = 0;
let owedAndTranslated = 0;
for (const [run, clip] of runs) {
  const parts: Part[] = JSON.parse(readFileSync(join(import.meta.dir, "clips", `${clip}.json`), "utf8")).parts;
  const result = JSON.parse(readFileSync(join(import.meta.dir, "results", `${run}.json`), "utf8"));
  const labels = new Map<string, string>();
  for (const row of readFileSync(join(tests, "oracle", `${clip}.tsv`), "utf8").split("\n")) {
    const cells = row.split("\t");
    if (cells.length >= 3 && !row.startsWith("#")) labels.set(`${cells[0]} ${cells[1]}`, cells[2]);
  }
  const pieces: Piece[] = [];
  for (const session of result.events) {
    for (const event of session.events) {
      if (event.type !== "transcript" || event.kind !== "output") continue;
      const at = event.t - 1000 + (result.chunkMs ?? 40);
      const label = labels.get(`${Math.round(at)} ${session.target}`) ?? "";
      const options = label.split(/[|/]/);
      pieces.push({ at, session: session.target, text: event.text ?? "", lines: options.filter((o) => /^\d+$/.test(o)).map(Number), readBack: options.includes("R") });
    }
  }
  pieces.sort((a, b) => a.at - b.at);
  // Pieces of one read-back sentence: only the first one is listed.
  const seen = new Set<string>();
  for (const piece of pieces.filter((p) => p.readBack)) {
    const line = piece.lines[0];
    const key = `${piece.session} ${line}`;
    const previous = pieces.filter((p) => p.session === piece.session && p.at < piece.at).at(-1);
    if (seen.has(key) && previous?.readBack) continue;
    seen.add(key);
    const target = family(piece.session);
    const owed = parts
      .map((part, index) => ({ part, n: index + 1 }))
      .filter(({ part, n }) => family(part.language) !== target && part.startMs <= piece.at - 1200
        && !pieces.some((p) => p.session === piece.session && !p.readBack && p.lines.includes(n) && p.at < piece.at))
      // Lines translated long before are not owed: only the ones whose translation is still to come or never came.
      .filter(({ part }) => piece.at - part.startMs <= 12_000);
    const said = line ? parts[line - 1] : undefined;
    const owedText = owed.map(({ part, n }) => {
      const own = pieces.find((p) => p.session === piece.session && !p.readBack && p.lines.includes(n) && p.at > piece.at);
      if (piece.at - part.startMs <= 4000) {
        owedCount += 1;
        if (own) owedAndTranslated += 1;
      }
      return `L${n} ${JSON.stringify(part.text)} began ${((piece.at - part.startMs) / 1000).toFixed(1)} s before; ` +
        (own ? `own translation ${((own.at - part.startMs) / 1000).toFixed(1)} s after it began (${JSON.stringify(own.text)})` : "no translation");
    });
    rows.push(`${clip} ${piece.session} ${(piece.at / 1000).toFixed(1)} s ${JSON.stringify(piece.text)} says back L${line} ${JSON.stringify(said?.text)}` +
      `${said ? ` (${((piece.at - said.startMs) / 1000).toFixed(1)} s after it began)` : ""}\n    owed: ${owedText.length ? owedText.join("\n          ") : "nothing"}`);
  }
}
console.log(rows.join("\n"));
console.log(`\nread-backs: ${rows.length}; owed lines within 4 s of their start when one came: ${owedCount}, of which got their own translation later: ${owedAndTranslated}`);
