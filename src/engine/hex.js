export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]].map(([q, r]) => ({ q, r }));
export const key = ({ q, r }) => `${q},${r}`;
export const parseKey = (value) => { const [q, r] = value.split(',').map(Number); return { q, r }; };
export const add = (a, b) => ({ q: a.q + b.q, r: a.r + b.r });
export const same = (a, b) => !!a && !!b && a.q === b.q && a.r === b.r;
export const distance = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
export const inBounds = (board, c) => Number.isInteger(c?.q) && Number.isInteger(c?.r) && distance(c, board.center) <= board.radius;
export const neighbors = (board, c) => DIRS.map(d => add(c, d)).filter(n => inBounds(board, n));
export function allCells(board) {
  const cells = [];
  for (let q = board.center.q - board.radius; q <= board.center.q + board.radius; q++) {
    for (let r = board.center.r - board.radius; r <= board.center.r + board.radius; r++) {
      if (inBounds(board, { q, r })) cells.push({ q, r });
    }
  }
  return cells;
}
export const isEmpty = (board, c) => inBounds(board, c) && !board.cells[key(c)]?.base;
export const pressure = (board, c) => neighbors(board, c).filter(n => !isEmpty(board, n)).length;
export function isConnected(board) {
  const nodes = Object.keys(board.cells).filter(k => board.cells[k]?.base);
  if (!nodes.length) return true;
  const seen = new Set([nodes[0]]), queue = [nodes[0]];
  for (let i = 0; i < queue.length; i++) {
    for (const n of neighbors(board, parseKey(queue[i]))) {
      const k = key(n);
      if (board.cells[k]?.base && !seen.has(k)) { seen.add(k); queue.push(k); }
    }
  }
  return seen.size === nodes.length;
}
