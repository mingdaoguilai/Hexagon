import { DIRS, key, same, add, distance, neighbors, allCells, inBounds, isEmpty, pressure, isConnected } from './hex.js';
import { DEFAULT_CONFIG, ABILITIES } from './config.js';

const requireRule = (ok, message) => { if (!ok) throw new Error(message); };
export const isPiece = base => base && Number.isInteger(base.owner);
export function pieces(state) { return Object.values(state.board.cells).flatMap(c => [c.base, c.rider]).filter(isPiece); }
export const kingOf = (state, owner) => pieces(state).find(p => p.owner === owner && p.kind === 'king');
export const enclosed = (board, king) => neighbors(board, king.coord).every(c => !isEmpty(board, c));
export function seededRandom(seed = 1) {
  let value = seed >>> 0;
  return () => { value = (Math.imul(1664525, value) + 1013904223) >>> 0; return value / 4294967296; };
}
function shuffle(cards, rng) {
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  return cards;
}
function draw(state, owner, count) {
  const p = state.players[owner];
  while (count-- > 0 && p.deck.length && p.hand.length < state.config.handLimit) p.hand.push(p.deck.pop());
}
export function createGame(options = {}, rng = Math.random) {
  const config = { ...structuredClone(DEFAULT_CONFIG), ...options, deck: { ...DEFAULT_CONFIG.deck, ...options.deck } };
  requireRule(Number.isInteger(config.radius) && config.radius >= 4 && config.radius <= 6, '棋盘半径须为 4–6');
  requireRule([0, 1].includes(options.firstPlayer ?? 0), '无效的先手');
  const turn = options.firstPlayer ?? (rng() < 0.5 ? 0 : 1);
  const state = { config, board: { radius: config.radius, center: config.center, cells: {} }, players: [], turn, turnCount: 1, phase: 'playing', winner: null, nextId: 1, history: [] };
  for (let q = 0; q <= 4; q++) {
    const coord = { q, r: 0 };
    requireRule(inBounds(state.board, coord), '初始五格必须在棋盘内');
    state.board.cells[key(coord)] = { base: q === 0 || q === 4 ? { id: `king-${q === 0 ? 0 : 1}`, kind: 'king', owner: q === 0 ? 0 : 1, coord, layer: 'base' } : { id: `terrain-${q}`, kind: 'terrain', coord }, rider: null };
  }
  for (let owner = 0; owner < 2; owner++) {
    const deck = shuffle(Object.entries(config.deck).flatMap(([kind, n]) => Array(n).fill(kind)), rng);
    state.players.push({ hand: [], deck });
    draw(state, owner, config.initialHand + (owner === turn ? 0 : config.secondPlayerBonus));
  }
  if (config.drawOnFirstTurn) draw(state, turn, config.drawPerTurn);
  return state;
}
function remove(board, piece) {
  const cell = board.cells[key(piece.coord)];
  if (piece.layer === 'rider') cell.rider = null;
  else delete board.cells[key(piece.coord)];
}
function place(board, piece, coord, layer = 'base') {
  piece.coord = { ...coord }; piece.layer = layer;
  if (layer === 'rider') board.cells[key(coord)].rider = piece;
  else board.cells[key(coord)] = { base: piece, rider: null };
}
export function patchPoints(board) {
  return allCells(board).filter(c => {
    if (!isEmpty(board, c)) return false;
    const probe = structuredClone(board);
    probe.cells[key(c)] = { base: { kind: 'taihua' }, rider: null };
    return isConnected(probe);
  });
}
// Transactional reducer: never mutates the input. An unresolved patch also consumes nothing.
export function applyAction(state, action) {
  try { return execute(state, action); }
  catch (error) { return { ok: false, error: error.message }; }
}
function execute(state, action) {
  requireRule(state.phase === 'playing', '对局已经结束');
  const next = structuredClone(state), board = next.board, player = next.players[next.turn];
  let patchIndex = 0;
  function connectivity(allowPatch = true) {
    if (isConnected(board)) return;
    requireRule(allowPatch && player.hand.includes('taihua'), '操作会使地图断开，无法执行');
    const choices = patchPoints(board).map(at => {
      const probe = structuredClone(board);
      probe.cells[key(at)] = { base: { kind: 'taihua' }, rider: null };
      return { at, selfEnclosed: enclosed(probe, kingOf(next, next.turn)) };
    });
    requireRule(choices.length, '没有可恢复连通的太华补位点');
    const selected = action.patches?.[patchIndex];
    if (!selected) throw Object.assign(new Error('需要选择太华补位点'), { patch: { choices, index: patchIndex } });
    requireRule(choices.some(c => same(c.at, selected)), '无效的太华补位点');
    player.hand.splice(player.hand.indexOf('taihua'), 1);
    board.cells[key(selected)] = { base: { id: `taihua-${next.nextId++}`, kind: 'taihua', coord: { ...selected } }, rider: null };
    patchIndex++;
  }
  try {
    if (action.kind === 'deploy') {
      requireRule(Number.isInteger(action.handIndex) && player.hand[action.handIndex], '请选择有效手牌');
      const kind = player.hand[action.handIndex];
      requireRule(isEmpty(board, action.to), '部署目标必须是棋盘内空格');
      requireRule(neighbors(board, action.to).some(c => {
        const cell = board.cells[key(c)];
        return [cell?.base, cell?.rider].some(p => isPiece(p) && p.owner === next.turn);
      }), '部署必须与己方棋子共边');
      requireRule(kind !== 'ghost' || pressure(board, action.to) < 4, '幽灵不能部署到坑内');
      const base = { id: `piece-${next.nextId++}`, kind, coord: { ...action.to } };
      if (kind !== 'taihua') Object.assign(base, { owner: next.turn, layer: 'base', cooling: 0 });
      board.cells[key(action.to)] = { base, rider: null };
      player.hand.splice(action.handIndex, 1);
    } else if (action.kind !== 'pass' && action.kind !== 'resign') {
      const p = pieces(next).find(p => p.id === action.pieceId);
      requireRule(p && p.owner === next.turn, '请选择当前玩家的棋子');
      const source = board.cells[key(p.coord)];
      requireRule(p.layer === 'rider' || !source.rider, '底层棋子被教授压住');
      requireRule(ABILITIES[p.kind]?.includes(action.kind), '该棋子没有此动作');
      if (action.kind === 'move') {
        requireRule(distance(p.coord, action.to) === 1 && isEmpty(board, action.to), '只能移动到相邻空格');
        remove(board, p); place(board, p, action.to); connectivity();
      } else if (p.kind === 'ghost' || p.kind === 'crescent') {
        const path = action.path;
        requireRule(Array.isArray(path) && path.length >= 2 && same(path[0], p.coord), '路径必须包含起点和落点');
        requireRule(p.kind !== 'crescent' || path.length <= 4, '新月最多滚动三步');
        requireRule(path.length <= allCells(board).length + 1, '路径过长');
        requireRule(p.kind !== 'ghost' || (!p.locked && pressure(board, p.coord) < 4), '幽灵已被锁死');
        for (const to of path.slice(1)) {
          requireRule(distance(p.coord, to) === 1 && isEmpty(board, to), '路径每一步都必须是相邻空格');
          remove(board, p); place(board, p, to); connectivity();
          requireRule(p.kind !== 'ghost' || pressure(board, to) < 4, '幽灵不能进入坑内');
        }
      } else if (p.kind === 'professor') {
        const to = action.mountTo, target = board.cells[key(to)];
        requireRule(distance(p.coord, to) === 1 && target?.base && !target.rider && target.base.kind !== 'professor', '教授只能压到相邻、未有上层且非教授的占据格');
        requireRule(next.config.professorCanMountKing || target.base.kind !== 'king', '当前配置禁止压住国王');
        remove(board, p); place(board, p, to, 'rider'); connectivity();
      } else if (p.kind === 'dragon') {
        const d = action.pushDir;
        requireRule(DIRS.some(dir => same(dir, d)), '推动方向无效');
        const segment = []; let at = add(p.coord, d);
        while (inBounds(board, at)) {
          const cell = board.cells[key(at)];
          if (!isPiece(cell?.base) || cell.rider) break;
          segment.push(cell.base); at = add(at, d);
        }
        requireRule(segment.length && isEmpty(board, at), '连续串末端必须有一个棋盘内空格');
        for (const piece of segment) remove(board, piece);
        for (const piece of segment) place(board, piece, add(piece.coord, d));
        connectivity();
      } else if (p.kind === 'blade') {
        requireRule(!p.cooling, '利刃归鞘中，只能移动');
        const to = action.killAt, cell = board.cells[key(to)];
        requireRule(distance(p.coord, to) === 1 && isPiece(cell?.base) && cell.base.kind !== 'king', '只能斩杀相邻的非国王棋子');
        const rider = cell.rider;
        delete board.cells[key(to)];
        if (rider) place(board, rider, to);
        p.cooling = 2; connectivity(next.config.bladeCanPatch);
      }
    }
  } catch (error) {
    if (error.patch) return { ok: false, needsPatch: error.patch, error: error.message };
    throw error;
  }
  requireRule(['deploy', 'move', 'skill', 'pass', 'resign'].includes(action.kind), '未知动作');
  requireRule(isConnected(board), '连通性不变式被破坏');
  requireRule((action.patches?.length ?? 0) === patchIndex, '包含多余的补位决议');
  if (next.config.ghostLockPermanent) for (const p of pieces(next)) if (p.kind === 'ghost' && pressure(board, p.coord) >= 4) p.locked = true;
  const actor = next.turn, foe = 1 - actor;
  if (action.kind === 'resign') { next.phase = 'ended'; next.winner = foe; }
  else if (enclosed(board, kingOf(next, foe))) { next.phase = 'ended'; next.winner = actor; }
  else if (enclosed(board, kingOf(next, actor))) { next.phase = 'ended'; next.winner = foe; }
  next.history.push({ turn: next.turnCount, player: actor, action: structuredClone(action) });
  if (next.phase !== 'ended') {
    next.turn = foe; next.turnCount++;
    for (const p of pieces(next)) if (p.kind === 'blade' && (next.config.cooldownTick === 'every-turn' || p.owner === foe)) p.cooling = Math.max(0, (p.cooling || 0) - 1);
    draw(next, foe, next.config.drawPerTurn);
  }
  return { ok: true, state: next };
}
// Safe view boundary for a future server; never send the internal state to an opponent.
export function playerView(state, viewer) {
  const view = structuredClone(state);
  view.players = state.players.map((p, owner) => ({ handCount: p.hand.length, deckCount: p.deck.length, ...(owner === viewer ? { hand: [...p.hand] } : {}) }));
  view.history = state.history.map(({ turn, player, action }) => ({ turn, player, kind: action.kind }));
  return view;
}
