import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Position } from "tsshogi";
import { composeOnce, createRng, problemFromSfen } from "./lib/tsume-compose.mjs";
import { composeBackward, composeLongOnce } from "./lib/tsume-compose-long.mjs";
import { mixedCandidate, onePlyCandidate } from "./lib/tsume-compose-motifs.mjs";
import { planRescore } from "./lib/tsume-compose-review.mjs";
import { validateMatePv } from "./lib/tsume-solver.mjs";
import { diagram } from "./diagram.mjs";

function number(name, value, max, min = 1) {
  if (!/^\d+$/.test(value) || +value < min || +value > max) {
    throw new Error(`--${name} には ${min}〜${max} の整数を指定してください。`);
  }
  return +value;
}

function main() {
  const str = { type: "string" };
  const { values } = parseArgs({ options: {
    plies: str, count: str, seed: str, seconds: str, from: str, first: str, out: str,
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("node compose.mjs [--plies 3] [--count 1] [--seconds 60] [--seed 3745241944] [--out output]\n逆算の例　node compose.mjs --plies 5 --from examples/tail.json [--first 'R*3b']");
    return;
  }
  const ply = number("plies", values.plies ?? "3", 21);
  const count = number("count", values.count ?? "1", 10000);
  const seconds = number("seconds", values.seconds ?? "60", 86400);
  const seed = number("seed", values.seed ?? String(Date.now() >>> 0), 4294967295, 0);
  if (ply % 2 === 0) throw new Error("手数は奇数を指定してください。");
  if (values.first !== undefined && (!values.from || !/^(?:[PLNSGBR]\*[1-9][a-i]|[1-9][a-i][1-9][a-i]\+?)$/.test(values.first))) {
    throw new Error("--first は --from と一緒に使い、初手を USI 形式で指定してください。");
  }
  let source;
  if (values.from !== undefined) {
    if (ply < 5 || values.seed !== undefined) throw new Error("逆算には５手以上を指定し、--seed を外してください。");
    source = JSON.parse(readFileSync(values.from, "utf8"));
    if (typeof source?.sfen !== "string" || !Position.newBySFEN(source.sfen) ||
        !Array.isArray(source.solution) || source.solution.length !== ply - 2 ||
        !validateMatePv(source.sfen, source.solution, { maxPly: ply - 2 }).valid) {
      throw new Error(`逆算には${ply - 2}手詰の局面と手順が必要です。`);
    }
  }
  const out = values.out ?? "output";
  mkdirSync(out, { recursive: true });
  function outputBase(index) {
    const base = join(out, `tsume-${ply}-${index}`);
    if (existsSync(base + ".json") || existsSync(base + ".svg")) {
      throw Object.assign(new Error("同名のファイルがあります。"), { code: "EEXIST" });
    }
    return base;
  }
  outputBase(1);
  const deadline = Date.now() + seconds * 1000;
  const rng = createRng(seed), stats = {}, seen = new Set();
  const options = { deadline, nodeLimit: 300000 };
  console.log(`${ply}手詰を最大${count}問作ります。`, source ? `逆算元　${values.from}` : `乱数の初期値　${seed}`);
  let saved = 0;
  function save(item) {
    if (!item || seen.has(item.key) || (values.first && item.solution[0] !== values.first)) return;
    seen.add(item.key);
    if (item.condition15Review || (ply === 3 && item.pieces < 7) || (ply === 5 && item.pieces < 6)) return;
    const review = planRescore({ ...item, ply });
    if (!review.ok || review.drop) return;
    const result = { ply, sfen: item.sfen, solution: item.solution, labels: item.labels,
      score: review.score, points: review.points, tags: review.tags };
    const base = outputBase(saved + 1);
    const svg = diagram(item.sfen);
    writeFileSync(base + ".json", JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
    writeFileSync(base + ".svg", svg, { flag: "wx" });
    saved++;
    console.log(`${base}.svg と ${base}.json を保存しました（${review.score}点）。`);
  }
  if (source) {
    const progress = {};
    while (!progress.done && saved < count && Date.now() < deadline) {
      const items = composeBackward(problemFromSfen(source.sfen), ply, stats,
        { ...options, first: values.first, sourceSolution: source.solution, progress, maxDeferred: 1 });
      for (const item of items) {
        save(item);
        if (saved >= count) break;
      }
    }
  } else {
    if (ply === 1) options.candidate = onePlyCandidate;
    while (saved < count && Date.now() < deadline) {
      save(ply === 3 ? composeOnce(rng, stats, { candidate: mixedCandidate })
        : composeLongOnce(rng, ply, stats, options));
    }
  }
  console.log(`${stats.candidates ?? 0}局面を調べ、${saved}問を保存しました。`);
  if (!saved) console.log(source ? "別の素材を試すか、探索時間を延ばしてください。" : "初期値を変えるか、探索時間を延ばしてください。");
}

try {
  main();
} catch (error) {
  console.error(error.code === "EEXIST" ? "同名のファイルがあります。--out で別の保存先を指定してください。" : error.message);
  process.exitCode = 1;
}
