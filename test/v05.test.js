import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, availableBells, createGame, seededRandom } from '../src/engine/game.js';
import { suggestions } from '../src/engine/actions.js';
import { isConnected, key, neighbors } from '../src/engine/hex.js';

const fresh = () => createGame({ firstPlayer: 0, drawPerTurn: 0 }, seededRandom(42));
const coord = (q, r) => ({ q, r });
const pass = { kind: 'pass' };
function put(state, kind, q, r, owner = 0) {
  const base = { id: `${kind}-${q}-${r}`, kind, owner, coord: coord(q, r), layer: 'base' };
  if (kind === 'bell') base.expireAt = state.turnCount + 5;
  state.board.cells[key(base.coord)] = { base, rider: null };
  return base;
}
function play(state, action) {
  const result = applyAction(state, action);
  assert.ok(result.ok, result.error);
  return result.state;
}
function move(pieceId, q, r, bellId) {
  return { kind: 'move', pieceId, to: coord(q, r), ...(bellId ? { bellId } : {}) };
}

test('deploying a bell grants an immediate move and it retires after three owner turns', () => {
  let state = fresh();
  state.players[0].hand = ['bell', 'mirror'];
  state = play(state, { kind: 'deploy', handIndex: 0, to: coord(-1, 0) });
  const [bell] = availableBells(state);
  assert.equal(state.turnCount, 1);
  assert.equal(state.mainActionUsed, true);
  assert.equal(bell.expireAt, 6);
  assert.equal(applyAction(state, { kind: 'deploy', handIndex: 0, to: coord(0, 1) }).ok, false);
  const hint = suggestions(state, { pieceId: bell.id }, 'extraMove').find(h => key(h.at) === '-1,1');
  assert.ok(hint);
  state = play(state, hint.action);
  assert.equal(state.turnCount, 2);
  assert.equal(availableBells(state).length, 0);
  for (const turn of [3, 4, 5]) {
    state = play(state, pass);
    assert.equal(state.turnCount, turn);
    assert.equal(availableBells(state).length, turn % 2);
  }
  state = play(state, pass);
  assert.equal(state.board.cells['-1,1'], undefined);
  assert.deepEqual(state.turnEvents, [{ kind: 'bell-retired', at: coord(-1, 1) }]);
});

test('two bells each grant a move, before and after the main action', () => {
  let state = fresh();
  const a = put(state, 'bell', 0, -1), b = put(state, 'bell', 1, -1);
  const ghost = put(state, 'ghost', 2, -1);
  const skip = { kind: 'endTurn' };
  assert.equal(applyAction(state, skip).ok, false);
  assert.equal(applyAction(state, { kind: 'skill', pieceId: ghost.id, bellId: a.id }).ok, false);
  assert.equal(applyAction(state, move(ghost.id, 3, -1, a.id)).ok, false);
  state = play(state, move('king-0', 0, 1, b.id));
  assert.equal(state.mainActionUsed, false);
  assert.deepEqual(availableBells(state).map(p => p.id), [a.id]);
  assert.equal(applyAction(state, move('king-0', 0, 0, b.id)).ok, false);
  state = play(state, move('king-0', 0, 0));
  assert.equal(state.turn, 0);
  assert.equal(state.turnCount, 1);
  assert.equal(state.mainActionUsed, true);
  assert.equal(play(state, skip).turn, 1);
  state = play(state, move('king-0', 0, 1, a.id));
  assert.equal(state.turn, 1);
  assert.deepEqual(state.history.map(entry => entry.action.bellId), [b.id, undefined, a.id]);
});

test('suppressed bells grant no move and wait for release before retiring', () => {
  let state = fresh();
  const bell = put(state, 'bell', -1, 0);
  bell.expireAt = 2;
  state.board.cells['-1,0'].rider = { id: 'professor', kind: 'professor', owner: 1, coord: bell.coord, layer: 'rider' };
  assert.equal(availableBells(state).length, 0);
  state = play(state, pass);
  assert.equal(state.turnEvents[0].kind, 'bell-delayed');
  state = play(state, move('professor', -1, 1));
  assert.equal(state.turnEvents[0].kind, 'bell-retired');
  assert.equal(state.board.cells['-1,0'], undefined);
  assert.equal(state.board.cells['-1,1'].base.kind, 'professor');
});

