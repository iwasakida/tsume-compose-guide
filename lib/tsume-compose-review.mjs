import { analyzeThreePly, buildPosition, problemFromSfen, scoreProblem } from "./tsume-compose.mjs";
import { analyzeLong, scoreLong, TSUME_LONG_SCORE_VERSION } from "./tsume-compose-long.mjs";
import { analyzeTechniques, MULTI_PLY_EASY_SCORE, multiPlyQuality, ONE_PLY_HARD_SCORE, onePlyQuality, onePlyStrayPieces } from "./tsume-compose-techniques.mjs";
export const QUALITY_REVIEW_VERSION = TSUME_LONG_SCORE_VERSION;
export const qualityReviewVersionFor = (ply) => ply >= 5 ? QUALITY_REVIEW_VERSION : ply === 3 ? "2026-12-13.1" : "2026-12-01.2";
/**
 * 手数ごとの最低点（2026-12-13 新採点）。選手権（3〜13手 276作）のほぼ全問が通過し、
 * 現行自動作成の下位約4割（初手駒取り・隣接打ちのみ・大駒突撃連打等）を落とす基準。
 * 新しく作る作品にも同じ最低点を使う。1手詰は採点が別（onePlyDifficulty）なので、作品選びの条件だけを見る。
 */
export const QUALITY_FLOORS = { 3: 10, 5: 10, 7: 9, 9: 9, 11: 11, 13: 12 };
export const qualityFloor = (ply) => QUALITY_FLOORS[ply] ?? (ply > 13 ? QUALITY_FLOORS[13] : -Infinity);

/**
 * 1作品の採点のやり直しと、残すかの判定（同期・重い。ワーカーで呼ぶ）。局面と手順は変えないので、検証はやり直さない。
 * 返り値: { ok: true, drop: 理由 | null, score, points, tags } / { ok: false, reason, incomplete }
 */
export function planRescore({ sfen, solution, ply, nodeLimit = 300_000 }) {
  if (ply === 1) {
    const { score, tags } = onePlyQuality(sfen, solution);
    const drop = score < ONE_PLY_HARD_SCORE ? "one-ply-easy" : onePlyStrayPieces(sfen, solution) ? "one-ply-stray" : null;
    return { ok: true, score, points: { 難しさ: score }, tags, drop };
  }
  const problem = problemFromSfen(sfen), position = buildPosition(problem);
  if (!position) return { ok: false, reason: "illegal" };
  const result = ply === 3 ? analyzeThreePly(position, { details: false }) : analyzeLong(position, ply, { nodeLimit });
  if (!result.ok) return { ok: false, reason: result.reason, incomplete: ["node-limit", "timeout"].includes(result.reason) };
  const scored = ply === 3 ? scoreProblem(problem, analyzeThreePly(buildPosition(problem))) : scoreLong(problem, result, sfen);
  const base = { ok: true, score: scored.score, points: scored.points, tags: scored.tags,
    intent: scored.intent, intentIncomplete: scored.intentIncomplete, finishEvidence: scored.finishEvidence,
    ...(scored.firstMoveEvidence ? { firstMoveEvidence: scored.firstMoveEvidence, scoreVersion: scored.scoreVersion } : {}) };
  if (scored.repetitive) return { ...base, drop: "repeated-major" };
  if (analyzeTechniques(sfen, solution).score <= 0) return { ...base, drop: "no-technique" };
  if (multiPlyQuality(sfen, solution).score < MULTI_PLY_EASY_SCORE) return { ...base, drop: "multi-ply-easy" };
  if (scored.score < qualityFloor(ply)) return { ...base, drop: "low-score" };
  return { ...base, drop: null };
}
