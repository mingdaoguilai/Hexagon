import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseComputerTurn } from '../src/engine/computer.js';
import { applyAction, createGame, playerView, seededRandom } from '../src/engine/game.js';
import { key, neighbors } from '../src/engine/hex.js';

function playPlan(state, plan) {
  for (const action of plan) {
    const result = applyAction(state, action);
    assert.ok(result.ok, result.error);
    state = result.state;
  }
  return state;
}

test('computer makes a legal complete opening turn from the redacted view', () => {
  const state = createGame({ firstPlayer: 1 }, seededRandom(12));
  const view = playerView(state, 1);
  const original = structuredClone(view);
  assert.equal(view.players[0].hand, undefined);
  assert.equal(view.players[1].deck, undefined);
  assert.deepEqual(chooseComputerTurn(view, 0), []);
  const plan = chooseComputerTurn(view, 1, { random: seededRandom(3) });
  assert.ok(plan.length);
  assert.equal(playPlan(state, plan).turn, 0);
  assert.deepEqual(view, original);
});

test('computer takes an immediate silver mirror win', () => {
  const state = createGame({ firstPlayer: 0 }, seededRandom(42));
  const put = (at, kind) => {
    state.board.cells[key(at)] = { base: { id: key(at), owner: 0, kind, coord: at, layer: 'base' }, rider: null };
  };
  put({ q: 4, r: -1 }, 'mirror');
  for (const at of neighbors(state.board, { q: 4, r: -2 })) {
    if (!state.board.cells[key(at)]) put(at, 'crescent');
  }
  const plan = chooseComputerTurn(playerView(state, 0), 0, { random: seededRandom(7) });
  assert.deepEqual(plan, [{ kind: 'skill', pieceId: '4,-1', mirrorFrom: { q: 4, r: 0 } }]);
  assert.equal(playPlan(state, plan).winner, 0);
});

test('public inference knows exposed cards without exposing deployment hand indices', () => {
  const start = createGame({ firstPlayer: 0 }, seededRandom(42));
  const originalCard = start.players[0].hand[0];
  const state = playPlan(start, [
    { kind: 'deploy', handIndex: 0, to: { q: -1, r: 0 } },
    ...(originalCard === 'bell' ? [{ kind: 'endTurn' }] : []),
  ]);
  const [deployed] = playerView(state, 1).history;
  assert.equal(deployed.deployedKind, originalCard);
  assert.equal(deployed.action, undefined);
  assert.equal(deployed.handIndex, undefined);
});
