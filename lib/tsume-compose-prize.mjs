// 良問の特徴の加点（2026-11-28〜2026-12-13 刷新）。
// 看寿賞・古典・詰将棋解答選手権（3〜13手 276作）と自動作成作品の比較分析から、
// 「詰将棋らしさ」「パズル感」「意外な一手」を手順から判定して点にする。5手以上の採点（scoreLong）に加える。
//
//   玉方の誘導   玉方の同じ駒（玉以外）が本手順で3回以上動く +2
//               捨て駒を玉方の駒（玉以外）に取らせ、その升が玉の隣で退路がふさがる（退路封鎖）+1
//   主題         打ち換え（大駒突撃連打を除く、大駒捨て升への小駒打ち）+2
//               原形復帰（9手以上・初形の盤上6枚以上で、詰め上がりが初形と駒1枚の違いだけ）+2
//               打歩詰打開（打歩詰だった升に準備後に歩を打つ）+2
//   玉方の妙防   中合（玉から離れた升への合駒）か移動合がある +1（合駒が再び動けば 2）
//   収束         最後の3手に捨て駒か開き王手がある +1
//               盤上駒で詰み（最終手が駒打ちではなく移動/成り）+2、伏線回収（決め手を急ぐと逃れがある）+1
//   パズル性     引き・離れ手（盤上駒が玉から遠ざかる、または後ろへ引く王手）+2
//               ライン開通・邪魔駒消去（空き王手、または玉以外の駒を捨て駒でどかした升への進入）+2
//   簡素         玉方の駒の誘導・主題・妙防・パズル性のどれかがあり、初形の盤上の駒（玉を除く）が8枚以下 +1
//   緩み         攻方の手（最終手を除く）のうち、捨て駒・開き王手・限定打・不成・引き手のどれでもない手が4割を超える −1
//               大駒突撃連打（飛龍角馬を玉の隣へ2回以上直接捨てて取らせる力業）−2
import { Color, Square } from "tsshogi";
import { preparesPawnDrop } from "./tsume-compose-techniques.mjs";
import { applyUsiMove, listLegalMoves, solveTsume } from "./tsume-solver.mjs";
import { buildPosition } from "./tsume-compose.mjs";

export const PRIZE_VERSION = "2.1.1";
const MAJOR = new Set(["rook", "bishop", "dragon", "horse"]);
const MINOR = new Set(["gold", "silver", "knight", "lance", "pawn"]);
const LINE = new Set(["rook", "bishop", "lance"]);
const PULL_PIECES = new Set(["rook", "dragon", "bishop", "horse", "silver", "gold"]);
const isDrop = (move) => !(move.from instanceof Square);
const same = (a, b) => a && b && a.file === b.file && a.rank === b.rank;
const gap = (a, b) => Math.max(Math.abs(a.file - b.file), Math.abs(a.rank - b.rank));
const key = (square) => `${square.file},${square.rank}`;

function snapshot(position) {
  const cells = new Set();
  for (let file = 1; file <= 9; file += 1) for (let rank = 1; rank <= 9; rank += 1) {
    const piece = position.board.at(new Square(file, rank));
    if (piece && !(piece.type === "king" && piece.color === Color.BLACK)) cells.add(`${file},${rank}:${piece.color}:${piece.type}`);
  }
  return cells;
}

// 最後の３手を比較する。玉を追っただけの手順や、移動元・駒取りが違う手は比べない。
function finishEvidence(before, end, pv, last, reply) {
  if (!before || reply.pieceType === "king" || pv.at(-3).slice(2, 4) === pv.at(-1).slice(0, 2)) return null;
  const trial = before.createMoveByUSI(last.usi);
  if (!trial || trial.pieceType !== last.pieceType || trial.capturedPieceType !== last.capturedPieceType) return null;
  const early = applyUsiMove(before, last.usi);
  if (!early?.checked) return null;
  const replies = listLegalMoves(early);
  if (replies.length > 8) return null; // 多数の合駒がある比較は採点を保留する。
  const escapes = [];
  for (const defense of replies) {
    // 作図時は攻方玉がない。不正局面の応答を逃れと誤認しない。
    const result = solveTsume(applyUsiMove(early, defense.usi), { maxPly: 1, nodeLimit: 500, stopAtFirstMate: true, allowMissingAttackerKing: true });
    if (result.reason === "invalid-position") return null;
    if (result.status === "nomate") escapes.push(defense);
    else if (result.status !== "mate") return null;
  }
  if (!escapes.length) return null;
  const evidence = { move: last.usi, defenses: escapes.map(m => m.usi) };
  const [escape] = escapes;
  if (escapes.length !== 1 || escape.pieceType !== "king" || same(escape.to, last.to) ||
      isDrop(reply) || end.board.at(reply.from) || end.board.at(escape.to)) return evidence;
  // 元の遮り駒を戻せば利きが消え、遠駒を外せば本当に逃げられることを確かめる。
  if (end.board.hasPower(escape.to, Color.BLACK, { filled: reply.from, ignore: escape.from })) return evidence;
  for (const at of end.listAttackers(escape.to)) {
    const piece = end.board.at(at);
    if (piece.color !== Color.BLACK || gap(at, escape.to) < 2 || same(at, last.to) ||
        at.usi === pv.at(-3).slice(2, 4)) continue;
    const without = end.clone();
    without.board.remove(at);
    if (applyUsiMove(without, escape.usi)) {
      evidence.line = { from: at.usi, through: reply.from.usi, to: escape.to.usi };
    }
  }
  return evidence;
}

