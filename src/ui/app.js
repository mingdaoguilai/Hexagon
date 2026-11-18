import { createGame, applyAction, pieces, kingOf } from '../engine/game.js';
import { suggestions } from '../engine/actions.js';
import { NAMES, SYMBOLS, ABILITIES, DESCRIPTIONS } from '../engine/config.js';
import { allCells, key, same, neighbors, pressure } from '../engine/hex.js';

const $ = id => document.getElementById(id);
let state, selection = null, mode = 'move', hints = [], revealed = false, pendingAction = null;
const playerName = owner => owner === 0 ? '青方' : '珊瑚方';
const svgNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, text) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function newGame() {
  state = createGame({ radius: Number($('radius').value) });
  selection = null; mode = 'move'; revealed = false; hints = []; pendingAction = null;
  if ($('patch-dialog').open) $('patch-dialog').close();
  render(); handoff();
}
function handoff() {
  revealed = false; render();
  $('handoff-title').textContent = `${playerName(state.turn)}，轮到你了`;
  if (!$('handoff').open) $('handoff').showModal();
}
function select(next) {
  if (!revealed || state.phase === 'ended') return;
  selection = next;
  if (next?.pieceId) {
    const p = pieces(state).find(p => p.id === next.pieceId);
    mode = ABILITIES[p.kind].includes('move') ? 'move' : 'skill';
  }
  render();
}
function render() {
  hints = revealed ? suggestions(state, selection, mode) : [];
  $('turn-badge').textContent = playerName(state.turn); $('turn-badge').className = `badge owner-${state.turn}`;
  $('turn-count').textContent = `第 ${state.turnCount} 回合`;
  $('turn-title').textContent = state.phase === 'ended' ? `${playerName(state.winner)}赢得围猎` : '你的下一步？';
  $('status').textContent = state.phase === 'ended' ? '对局结束。可以重新开局再来一盘。' : selection ? `已标出 ${hints.length} 个可选落点，点击棋盘执行。` : '从手牌部署新棋子，或选择场上的己方棋子。';
  renderBoard(); renderHand(); renderDetail();
  $('kings').replaceChildren(...[0, 1].map(owner => {
    const king = kingOf(state, owner), ns = neighbors(state.board, king.coord), count = pressure(state.board, king.coord);
    const el = document.createElement('div'); el.className = `king-meter owner-${owner}`;
    el.textContent = `${playerName(owner)}国王  ${count} / ${ns.length} 邻格占据${state.board.cells[key(king.coord)].rider ? ' · 被压制' : ''}`;
    return el;
  }));
  $('pass').disabled = $('resign').disabled = !revealed || state.phase === 'ended';
  $('log-count').textContent = `(${state.history.length})`;
  $('history').replaceChildren(...state.history.slice(-20).reverse().map(entry => {
    const el = document.createElement('li');
    el.textContent = `#${entry.turn} ${playerName(entry.player)} · ${{ deploy: '部署', move: '移动', skill: '技能', pass: 'Pass', resign: '认输' }[entry.action.kind]}${entry.action.patches?.length ? ' + 太华补位' : ''}`;
    return el;
  }));
}
function renderBoard() {
  const board = $('board'); board.replaceChildren();
  const s = 33, extent = (state.board.radius + 1) * Math.sqrt(3) * s;
  board.setAttribute('viewBox', `${-extent} ${-extent} ${extent * 2} ${extent * 2}`);
  for (const coord of allCells(state.board)) {
    const x = 1.5 * s * (coord.q - state.board.center.q), y = Math.sqrt(3) * s * (coord.r - state.board.center.r + (coord.q - state.board.center.q) / 2);
    const cell = state.board.cells[key(coord)], base = cell?.base, rider = cell?.rider;
    const hint = hints.find(h => same(h.at, coord));
    const selected = selection?.pieceId && [base, rider].some(p => p?.id === selection.pieceId);
    const g = svg('g', { transform: `translate(${x},${y})`, class: `cell ${base ? 'occupied' : ''} ${hint ? hint.patch ? 'patch-cell' : 'legal-cell' : ''} ${selected ? 'selected' : ''}`, role: 'button', tabindex: revealed ? '0' : '-1', 'aria-label': `${coord.q},${coord.r} ${base ? NAMES[base.kind] : '空格'}${rider ? ' 上层教授' : ''}${hint ? ' 可执行动作' : ''}` });
    const points = Array.from({ length: 6 }, (_, i) => { const a = Math.PI * i / 3; return `${Math.cos(a) * (s - 2)},${Math.sin(a) * (s - 2)}`; }).join(' ');
    g.append(svg('polygon', { points }));
    if (base) {
      const owner = base.owner === undefined ? 'terrain' : `owner-${base.owner}`;
      g.append(svg('circle', { r: 23, class: `token ${owner}` }));
      g.append(svg('text', { y: 7, class: 'piece-label' }, SYMBOLS[base.kind]));
      if (base.kind === 'ghost') g.append(svg('text', { y: 23, class: 'tiny' }, `${pressure(state.board, coord)}/4${pressure(state.board, coord) >= 4 || base.locked ? ' 锁' : ''}`));
      if (base.cooling) g.append(svg('text', { y: 23, class: 'tiny' }, '归鞘'));
      if (rider) { g.append(svg('circle', { cx: 17, cy: -17, r: 13, class: `token owner-${rider.owner}` })); g.append(svg('text', { x: 17, y: -12, class: 'rider-label' }, '教')); }
    } else if (hint) g.append(svg('circle', { r: 5, class: 'target' }));
    g.append(svg('title', {}, `${coord.q},${coord.r}${base ? ` ${NAMES[base.kind]}` : ''}`));
    const activate = () => {
      if (!revealed || state.phase === 'ended') return;
      if (hint) { submit(hint.action); return; }
      const p = rider?.owner === state.turn ? rider : base;
      if (p?.owner === state.turn) select({ pieceId: p.id });
      else { selection = null; render(); }
    };
    g.addEventListener('click', activate);
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
    board.append(g);
  }
}
function renderHand() {
  $('hand').replaceChildren();
  $('deck-count').textContent = `棋盒 ${state.players[state.turn].deck.length} · 对手手牌 ${state.players[1 - state.turn].hand.length}`;
  if (!revealed || state.phase === 'ended') { $('hand').textContent = '手牌已收起'; return; }
  state.players[state.turn].hand.forEach((kind, handIndex) => {
    const button = document.createElement('button'); button.className = `card ${selection?.handIndex === handIndex ? 'active' : ''}`;
    const mark = document.createElement('strong'); mark.textContent = SYMBOLS[kind];
    const name = document.createElement('span'); name.textContent = NAMES[kind];
    button.append(mark, name); button.title = DESCRIPTIONS[kind]; button.setAttribute('aria-pressed', String(selection?.handIndex === handIndex));
    button.addEventListener('click', () => select({ handIndex })); $('hand').append(button);
  });
}
function renderDetail() {
  const p = selection?.pieceId ? pieces(state).find(p => p.id === selection.pieceId) : null;
  const kind = p?.kind ?? state.players[state.turn].hand[selection?.handIndex];
  $('selection-detail').textContent = kind ? `${NAMES[kind]} · ${DESCRIPTIONS[kind]}` : '保持连通，利用每一格空间。';
  $('modes').replaceChildren();
  if (p) for (const ability of ABILITIES[p.kind]) {
    const button = document.createElement('button'); button.textContent = ability === 'move' ? '移动' : '技能';
    button.className = ability === mode ? 'active' : 'quiet';
    button.onclick = () => { mode = ability; render(); }; $('modes').append(button);
  }
}
function submit(action) {
  const outcome = applyAction(state, action);
  if (outcome.needsPatch) {
    pendingAction = action;
    $('patch-choices').replaceChildren(...outcome.needsPatch.choices.map(({ at, selfEnclosed }) => {
      const button = document.createElement('button'); button.className = selfEnclosed ? 'danger' : '';
      button.textContent = `补位 (${at.q}, ${at.r})${selfEnclosed ? ' · 警告：将填死己方国王' : ''}`;
      button.onclick = () => { const next = { ...pendingAction, patches: [...(pendingAction.patches ?? []), at] }; $('patch-dialog').close(); pendingAction = null; submit(next); };
      return button;
    }));
    $('patch-dialog').showModal(); return;
  }
  if (!outcome.ok) { $('status').textContent = outcome.error; return; }
  state = outcome.state; selection = null; hints = []; revealed = false; render();
  if (state.phase === 'playing') handoff();
}
$('reveal').onclick = () => { revealed = true; $('handoff').close(); render(); };
$('handoff').addEventListener('cancel', e => e.preventDefault());
$('cancel-patch').onclick = () => { pendingAction = null; $('patch-dialog').close(); };
$('patch-dialog').addEventListener('cancel', () => { pendingAction = null; });
$('cancel').onclick = () => select(null);
$('pass').onclick = () => submit({ kind: 'pass' });
$('resign').onclick = () => { if (confirm('确认认输？')) submit({ kind: 'resign' }); };
$('new-game').onclick = () => { if (confirm('确认结束当前对局并重新开局？')) newGame(); };
$('radius').onchange = () => { if (confirm('改变棋盘大小将重新开局，是否继续？')) newGame(); else $('radius').value = state.config.radius; };
newGame();
