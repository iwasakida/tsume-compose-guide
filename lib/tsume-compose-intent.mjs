// 作意が確定した後の比較専用。未探索の手を不詰とみなさない。
import { Color } from "tsshogi";
import { attackerChecks, defenderReplies, isDrop, sameSquare } from "./tsume-compose.mjs";
import { applyUsiMove } from "./tsume-solver.mjs";

const king = p => p.board.findKing(Color.WHITE);
const ray = (k, to) => [Math.sign(to.file - k.file), Math.sign(to.rank - k.rank)].join(",");
const lineDrop = m => isDrop(m) && ["rook", "bishop", "lance"].includes(m.pieceType);

// 作意で空けた升を使う。他の受けなら、その升の駒を動かす別の１手詰しかない。
function twoRoles(states, moves, search) {
  for (let i = moves.length - 3; i >= 2; i -= 2) {
    const m = moves[i];
    if (isDrop(m) || !moves.slice(i + 2).some((later, j) => j % 2 === 0 && sameSquare(later.to, m.from))) continue;
    for (const reply of defenderReplies(states[i - 1]).slice(0, 8)) {
      if (reply.usi === moves[i - 1].usi || sameSquare(reply.to, m.from)) continue;
      const other = applyUsiMove(states[i - 1], reply.usi);
      if (!other) continue;
      const mates = search.matingMoves(other, 1);
      if (mates.length === 1 && !isDrop(mates[0]) && sameSquare(mates[0].from, m.from) && mates[0].usi !== m.usi)
        return { kind: "two-roles", ply: i + 1, move: m.usi, variation: [reply.usi, mates[0].usi], square: m.usi.slice(0, 2) };
    }
  }
}

// 同じ王手を４手早める。玉・王手駒・取りの条件が一致し、実際に消えた受けだけを比較。
function preparation(states, moves, search) {
  for (let j = moves.length - 1; j >= Math.max(4, moves.length - 5); j -= 2) {
    const m = moves[j], refutations = [];
    for (const i of [j - 4, j - 2]) {
      const before = states[i];
      if (!sameSquare(king(before), king(states[j])) || moves[i].usi === m.usi) continue;
      if (!isDrop(m) && moves.slice(i, j).some(t => sameSquare(t.to, m.from))) continue;
      const early = before.createMoveByUSI(m.usi);
      if (!early || early.pieceType !== m.pieceType || early.capturedPieceType !== m.capturedPieceType) continue;
      if (isDrop(early) && early.pieceType === "pawn" && before.isPawnDropMate(early)) continue;
      const trial = applyUsiMove(before, m.usi);
      if (!trial?.checked) continue;
      // 最初の準備だけで１つ目の受けが消えることを確認する。
      if (refutations.length && applyUsiMove(trial, refutations[0].reply)) return null;
      for (const r of defenderReplies(trial).slice(0, 8)) {
        if (isDrop(r) || applyUsiMove(states[j + 1], r.usi)) continue;
        const next = applyUsiMove(trial, r.usi);
        if (next && search.attack(next, moves.length - i - 2) === Infinity) {
          refutations.push({ ply: i + 1, reply: r.usi, from: r.usi.slice(0, 2), to: r.usi.slice(2, 4) });
          break;
        }
      }
      if (!refutations.length) break;
    }
    if (refutations[0]?.ply === j - 3) {
      const twice = refutations.length === 2 && refutations[0].reply !== refutations[1].reply;
      // 同じ受けが直前まで残る場合、４手前の準備の効用は未証明。
      const moved = moves[j - 3];
      const diverted = !isDrop(moved) && moved.pieceType !== "king" && moved.usi.slice(0, 2) === refutations[0].from;
      if (diverted || twice)
        return { kind: twice ? "two-stage" : "preparation", ply: j + 1, move: m.usi, refutations };
    }
  }
}

// 同じ駒の別の王手。作意と共通の受けの後に続く王手があるのに詰まない、
// または離して打つと合駒の種類で成否が分かれる場合に限る。
function choice(states, moves, search) {
  for (let i = moves.length - 3; i >= Math.max(0, moves.length - 7); i -= 2) {
    const main = moves[i], pos = states[i], k = king(pos), depth = moves.length - i - 2;
    if (i === 0 && !lineDrop(main)) continue;
    const alternatives = attackerChecks(pos).filter(m => m.usi !== main.usi &&
      (isDrop(main) ? isDrop(m) && m.pieceType === main.pieceType && (!lineDrop(main) || ray(k, m.to) === ray(k, main.to))
        : !isDrop(m) && sameSquare(m.from, main.from)));
    for (const alt of alternatives.slice(0, 4)) {
      const trial = applyUsiMove(pos, alt.usi);
      const base = { ply: i + 1, move: main.usi, alternative: alt.usi };
      if (lineDrop(main)) {
        const wins = new Map(), escapes = new Map();
        for (const r of defenderReplies(trial).filter(isDrop).slice(0, 14)) {
          if (applyUsiMove(states[i + 1], r.usi)) continue;
          const next = applyUsiMove(trial, r.usi);
          if (!next) continue;
          const square = r.usi.slice(2);
          const limit = Math.max(3, depth);
          (search.attack(next, limit) === Infinity ? escapes : wins).set(square, r.usi);
          if (wins.has(square) && escapes.has(square))
            return { ...base, kind: "interposition", reply: escapes.get(square), losingReply: wins.get(square), depth: limit };
        }
      }
      if (i === 0) continue;
      const reply = moves[i + 1], next = applyUsiMove(trial, reply.usi);
      if (!next || (isDrop(reply) && search.useless(trial, reply, depth + 1))) continue;
      // 別打をただ取られる場合や、王手が続かない紛れを数えない。
      if (sameSquare(reply.to, alt.to)) continue;
      if (moves[i + 2].usi.startsWith("P*") && !attackerChecks(next).some(m => m.usi === moves[i + 2].usi)) continue;
      const follow = applyUsiMove(next, moves[i + 2].usi);
      if (!follow?.checked) continue;
      if (search.attack(next, depth) !== Infinity) continue;
      for (const escape of defenderReplies(follow)) {
        if (isDrop(escape) || applyUsiMove(states[i + 3], escape.usi)) continue;
        const after = applyUsiMove(follow, escape.usi);
        if (after && (depth === 1 || search.attack(after, depth - 2) === Infinity))
          return { ...base, kind: "choice", reply: reply.usi, follow: moves[i + 2].usi, escape: escape.usi, depth };
      }
    }
  }
}

export function intentEvidence(position, moves, search) {
  if (moves.length < 5) return null;
  const states = [position.clone()];
  for (const move of moves) {
    const next = applyUsiMove(states.at(-1), move.usi);
    if (!next) return null;
    states.push(next);
  }
  return twoRoles(states, moves, search) || preparation(states, moves, search) || choice(states, moves, search) || null;
}
