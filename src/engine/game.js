import { DIRS, key, same, add, distance, neighbors, allCells, inBounds, isEmpty, pressure, isConnected } from './hex.js';
import { DEFAULT_CONFIG, ABILITIES } from './config.js';

const requireRule = (ok, message) => { if (!ok) throw new Error(message); };
export const isPiece = base => base && Number.isInteger(base.owner);
export function pieces(state) { return Object.values(state.board.cells).flatMap(c => [c.base, c.rider]).filter(isPiece); }
export const kingOf = (state, owner) => pieces(state).find(p => p.owner === owner && p.kind === 'king');
export const enclosed = (board, king) => neighbors(board, king.coord).every(c => !isEmpty(board, c));
export function availableBells(state) {
  return pieces(state).filter(p =>
    p.kind === 'bell' && p.owner === state.turn && state.turnCount < p.expireAt &&
    !state.board.cells[key(p.coord)].rider && !(state.usedBellIds ?? []).includes(p.id)
  );
}
export const mirrorDestination = (center, from) => ({ q: 2 * center.q - from.q, r: 2 * center.r - from.r });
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
  const state = {
    config, board: { radius: config.radius, center: config.center, cells: {} }, players: [],
    turn, turnCount: 1, mainActionUsed: false, usedBellIds: [], turnEvents: [],
    phase: 'playing', winner: null, nextId: 1, history: [],
  };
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
function startNextTurn(state) {
  state.turn = 1 - state.turn;
  state.turnCount++;
  state.mainActionUsed = false;
  state.usedBellIds = [];
  state.turnEvents = [];

  for (const p of pieces(state)) {
    if (p.kind === 'blade' && (state.config.cooldownTick === 'every-turn' || p.owner === state.turn)) {
      p.cooling = Math.max(0, (p.cooling || 0) - 1);
    }
    if (p.kind !== 'bell' || !(p.expireAt <= state.turnCount)) continue;
    const at = key(p.coord);
    const cell = state.board.cells[at];
    if (cell.rider) {
      state.turnEvents.push({ kind: 'bell-delayed', at: p.coord });
      continue;
    }
    delete state.board.cells[at];
    if (isConnected(state.board)) {
      state.turnEvents.push({ kind: 'bell-retired', at: p.coord });
    } else {
      state.board.cells[at] = { base: { id: p.id, kind: 'terrain', coord: p.coord }, rider: null };
      state.turnEvents.push({ kind: 'bell-petrified', at: p.coord });
    }
  }
  draw(state, state.turn, state.config.drawPerTurn);
}
export function patchPoints(board, vacated) {
  const points = allCells(board).filter(c => {
    if (!isEmpty(board, c)) return false;
    const probe = structuredClone(board);
    probe.cells[key(c)] = { base: { kind: 'taihua' }, rider: null };
    return isConnected(probe);
  });
  const first = points.findIndex(c => same(c, vacated));
  if (first > 0) points.unshift(...points.splice(first, 1));
  return points;
}
// Transactional reducer: never mutates the input. An unresolved patch also consumes nothing.
export function applyAction(state, action) {
  try { return execute(state, action); }
  catch (error) { return { ok: false, error: error.message }; }
}
function execute(state, action) {
  requireRule(state.phase === 'playing', '对局已经结束');
  requireRule(['deploy', 'move', 'skill', 'pass', 'resign', 'endTurn'].includes(action.kind), '未知动作');
  const next = structuredClone(state), board = next.board, player = next.players[next.turn];
  const extraMove = action.bellId !== undefined;
  if (extraMove) {
    requireRule(action.kind === 'move' && availableBells(next).some(bell => bell.id === action.bellId), '没有可用的丧钟额外移动');
  } else if (action.kind === 'endTurn') {
    requireRule(next.mainActionUsed, '请先完成本回合的正常动作');
  } else if (action.kind !== 'resign') {
    requireRule(!next.mainActionUsed, '本回合的正常动作已用完');
  }
  let patchIndex = 0;
  function connectivity(vacated, allowPatch = true) {
    if (isConnected(board)) return;
    requireRule(allowPatch && player.hand.includes('taihua'), '操作会使地图断开，无法执行');
    const choices = patchPoints(board, vacated).map(at => {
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
      if (kind === 'bell') base.expireAt = next.turnCount + 5;
      board.cells[key(action.to)] = { base, rider: null };
      player.hand.splice(action.handIndex, 1);
    } else if (action.kind === 'move' || action.kind === 'skill') {
      const p = pieces(next).find(p => p.id === action.pieceId);
      requireRule(p && p.owner === next.turn, '请选择当前玩家的棋子');
      const source = board.cells[key(p.coord)];
      requireRule(p.layer === 'rider' || !source.rider, '底层棋子被教授压住');
      requireRule(ABILITIES[p.kind]?.includes(action.kind), '该棋子没有此动作');
      if (action.kind === 'move') {
        requireRule(distance(p.coord, action.to) === 1 && isEmpty(board, action.to), '只能移动到相邻空格');
        const from = p.coord;
        remove(board, p); place(board, p, action.to); connectivity(from);
      } else if (p.kind === 'ghost' || p.kind === 'crescent') {
        const path = action.path;
        requireRule(Array.isArray(path) && path.length >= 2 && same(path[0], p.coord), '路径必须包含起点和落点');
        requireRule(p.kind !== 'crescent' || path.length <= 4, '新月最多滚动三步');
        requireRule(path.length <= allCells(board).length + 1, '路径过长');
        requireRule(p.kind !== 'ghost' || (!p.locked && pressure(board, p.coord) < 4), '幽灵已被锁死');
        for (const to of path.slice(1)) {
          requireRule(distance(p.coord, to) === 1 && isEmpty(board, to), '路径每一步都必须是相邻空格');
          const from = p.coord;
          if (p.kind === 'ghost') {
            const supported = neighbors(board, from).some(at => distance(at, to) === 1 && !isEmpty(board, at));
            requireRule(supported, '幽灵每一步都要绕着同一个相邻棋子或地形滚动');
            requireRule(pressure(board, to) < 4, '幽灵不能进入或经过坑');
          }
          remove(board, p); place(board, p, to); connectivity(from);
          requireRule(p.kind !== 'ghost' || pressure(board, to) < 4, '幽灵不能进入坑内');
        }
      } else if (p.kind === 'professor') {
        const to = action.mountTo, target = board.cells[key(to)];
        requireRule(distance(p.coord, to) === 1 && target?.base && !target.rider && target.base.kind !== 'professor', '教授只能压到相邻、未有上层且非教授的占据格');
        requireRule(next.config.professorCanMountKing || target.base.kind !== 'king', '当前配置禁止压住国王');
        const from = p.coord;
        remove(board, p); place(board, p, to, 'rider'); connectivity(from);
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
        const vacated = segment[0].coord;
        for (const piece of segment) remove(board, piece);
        for (const piece of segment) place(board, piece, add(piece.coord, d));
        connectivity(vacated);
      } else if (p.kind === 'blade') {
        requireRule(!p.cooling, '利刃归鞘中，只能移动');
        const to = action.killAt, cell = board.cells[key(to)];
        requireRule(distance(p.coord, to) === 1 && isPiece(cell?.base) && cell.base.kind !== 'king', '只能斩杀相邻的非国王棋子');
        const rider = cell.rider;
        delete board.cells[key(to)];
        if (rider) place(board, rider, to);
        p.cooling = 2; connectivity(to, next.config.bladeCanPatch);
      } else if (p.kind === 'mirror') {
        const from = action.mirrorFrom;
        requireRule(inBounds(board, from) && distance(p.coord, from) === 1, '请选择银镜相邻格的棋子');
        const sourceCell = board.cells[key(from)];
        const moving = sourceCell?.base;
        requireRule(isPiece(moving) && !sourceCell.rider, '银镜只能搬移未被压住的底层棋子');
        const to = mirrorDestination(p.coord, from);
        requireRule(inBounds(board, to), '银镜对面的格子在棋盘外');
        const targetCell = board.cells[key(to)];
        if (!isEmpty(board, to)) {
          requireRule(moving.kind === 'professor' && isPiece(targetCell?.base) &&
            targetCell.base.kind !== 'professor' && !targetCell.rider, '银镜对面的格子无法放置这枚棋子');
          requireRule(next.config.professorCanMountKing || targetCell.base.kind !== 'king', '当前配置禁止压住国王');
        }
        remove(board, moving);
        place(board, moving, to, targetCell?.base ? 'rider' : 'base');
        connectivity(from);
      }
    }
  } catch (error) {
    if (error.patch) return { ok: false, needsPatch: error.patch, error: error.message };
    throw error;
  }
  requireRule(isConnected(board), '连通性不变式被破坏');
  requireRule((action.patches?.length ?? 0) === patchIndex, '包含多余的补位决议');
  if (next.config.ghostLockPermanent) for (const p of pieces(next)) if (p.kind === 'ghost' && pressure(board, p.coord) >= 4) p.locked = true;
  const actor = next.turn, foe = 1 - actor;
  if (action.kind === 'resign') { next.phase = 'ended'; next.winner = foe; }
  else if (enclosed(board, kingOf(next, foe))) { next.phase = 'ended'; next.winner = actor; }
  else if (enclosed(board, kingOf(next, actor))) { next.phase = 'ended'; next.winner = foe; }
  const deployedKind = action.kind === 'deploy' ? state.players[actor].hand[action.handIndex] : undefined;
  next.history.push({ turn: next.turnCount, player: actor, action: structuredClone(action), deployedKind });
  if (extraMove) {
    (next.usedBellIds ??= []).push(action.bellId);
  } else {
    next.mainActionUsed = true;
  }
  if (next.phase === 'playing' && next.mainActionUsed &&
      (action.kind === 'pass' || action.kind === 'endTurn' || !availableBells(next).length)) {
    startNextTurn(next);
  }
  return { ok: true, state: next };
}
// Safe view boundary for a future server; never send the internal state to an opponent.
export function playerView(state, viewer) {
  const view = structuredClone(state);
  view.players = state.players.map((p, owner) => ({ handCount: p.hand.length, deckCount: p.deck.length, ...(owner === viewer ? { hand: [...p.hand] } : {}) }));
  view.history = state.history.map(({ turn, player, action, deployedKind }) => ({
    turn, player, kind: action.kind, deployedKind, patchCount: action.patches?.length ?? 0,
  }));
  return view;
}
