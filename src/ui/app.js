import { createGame, applyAction, pieces, kingOf, availableBells, playerView } from '../engine/game.js';
import { suggestions } from '../engine/actions.js';
import { NAMES, SYMBOLS, ABILITIES, DESCRIPTIONS } from '../engine/config.js';
import { allCells, key, same, neighbors, pressure } from '../engine/hex.js';

const $ = id => document.getElementById(id);
let state, selection = null, mode = 'move', hints = [], revealed = false, pendingAction = null;
let gameMode, computerWorker, computerTimer;
let noticeTimer, selectedBellId;
let selectedRoute;
const COMPUTER = 1;
const CELL_SIZE = 33;
const playerName = owner => owner === 0 ? '青方' : gameMode === 'computer' ? '电脑' : '珊瑚方';
const computerTurn = () => gameMode === 'computer' && state?.phase === 'playing' && state.turn === COMPUTER;
const canAct = () => revealed && state?.phase === 'playing' && !computerTurn();
const svgNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, text) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function stopComputer() {
  computerWorker?.terminate();
  computerWorker = undefined;
  clearTimeout(computerTimer);
}
function setScreen(playing) {
  $('start-screen').hidden = playing;
  $('game-screen').hidden = !playing;
  $('game-tools').hidden = !playing;
}
function startGame(chosenMode) {
  gameMode = chosenMode;
  $('game-mode').textContent = gameMode === 'computer' ? '与电脑对战' : '本地双人对战';
  setScreen(true);
  newGame();
}
function newGame() {
  stopComputer();
  if ($('result-dialog').open) $('result-dialog').close();
  state = createGame({ radius: Number($('radius').value) });
  selection = null; mode = 'move'; revealed = false; hints = []; pendingAction = null;
  selectedBellId = undefined;
  selectedRoute = undefined;
  if ($('patch-dialog').open) $('patch-dialog').close();
  beginTurn(false);
}
function returnToMenu() {
  if (state?.phase === 'playing' && state.history.length && !confirm('结束当前对局并返回首页？')) return;
  stopComputer();
  showTurnNotice();
  state = null;
  gameMode = null;
  if ($('handoff').open) $('handoff').close();
  if ($('result-dialog').open) $('result-dialog').close();
  setScreen(false);
  $('start-computer').focus();
}
function beginTurn(switched = true) {
  if (gameMode === 'local') {
    handoff(switched);
    return;
  }
  revealed = true;
  render();
  const isComputer = computerTurn();
  showTurnNotice('your-turn', isComputer ? '对方回合' : '你的回合');
  if (isComputer) startComputerTurn();
}
function startComputerTurn() {
  const startingState = state;
  const startedAt = performance.now();
  const view = playerView(state, COMPUTER);
  const receive = actions => {
    if (state !== startingState) return;
    stopComputer();
    computerTimer = setTimeout(() => {
      if (state === startingState) playComputerPlan(Array.isArray(actions) ? actions : []);
    }, Math.max(0, 1000 - (performance.now() - startedAt)));
  };
  const fallback = async () => {
    if (state !== startingState) return;
    stopComputer();
    try {
      const { chooseComputerTurn } = await import('../engine/computer.js');
      if (state === startingState) receive(chooseComputerTurn(view, COMPUTER, { timeLimit: 220 }));
    } catch {
      receive([]);
    }
  };
  try {
    computerWorker = new Worker(new URL('../engine/computer-worker.js', import.meta.url), { type: 'module' });
    computerWorker.onmessage = event => receive(event.data);
    computerWorker.onerror = event => { event.preventDefault(); void fallback(); };
    computerWorker.postMessage({ view, owner: COMPUTER });
    computerTimer = setTimeout(fallback, 3000);
  } catch {
    void fallback();
  }
}
function playComputerPlan(actions, index = 0) {
  if (!computerTurn()) return;
  let outcome = actions[index] ? applyAction(state, actions[index]) : null;
  if (!outcome?.ok) {
    outcome = applyAction(state, { kind: state.mainActionUsed ? 'endTurn' : 'pass' });
  }
  if (!outcome.ok) {
    $('status').textContent = '无法完成电脑回合，请重新开局。';
    return;
  }
  updateState(outcome.state);
  if (computerTurn()) computerTimer = setTimeout(() => playComputerPlan(actions, index + 1), 220);
}
function showTurnNotice(id, message) {
  clearTimeout(noticeTimer);
  for (const notice of ['your-turn', 'opponent-turn']) $(notice).hidden = true;
  if (!id) return;
  const banner = $(id);
  banner.textContent = message;
  banner.hidden = false;
  noticeTimer = setTimeout(() => { banner.hidden = true; }, 1000);
}
function handoff(switched = false) {
  revealed = false; render();
  $('handoff-title').textContent = `请交给${playerName(state.turn)}`;
  if (!$('handoff').open) $('handoff').showModal();
  if (switched) showTurnNotice('opponent-turn', '对方回合');
  else showTurnNotice();
}
function select(next) {
  if (!canAct()) return;
  selection = next;
  selectedRoute = undefined;
  if (next?.pieceId) {
    const p = pieces(state).find(p => p.id === next.pieceId);
    if (state.mainActionUsed) mode = 'extraMove';
    else if (mode !== 'extraMove' || !ABILITIES[p.kind].includes('move')) {
      mode = ABILITIES[p.kind].includes('move') ? 'move' : 'skill';
    }
  } else if (next?.handIndex !== undefined) {
    mode = 'move';
  }
  render();
}
function render() {
  hints = canAct() ? suggestions(state, selection, mode, selectedBellId) : [];
  $('turn-badge').textContent = playerName(state.turn); $('turn-badge').className = `badge owner-${state.turn}`;
  $('turn-count').textContent = `第 ${state.turnCount} 回合`;
  $('turn-title').textContent = state.phase === 'ended' ? `${playerName(state.winner)}赢得围猎` : computerTurn() ? '电脑回合' : '你的下一步？';
  if (state.phase === 'ended') {
    $('status').textContent = '对局结束。可以重新开局再来一盘。';
  } else if (computerTurn()) {
    $('status').textContent = '电脑正在行动…';
  } else if (hints.some(hint => hint.destination)) {
    $('status').textContent = '选择高亮的来源棋子，银镜会将它搬到正对面。';
  } else if (hints.some(hint => hint.action.path)) {
    $('status').textContent = '悬停或聚焦高亮落点可预览。点击落点后，确认路线才会移动。';
  } else if (selection) {
    $('status').textContent = `已标出 ${hints.length} 个可选目标，点击棋盘执行。`;
  } else if (state.mainActionUsed) {
    $('status').textContent = '正常动作已完成。选择己方棋子额外移动，或直接结束回合。';
  } else {
    $('status').textContent = '从手牌部署新棋子，或选择场上的己方棋子。';
  }
  renderTurnEvents();
  renderBoard(); renderHand(); renderDetail();
  $('kings').replaceChildren(...[0, 1].map(owner => {
    const king = kingOf(state, owner), ns = neighbors(state.board, king.coord), count = pressure(state.board, king.coord);
    const el = document.createElement('div'); el.className = `king-meter owner-${owner}`;
    el.textContent = `${playerName(owner)}国王  ${count} / ${ns.length} 邻格占据${state.board.cells[key(king.coord)].rider ? ' · 被压制' : ''}`;
    return el;
  }));
  $('pass').disabled = $('resign').disabled = $('cancel').disabled = !canAct();
  $('pass').hidden = state.mainActionUsed && state.phase === 'playing';
  $('end-turn').hidden = !canAct() || !state.mainActionUsed;
  $('log-count').textContent = `(${state.history.length})`;
  $('history').replaceChildren(...state.history.slice(-20).reverse().map(entry => {
    const el = document.createElement('li');
    const label = entry.action.bellId ? '丧钟额外移动' : { deploy: '部署', move: '移动', skill: '技能', pass: 'Pass', resign: '认输', endTurn: '结束回合' }[entry.action.kind];
    el.textContent = `#${entry.turn} ${playerName(entry.player)} · ${label}${entry.action.patches?.length ? ' + 太华补位' : ''}`;
    return el;
  }));
}
function renderTurnEvents() {
  const labels = { 'bell-delayed': '丧钟被压制，退场延后', 'bell-retired': '丧钟到期退场', 'bell-petrified': '丧钟到期化为地形' };
  const events = state.turnEvents.map(({ kind, at }) => `${labels[kind]}（${at.q}, ${at.r}）`);
  const expiring = pieces(state).some(p => p.kind === 'bell' && p.owner === state.turn && p.expireAt === state.turnCount + 1);
  if (state.phase === 'playing' && expiring) events.push('丧钟将在下一回合开始时到期。');
  $('turn-events').hidden = !events.length;
  $('turn-events').textContent = events.join(' · ');
}
function renderBoard() {
  const board = $('board'); board.replaceChildren();
  const interactive = canAct();
  const s = CELL_SIZE, extent = (state.board.radius + 1) * Math.sqrt(3) * s;
  board.setAttribute('viewBox', `${-extent} ${-extent} ${extent * 2} ${extent * 2}`);
  for (const coord of allCells(state.board)) {
    const { x, y } = boardPoint(coord);
    const cell = state.board.cells[key(coord)], base = cell?.base, rider = cell?.rider;
    const hint = hints.find(h => same(h.at, coord));
    const transfer = hint?.destination ? ` 搬到 (${hint.destination.q}, ${hint.destination.r})` : '';
    const selected = selection?.pieceId && [base, rider].some(p => p?.id === selection.pieceId);
    const g = svg('g', { transform: `translate(${x},${y})`, class: `cell ${base ? 'occupied' : ''} ${hint ? hint.patch ? 'patch-cell' : 'legal-cell' : ''} ${selected ? 'selected' : ''}`, role: 'button', tabindex: interactive ? '0' : '-1', 'aria-disabled': !interactive, 'aria-label': `${coord.q},${coord.r} ${base ? NAMES[base.kind] : '空格'}${rider ? ' 上层教授' : ''}${hint ? ' 可执行动作' : ''}` });
    if (transfer) g.setAttribute('aria-label', g.getAttribute('aria-label') + transfer);
    const points = Array.from({ length: 6 }, (_, i) => { const a = Math.PI * i / 3; return `${Math.cos(a) * (s - 2)},${Math.sin(a) * (s - 2)}`; }).join(' ');
    g.append(svg('polygon', { points }));
    if (base) {
      const owner = base.owner === undefined ? 'terrain' : `owner-${base.owner}`;
      g.append(svg('circle', { r: 23, class: `token ${owner}` }));
      g.append(svg('text', { y: 7, class: 'piece-label' }, SYMBOLS[base.kind]));
      if (base.kind === 'ghost') g.append(svg('text', { y: 23, class: 'tiny' }, `${pressure(state.board, coord)}/4${pressure(state.board, coord) >= 4 || base.locked ? ' 锁' : ''}`));
      if (base.cooling) g.append(svg('text', { y: 23, class: 'tiny' }, '归鞘'));
      if (base.kind === 'bell') {
        const remaining = Math.max(0, Math.ceil((base.expireAt - state.turnCount) / 2));
        g.append(svg('text', { y: 23, class: `tiny ${remaining === 1 ? 'bell-expiring' : ''}` }, remaining ? `${remaining} 回合` : '已到期'));
      }
      if (rider) { g.append(svg('circle', { cx: 17, cy: -17, r: 13, class: `token owner-${rider.owner}` })); g.append(svg('text', { x: 17, y: -12, class: 'rider-label' }, '教')); }
    } else if (hint) g.append(svg('circle', { r: 5, class: 'target' }));
    g.append(svg('title', {}, `${coord.q},${coord.r}${base ? ` ${NAMES[base.kind]}` : ''}${transfer}`));
    if (hint?.action.path) {
      const show = () => renderRoute(selectedRoute ?? hint);
      const clear = () => renderRoute(selectedRoute);
      g.addEventListener('pointerenter', show);
      g.addEventListener('pointerleave', clear);
      g.addEventListener('focus', show);
      g.addEventListener('blur', clear);
    }
    const activate = () => {
      if (!canAct()) return;
      if (hint?.action.path) {
        selectedRoute = hint;
        renderRoute(selectedRoute);
        return;
      }
      if (hint) { submit(hint.action); return; }
      const p = rider?.owner === state.turn ? rider : base;
      if (p?.owner === state.turn) select({ pieceId: p.id });
      else select(null);
    };
    g.addEventListener('click', activate);
    g.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      activate();
      if (hint?.action.path && selectedRoute === hint) $('confirm-route').focus();
    });
    board.append(g);
  }
  board.append(svg('g', { id: 'route-overlay', 'aria-hidden': 'true' }));
  renderRoute(selectedRoute);
}
function boardPoint({ q, r }) {
  const column = q - state.board.center.q;
  return { x: 1.5 * CELL_SIZE * column, y: Math.sqrt(3) * CELL_SIZE * (r - state.board.center.r + column / 2) };
}
function renderRoute(hint) {
  const overlay = $('route-overlay');
  overlay.replaceChildren();
  $('route-preview').hidden = !hint;
  $('route-actions').hidden = !selectedRoute;
  if (!hint) return;

  const path = hint.action.path;
  const points = path.map(boardPoint);
  overlay.setAttribute('class', hint.patch ? 'route-needs-patch' : '');
  overlay.append(svg('polyline', { points: points.map(({ x, y }) => `${x},${y}`).join(' ') }));
  points.forEach(({ x, y }, step) => {
    if (!step) return;
    overlay.append(svg('circle', { cx: x, cy: y, r: 10 }));
    overlay.append(svg('text', { x, y }, step));
  });
  const route = path.map(({ q, r }) => `(${q},${r})`).join(' → ');
  $('route-summary').textContent = `${path.length - 1} 步${hint.patch ? ' · 需要太华补位' : ''} · ${route}`;
}
function renderHand() {
  $('hand').replaceChildren();
  const viewer = gameMode === 'computer' ? 0 : state.turn;
  $('deck-count').textContent = `棋盒 ${state.players[viewer].deck.length} · 对手手牌 ${state.players[1 - viewer].hand.length}`;
  if (!revealed || state.phase === 'ended') { $('hand').textContent = '手牌已收起'; return; }
  state.players[viewer].hand.forEach((kind, handIndex) => {
    const button = document.createElement('button'); button.className = `card ${selection?.handIndex === handIndex ? 'active' : ''}`;
    button.disabled = !canAct() || state.mainActionUsed;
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
  if (!canAct()) return;
  if (p && !state.mainActionUsed) for (const ability of ABILITIES[p.kind]) {
    const button = document.createElement('button'); button.textContent = ability === 'move' ? '移动' : '技能';
    button.className = ability === mode ? 'active' : 'quiet';
    button.onclick = () => { selectedRoute = undefined; mode = ability; render(); }; $('modes').append(button);
  }
  const bells = availableBells(state);
  if (pieces(state).some(piece => piece.kind === 'bell' && piece.owner === state.turn)) {
    const button = document.createElement('button');
    button.textContent = `额外移动 · ${bells.length}`;
    button.className = mode === 'extraMove' ? 'active' : 'quiet';
    button.disabled = !bells.length || (!!p && !ABILITIES[p.kind].includes('move'));
    button.onclick = () => {
      selectedRoute = undefined;
      if (!p) selection = null;
      mode = 'extraMove';
      render();
      if (!p) $('status').textContent = '选择一枚可以单步移动的己方棋子。';
    };
    $('modes').append(button);
  }
  if (mode === 'extraMove' && bells.length > 1) {
    const source = document.createElement('select');
    source.setAttribute('aria-label', '提供额外移动的丧钟');
    source.replaceChildren(...bells.map(({ id, coord }) => new Option(`丧钟 (${coord.q}, ${coord.r})`, id)));
    source.value = selectedBellId ?? bells[0].id;
    source.onchange = () => { selectedBellId = source.value; render(); };
    $('modes').append(source);
  }
}
function submit(action) {
  if (!canAct()) return;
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
  updateState(outcome.state);
}
function updateState(next) {
  const previousTurn = state.turn;
  state = next;
  selection = null;
  selectedBellId = undefined;
  selectedRoute = undefined;
  mode = state.mainActionUsed ? 'extraMove' : 'move';
  if (state.phase === 'ended') {
    stopComputer();
    revealed = false;
    showTurnNotice();
    render();
    showResult();
  } else if (state.turn !== previousTurn) {
    beginTurn();
  } else {
    render();
  }
}
function showResult() {
  const winner = state.winner;
  const loser = 1 - winner;
  const humanMode = gameMode === 'computer';
  const humanLost = humanMode && loser === 0;
  const resigned = state.history.at(-1)?.action.kind === 'resign';
  const losingSide = humanMode && loser === 0 ? '你' : playerName(loser);
  const explanation = resigned ? `${losingSide}认输` : `${losingSide}的国王被围住`;
  $('result-title').textContent = humanMode
    ? humanLost ? '失败' : '胜利'
    : `${playerName(winner)}胜利`;
  $('result-reason').textContent = humanMode
    ? `${explanation}。`
    : `${playerName(loser)}失败。${explanation}。`;
  const dialog = $('result-dialog');
  dialog.classList.toggle('result-defeat', humanLost);
  dialog.showModal();
}
$('reveal').onclick = () => {
  revealed = true;
  $('handoff').close();
  render();
  showTurnNotice('your-turn', '你的回合');
};
$('handoff').addEventListener('cancel', e => e.preventDefault());
$('cancel-patch').onclick = () => { pendingAction = null; $('patch-dialog').close(); };
$('patch-dialog').addEventListener('cancel', () => { pendingAction = null; });
$('cancel').onclick = () => select(null);
$('confirm-route').onclick = () => {
  if (selectedRoute) submit(selectedRoute.action);
};
$('cancel-route').onclick = () => {
  selectedRoute = undefined;
  renderRoute();
};
$('pass').onclick = () => submit({ kind: 'pass' });
$('end-turn').onclick = () => submit({ kind: 'endTurn' });
$('resign').onclick = () => { if (confirm('确认认输？')) submit({ kind: 'resign' }); };
$('new-game').onclick = () => { if (state.phase === 'ended' || confirm('确认结束当前对局并重新开局？')) newGame(); };
$('radius').onchange = () => { if (confirm('改变棋盘大小将重新开局，是否继续？')) newGame(); else $('radius').value = state.config.radius; };
$('start-computer').onclick = () => startGame('computer');
$('start-local').onclick = () => startGame('local');
$('back-menu').onclick = returnToMenu;
$('handoff-menu').onclick = returnToMenu;
$('play-again').onclick = newGame;
$('result-home').onclick = returnToMenu;