test('an expiring bell that holds the board together becomes terrain', () => {
  const state = fresh();
  const bell = put(state, 'bell', 2, 0, 1);
  bell.expireAt = 2;
  const next = play(state, pass);
  assert.deepEqual(next.board.cells['2,0'].base, { id: bell.id, kind: 'terrain', coord: bell.coord });
  assert.equal(next.turnEvents[0].kind, 'bell-petrified');
  assert.ok(isConnected(next.board));
});

test('mirror transports an enemy to the opposite cell, and an articulation point needs Taihua', () => {
  const state = fresh();
  const mirror = put(state, 'mirror', 1, -1);
  const enemy = put(state, 'blade', 0, -1, 1);
  const selection = { pieceId: mirror.id };
  const hint = suggestions(state, selection, 'skill').find(h => key(h.at) === '0,-1');
  assert.deepEqual(hint.destination, coord(2, -1));
  const moved = play(state, hint.action);
  assert.equal(moved.board.cells['2,-1'].base.id, enemy.id);
  assert.equal(moved.board.cells['1,-1'].base.id, mirror.id);
  put(state, 'dragon', 0, -2, 1);
  assert.equal(applyAction(state, hint.action).ok, false);
  state.players[0].hand = ['taihua'];
  const before = structuredClone(state);
  const pending = applyAction(state, hint.action);
  assert.deepEqual(pending.needsPatch.choices[0].at, coord(0, -1));
  assert.deepEqual(state, before);
  const repaired = play(state, { ...hint.action, patches: [coord(0, -1)] });
  assert.equal(repaired.board.cells['0,-1'].base.kind, 'taihua');
  assert.equal(repaired.players[0].hand.length, 0);
  assert.ok(isConnected(repaired.board));
});

test('mirror can mount a professor over a piece, but cannot move a suppressed base or mount terrain', () => {
  const state = fresh();
  const mirror = put(state, 'mirror', 1, -1);
  const professor = put(state, 'professor', 0, -1);
  const target = put(state, 'blade', 2, -1, 1);
  const action = { kind: 'skill', pieceId: mirror.id, mirrorFrom: professor.coord };
  const moved = play(state, action);
  const cell = moved.board.cells['2,-1'];
  assert.equal(cell.rider.id, professor.id);
  assert.equal(cell.rider.layer, 'rider');
  assert.equal(cell.base.id, target.id);
  assert.equal(applyAction(moved, move(target.id, 3, -1)).ok, false);
  for (const kind of ['terrain', 'taihua', 'professor']) {
    const blocked = structuredClone(state);
    blocked.board.cells['2,-1'].base = kind === 'professor' ? { ...target, kind } : { kind, coord: target.coord };
    assert.equal(applyAction(blocked, action).ok, false);
  }
  const blocked = structuredClone(state);
  blocked.board.cells['0,-1'] = { base: { ...target, coord: professor.coord }, rider: { ...professor, layer: 'rider' } };
  assert.equal(applyAction(blocked, action).ok, false);
});

test('mirror may force a ghost into a pit and lock it permanently', () => {
  const state = fresh();
  const mirror = put(state, 'mirror', 1, -1);
  const ghost = put(state, 'ghost', 0, -1, 1);
  put(state, 'blade', 3, -1);
  const moved = play(state, { kind: 'skill', pieceId: mirror.id, mirrorFrom: ghost.coord });
  assert.equal(moved.board.cells['2,-1'].base.locked, true);
  delete moved.board.cells['3,-1'];
  const skill = { kind: 'skill', pieceId: ghost.id, path: [coord(2, -1), coord(3, -1)] };
  assert.equal(applyAction(moved, skill).ok, false);
});

test('mirror can force a king into enclosure and end the game immediately', () => {
  const state = fresh();
  const mirror = put(state, 'mirror', 4, -1);
  for (const at of neighbors(state.board, coord(4, -2))) {
    if (!state.board.cells[key(at)]) put(state, 'crescent', at.q, at.r);
  }
  const next = play(state, { kind: 'skill', pieceId: mirror.id, mirrorFrom: coord(4, 0) });
  assert.equal(next.board.cells['4,-2'].base.id, 'king-1');
  assert.equal(next.phase, 'ended');
  assert.equal(next.winner, 0);
});
