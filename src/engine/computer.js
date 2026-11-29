import { ABILITIES } from './config.js';
import { actionOutcomes } from './actions.js';
import { applyAction, availableBells, pieces } from './game.js';
import { distance, isConnected, isEmpty, key, neighbors } from './hex.js';

const WIN = 10000;
const PIECE_VALUE = { king: 0, ghost: 13, crescent: 12, professor: 16, dragon: 15, blade: 15, mirror: 17, bell: 11, taihua: 5 };

function samplePosition(view, owner, random) {
  const { history, ...position } = view;
  position.history = [];
  position.players = view.players.map((player, index) => {
    const cardCounts = { ...view.config.deck };
    for (const event of history) {
      if (event.player !== index) continue;
      if (event.deployedKind) cardCounts[event.deployedKind]--;
      cardCounts.taihua -= event.patchCount ?? 0;
    }
    for (const card of player.hand ?? []) cardCounts[card]--;
    const pool = Object.entries(cardCounts).flatMap(([card, count]) => Array(Math.max(0, count)).fill(card));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const hand = index === owner ? [...player.hand] : pool.splice(0, player.handCount);
    return { hand, deck: pool.slice(0, player.deckCount) };
  });
  return position;
}

function kingSafety(board, king) {
  const from = key(king.coord);
  const empty = neighbors(board, king.coord).filter(at => isEmpty(board, at));
  const exits = board.cells[from].rider ? 0 : empty.filter(at => {
    const cells = { ...board.cells };
    delete cells[from];
    cells[key(at)] = board.cells[from];
    return isConnected({ ...board, cells });
  }).length;
  return empty.length * 7 + exits * 4 + (exits > 0 ? 8 : 0) - (empty.length === 1 ? 26 : 0);
}

function evaluate(state, owner) {
  if (state.phase === 'ended') return state.winner === owner ? WIN : -WIN;
  const units = pieces(state);
  const kings = [units.find(p => p.kind === 'king' && p.owner === 0), units.find(p => p.kind === 'king' && p.owner === 1)];
  const scores = kings.map(king => kingSafety(state.board, king));
  for (const p of units) {
    if (p.kind === 'king') continue;
    const suppressed = p.layer === 'base' && state.board.cells[key(p.coord)].rider;
    const mobile = !p.locked && !suppressed;
    const enemyDistance = distance(p.coord, kings[1 - p.owner].coord);
    scores[p.owner] += PIECE_VALUE[p.kind] * (mobile ? 1 : 0.45);
    if (mobile) scores[p.owner] += Math.max(0, 8 - enemyDistance);
    if (mobile && (p.kind === 'mirror' || p.kind === 'dragon') && enemyDistance === 1) scores[p.owner] += 7;
    if (mobile && p.kind === 'bell') scores[p.owner] += Math.min(3, Math.max(0, p.expireAt - state.turnCount));
  }
  return scores[owner] - scores[1 - owner];
}

function* candidates(state) {
  const finish = { kind: state.mainActionUsed ? 'endTurn' : 'pass' };
  yield { action: finish, outcome: applyAction(state, finish) };

  const bells = availableBells(state);
  for (const p of pieces(state).filter(piece => piece.owner === state.turn)) {
    const selection = { pieceId: p.id };
    if (!state.mainActionUsed) {
      for (const ability of ABILITIES[p.kind]) yield* actionOutcomes(state, selection, ability);
    }
    for (const bell of bells) yield* actionOutcomes(state, selection, 'extraMove', bell.id);
  }
  if (state.mainActionUsed) return;
  const seen = new Set();
  for (const [handIndex, kind] of state.players[state.turn].hand.entries()) {
    if (seen.has(kind)) continue;
    seen.add(kind);
    yield* actionOutcomes(state, { handIndex });
  }
}

function* resolvePatches(state, action, outcome, deadline) {
  if (outcome.ok) {
    yield { action, state: outcome.state };
    return;
  }
  for (const { at } of outcome.needsPatch?.choices ?? []) {
    if (performance.now() >= deadline) return;
    const confirmed = { ...action, patches: [...(action.patches ?? []), at] };
    yield* resolvePatches(state, confirmed, applyAction(state, confirmed), deadline);
  }
}

function keepBest(lines, candidate, size) {
  lines.push(candidate);
  lines.sort((a, b) => b.score - a.score || a.actions.length - b.actions.length);
  if (lines.length > size) lines.pop();
}

function planTurn(position, deadline, width) {
  const owner = position.turn;
  let frontier = [{ state: position, actions: [], score: 0 }];
  const completed = [];
  while (frontier.length) {
    const next = [];
    for (const line of frontier) {
      for (const { action, outcome } of candidates(line.state)) {
        for (const child of resolvePatches(line.state, action, outcome, deadline)) {
          child.state.history = [];
          const actions = [...line.actions, child.action];
          const score = evaluate(child.state, owner);
          const result = { state: child.state, actions, score };
          if (score === WIN) return [result];
          const finished = child.state.phase === 'ended' || child.state.turn !== owner;
          keepBest(finished ? completed : next, result, width);
        }
        if (performance.now() >= deadline) return completed;
      }
    }
    frontier = next;
  }
  return completed;
}

// Input is a redacted playerView; hidden cards and both deck orders are hypothetical.
export function chooseComputerTurn(view, owner, { random = Math.random, timeLimit = 1100 } = {}) {
  if (view.phase !== 'playing' || view.turn !== owner || !view.players[owner]?.hand) return [];
  const start = performance.now();
  const deadline = start + timeLimit;
  const position = samplePosition(view, owner, random);
  const plans = planTurn(position, start + timeLimit * 0.52, 5);
  const fallback = plans[0]?.actions ?? [{ kind: position.mainActionUsed ? 'endTurn' : 'pass' }];
  if (plans[0]?.score === WIN) return fallback;

  // Compare the best plans against a full opponent turn, including their bell moves.
  let best, bestScore = -Infinity;
  for (const plan of plans.slice(0, 3)) {
    if (performance.now() >= deadline) break;
    const replyDeadline = Math.min(deadline, performance.now() + timeLimit * 0.16);
    const reply = plan.state.phase === 'playing' ? planTurn(plan.state, replyDeadline, 2)[0] : null;
    const score = reply ? Math.min(plan.score, -reply.score) : plan.score;
    if (score > bestScore) {
      best = plan.actions;
      bestScore = score;
    }
  }
  return best ?? fallback;
}
