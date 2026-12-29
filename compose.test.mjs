import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diagram } from "./diagram.mjs";
import { analyzeLong } from "./lib/tsume-compose-long.mjs";
import { buildPosition, problemFromSfen } from "./lib/tsume-compose.mjs";
import { validateMatePv } from "./lib/tsume-solver.mjs";
import problem from "./examples/21.json" with { type: "json" };

const read = path => readFileSync(path, "utf8");
function run(t, args, expected = 0) {
  const child = spawnSync(process.execPath, ["compose.mjs", ...args, "--out", t.out],
    { encoding: "utf8", timeout: 30000 });
  assert.equal(child.status, expected, child.error?.message ?? child.stderr);
  return child;
}
function check(t, ply) {
  const base = join(t.out, `tsume-${ply}-1`);
  const q = JSON.parse(read(base + ".json"));
  assert.equal(q.solution.length, ply);
  assert.ok(validateMatePv(q.sfen, q.solution, { maxPly: ply }).valid);
  assert.equal(read(base + ".svg"), diagram(q.sfen));
  assert.ok(!diagram(q.sfen).includes("undefined"));
  return q;
}
test.beforeEach(t => {
  t.out = mkdtempSync(join(tmpdir(), "tsume-"));
  t.after(() => rmSync(t.out, { recursive: true, force: true }));
});
test("３手詰から５手詰を逆算し、既存の解答を上書きしない", t => {
  const args = ["--seed", "3745241944"];
  run(t, args);
  const three = check(t, 3);
  const path = join(t.out, "tsume-3-1.json");
  run(t, ["--plies", "5", "--from", path]);
  assert.deepEqual(check(t, 5).solution.slice(2), three.solution);
  run(t, args, 1);
  assert.deepEqual(JSON.parse(read(path)), three);
});
test("１手詰と第２問の途中図からの逆算", t => {
  run(t, ["--plies", "1", "--seed", "23"]);
  check(t, 1);
  run(t, ["--plies", "5", "--from", "examples/tail.json", "--first", "R*3b"]);
  check(t, 5);
});
test("不正な手数や逆算元を拒否する", t => {
  run(t, ["--plies", "4"], 1);
  run(t, ["--plies", "7", "--from", "examples/tail.json"], 1);
  const path = join(t.out, "bad.json");
  writeFileSync(path, "{}");
  run(t, ["--plies", "5", "--from", path], 1);
});
test("第３問を初形から解き直して全21手と図を照合する", () => {
  const result = analyzeLong(buildPosition(problemFromSfen(problem.sfen)), 21);
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.pv, problem.solution);
  assert.ok(validateMatePv(problem.sfen, result.pv, { maxPly: 21 }).valid);
  assert.equal(diagram(problem.sfen), read("twenty-one.svg"));
});