/**
 * 良問の特徴の点。problem は { board, hand }、pv は USI の本手順。
 * @returns { points: {玉方の誘導, 主題, 玉方の妙防, 収束, パズル性, 簡素, 緩み}, tags }
 */
export function prizeFeatures(problem, pv, options) {
  const points = { 玉方の誘導: 0, 主題: 0, 玉方の妙防: 0, 収束: 0, パズル性: 0, 簡素: 0, 緩み: 0 }, tags = [];
  const position = buildPosition(problem, options);
  if (!position || !pv?.length || pv.length < 5) return { points, tags };
  const initial = snapshot(position);
  const boardPieces = [...problem.board.values()].filter((piece) => piece !== "k" && piece !== "K").length;
  const ids = new Map();
  let nextId = 0, beforeFinish, lastReply, finish = null;
  let previousMajor, repeatedMajor = false;
  for (let file = 1; file <= 9; file += 1) for (let rank = 1; rank <= 9; rank += 1) {
    const piece = position.board.at(new Square(file, rank));
    if (!piece || piece.type === "king") continue;
    if (piece.color === Color.WHITE) ids.set(`${file},${rank}`, nextId++);
  }
  const defenderMoves = new Map(), blockers = new Set(), vacatedDefenderSquares = new Set();
  let reusedBlocker = false;
  const sacrificedMajors = [];
  let escapeBlock = false, swap = false, defense = false, plain = 0, working = 0;
  let pullMove = false, lineClearance = false, movingFinish = false;
  let uchifuzumeConstraint = false, majorNearSacCount = 0;
  const finale = [];
  for (let i = 0; i < pv.length; i += 1) {
    const move = position.createMoveByUSI(pv[i]);
    if (!move || !position.isValidMove(move)) return { points, tags };
    const reply = pv[i + 1] ? (() => { position.doMove(move); const next = position.createMoveByUSI(pv[i + 1]); const piece = next && !isDrop(next) ? position.board.at(next.from) : null; position.undoMove(move); return next ? { move: next, piece } : null; })() : null;
    if (i % 2 === 0) {
      const king = position.board.findKing(Color.WHITE);
      const piece = isDrop(move) ? move.pieceType : position.board.at(move.from)?.type;
      const empty = !position.board.at(move.to);
      if (i === pv.length - 3) beforeFinish = position.clone();
      if (preparesPawnDrop(position, pv[i + 2])) uchifuzumeConstraint = true;
      const sacrifice = Boolean(reply && empty && !isDrop(reply.move) && same(reply.move.to, move.to));
      // 打ち換え: 先に大駒を捨てた升に、後で小駒を打つ（大駒近接突撃連打は後で除外）
      if (isDrop(move) && MINOR.has(move.pieceType) && sacrificedMajors.some((entry) => same(entry.to, move.to) && i - entry.ply >= 2)) swap = true;
      const takenMajor = MAJOR.has(piece) && reply && same(reply.move.to, move.to) && gap(move.to, king) === 1;
      if (takenMajor && previousMajor?.type === piece && same(previousMajor.to, move.to)) repeatedMajor = true;
      previousMajor = takenMajor ? { type: piece, to: move.to } : null;
      if (sacrifice && MAJOR.has(piece)) {
        sacrificedMajors.push({ to: move.to, ply: i });
        if (gap(move.to, king) === 1) majorNearSacCount += 1;
      }
      // 退路封鎖: 玉の隣の升に捨て、玉以外の玉方の駒に取らせる
      if (sacrifice && reply.piece?.type !== "king" && gap(move.to, king) === 1) escapeBlock = true;
      // 邪魔駒消去で空いた升への進入
      if (vacatedDefenderSquares.has(key(move.to))) lineClearance = true;
      if (sacrifice && reply.piece?.type !== "king" && !isDrop(reply.move)) vacatedDefenderSquares.add(key(reply.move.from));
      let notPromoted = false;
      if (!isDrop(move) && !move.promote) { const promoted = move.withPromote?.(); notPromoted = Boolean(promoted && position.isValidMove(promoted)); }
      const lineDrop = isDrop(move) && LINE.has(move.pieceType) && gap(move.to, king) >= 2;
      let isPull = false;
      if (!isDrop(move)) {
        const beforeGap = gap(move.from, king), afterGap = gap(move.to, king);
        if (afterGap > beforeGap || (move.to.rank > move.from.rank && PULL_PIECES.has(piece))) { isPull = true; pullMove = true; }
      }
      position.doMove(move);
      if (i === pv.length - 1) {
        movingFinish = !isDrop(move);
        finish = finishEvidence(beforeFinish, position, pv, move, lastReply);
      }
      const after = position.board.findKing(Color.WHITE);
      const discovered = position.listAttackers(after).some((at) => position.board.at(at)?.color === Color.BLACK && !same(at, move.to));
      if (discovered) lineClearance = true;
      if (i < pv.length - 1) { if (sacrifice || discovered || lineDrop || notPromoted || isPull) working += 1; else plain += 1; }
      if (i >= pv.length - 3) finale.push(sacrifice || discovered);
    } else {
      // 妙防: 玉から離れた升への合駒（中合）か、盤上の駒を動かす合駒（移動合）。玉の隣に打つだけの合駒は数えない
      const king = position.board.findKing(Color.WHITE);
      const mover = isDrop(move) ? null : position.board.at(move.from);
      const block = !position.board.at(move.to) && mover?.type !== "king";
      if (block && (isDrop(move) ? gap(move.to, king) >= 2 : true)) defense = true;
      if (mover?.type !== "king") {
        const id = isDrop(move) ? nextId++ : ids.get(key(move.from)) ?? nextId++;
        if (!isDrop(move)) {
          ids.delete(key(move.from));
          defenderMoves.set(id, (defenderMoves.get(id) || 0) + 1);
          if (blockers.has(id)) reusedBlocker = true;
        }
        ids.set(key(move.to), id);
        if (block && position.checked) blockers.add(id);
      }
      lastReply = move;
      position.doMove(move);
      continue;
    }
    // 攻方の手で取られた玉方の駒は追わない
    ids.delete(key(move.to));
  }
  const multiMajorCrash = majorNearSacCount >= 2;
  if ([...defenderMoves.values()].some((count) => count >= 3)) { points.玉方の誘導 += 2; tags.push("玉方の駒の誘導"); }
  if (escapeBlock) { points.玉方の誘導 += 1; tags.push("退路封鎖"); }
  if (swap && !multiMajorCrash) { points.主題 += 2; tags.push("打ち換え"); }
  const final = snapshot(position), diff = [...initial].filter((cell) => !final.has(cell)).length + [...final].filter((cell) => !initial.has(cell)).length;
  // 短い手数・駒の少ない初形では、詰め上がりが初形に近いのは珍しくない（5手の作品の18%）ので、9手以上・盤上6枚以上に限る
  if (diff <= 2 && pv.length >= 9 && boardPieces >= 6) { points.主題 += 2; tags.push("原形復帰"); }
  if (uchifuzumeConstraint) { points.主題 += 2; tags.push("打歩詰打開"); }
  if (defense) { points.玉方の妙防 += 1; tags.push("玉方の妙防"); }
  if (reusedBlocker) { points.玉方の妙防 = 2; tags.push("合駒が再び動く"); }
  if (finale.some(Boolean)) { points.収束 += 1; tags.push("鮮やかな収束"); }
  if (movingFinish) { points.収束 += 2; tags.push("盤上駒で詰み"); }
  if (finish) {
    if (movingFinish || finish.line) points.収束 += 1;
    tags.push("伏線回収");
  }
  if (pullMove) { points.パズル性 += 2; tags.push("引き・離れ手"); }
  if (lineClearance) { points.パズル性 += 2; tags.push("ライン開通"); }
  // 退路封鎖は数えない（駒の少ない自動作成の作品に多く付き、古典より多くなったため）
  if ((points.主題 || [...defenderMoves.values()].some((count) => count >= 3) || points.玉方の妙防 || points.パズル性) && boardPieces <= 8) { points.簡素 += 1; tags.push("少ない駒で主題"); }
  if (plain + working >= 2 && plain / (plain + working) > 0.4) { points.緩み -= 1; tags.push("緩い手が多い"); }
  if (multiMajorCrash) { points.緩み -= 2; tags.push("大駒突撃連打"); }
  return { points, tags, finish, repeatedMajor };
}
