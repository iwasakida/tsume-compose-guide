import { problemFromSfen } from "./lib/tsume-compose.mjs";

const names = {
  K: "玉", R: "飛", B: "角", G: "金", S: "銀", N: "桂", L: "香", P: "歩",
  "+R": "龍", "+B": "馬", "+S": "全", "+N": "圭", "+L": "杏", "+P": "と",
};

export function diagram(sfen) {
  const { board, hand } = problemFromSfen(sfen);
  const lines = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="364" height="376" viewBox="0 0 364 376" font-family="sans-serif" text-anchor="middle" fill="#322718">',
    '<rect width="364" height="376" rx="10" fill="#fff9ed"/>',
    '<rect x="14" y="32" width="306" height="306" fill="#f7dba4"/>',
  ];
  for (let i = 0; i <= 9; i++) {
    lines.push(`<path d="M14 ${32+i*34}h306 M${14+i*34} 32v306" stroke="#73583a"/>`);
    if (i < 9) lines.push(`<text x="${31+i*34}" y="23">${9-i}</text><text x="341" y="${55+i*34}">${"一二三四五六七八九"[i]}</text>`);
  }
  for (const [square, piece] of board) {
    const [file, rank] = square.split(",").map(Number);
    const code = piece.toUpperCase();
    lines.push(`<g transform="translate(${31+(9-file)*34} ${49+(rank-1)*34}) rotate(${piece === code ? 0 : 180})"><path d="M0 -15L12 -11L14 14H-14L-12 -11Z" fill="#ffefc8" stroke="#7c5628"/><text y="9" font-size="21" font-weight="bold">${names[code]}</text></g>`);
  }
  const pieces = [...new Set(hand)].map(p => {
    const count = hand.filter(v => v === p).length;
    return names[p.toUpperCase()] + (count > 1 ? count : "");
  });
  lines.push(`<text x="167" y="364" font-size="17">攻方の持駒　${pieces.join(" ") || "なし"}</text></svg>`);
  return lines.join("\n") + "\n";
}
