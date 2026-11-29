import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, seededRandom, playerView, pieces } from '../src/engine/game.js';
import { allCells, isConnected, key, pressure } from '../src/engine/hex.js';
import { suggestions } from '../src/engine/actions.js';

const fresh = options => createGame({ firstPlayer: 0, drawPerTurn: 0, ...options }, seededRandom(42));
function put(s, kind, q, r, owner = 0, id = `${kind}-${q}-${r}`) {
  const p = { id, kind, owner, coord: { q, r }, layer: 'base', cooling: 0 };
  s.board.cells[key(p.coord)] = { base: p, rider: null }; return p;
}
function accepted(s, a) { const result = applyAction(s, a); assert.equal(result.ok, true, result.error); return result.state; }

test('initial board is symmetric, connected and contains 91 cells', () => {
  const s = fresh(); assert.equal(allCells(s.board).length, 91); assert.equal(Object.keys(s.board.cells).length, 5);
  assert.ok(isConnected(s.board)); assert.equal(s.players[0].hand.length, 10); assert.equal(s.players[1].hand.length, 11);
  assert.equal(s.players[0].deck.length, 14); assert.equal(s.players[1].deck.length, 13);
  for (const player of s.players) {
    const cards = [...player.hand, ...player.deck];
    assert.equal(cards.filter(card => card === 'bell').length, 2);
    assert.equal(cards.filter(card => card === 'mirror').length, 2);
  }
  assert.deepEqual(fresh(), fresh());
});
test('all configured radii have correct cell counts', () => {
  for (const radius of [4, 5, 6]) assert.equal(allCells(fresh({ radius }).board).length, 3 * radius * (radius + 1) + 1);
});
test('deploy requires friendly adjacency and preserves original state', () => {
  const s = fresh(); s.players[0].hand = ['crescent']; const copy = structuredClone(s);
  assert.equal(applyAction(s, { kind: 'deploy', handIndex: 0, to: { q: 3, r: -1 } }).ok, false);
  const next = accepted(s, { kind: 'deploy', handIndex: 0, to: { q: 0, r: -1 } });
  assert.equal(next.turn, 1); assert.equal(next.players[0].hand.length, 0); assert.deepEqual(s, copy);
});
test('active taihua becomes terrain and does not supply friendly adjacency', () => {
  const s = fresh(); s.players[0].hand = ['taihua', 'blade'];
  const n = accepted(s, { kind: 'deploy', handIndex: 0, to: { q: -1, r: 0 } }); n.turn = 0;
  assert.equal(n.board.cells['-1,0'].base.owner, undefined);
  assert.equal(applyAction(n, { kind: 'deploy', handIndex: 0, to: { q: -2, r: 0 } }).ok, false);
});
test('king can move when resulting map remains connected', () => {
  const s = fresh(); const next = accepted(s, { kind: 'move', pieceId: 'king-0', to: { q: 0, r: 1 } });
  assert.ok(isConnected(next.board)); assert.equal(next.board.cells['0,0'], undefined);
});
test('out of bounds, occupied targets, wrong owner and unknown actions reject atomically', () => {
  const s = fresh(), copy = structuredClone(s);
  for (const action of [
    { kind: 'move', pieceId: 'king-0', to: { q: 1, r: 0 } },
    { kind: 'move', pieceId: 'king-0', to: { q: -99, r: 0 } },
    { kind: 'move', pieceId: 'king-1', to: { q: 4, r: -1 } },
    { kind: 'teleport' },
  ]) assert.equal(applyAction(s, action).ok, false);
  assert.deepEqual(s, copy);
});
test('ghost and crescent paths validate every step and ability', () => {
  const s = fresh(); const p = put(s, 'ghost', 0, -1);
  assert.equal(applyAction(s, { kind: 'move', pieceId: p.id, to: { q: 1, r: -1 } }).ok, false);
  const next = accepted(s, { kind: 'skill', pieceId: p.id, path: [p.coord, { q: 1, r: -1 }, { q: 2, r: -1 }, { q: 3, r: -1 }] });
  assert.equal(next.board.cells['3,-1'].base.id, p.id);
  p.kind = 'crescent';
  assert.equal(applyAction(s, { kind: 'skill', pieceId: p.id, path: [p.coord, { q: 1, r: -1 }, { q: 2, r: -1 }, { q: 3, r: -1 }, { q: 4, r: -1 }] }).ok, false);
  assert.equal(applyAction(s, { kind: 'skill', pieceId: p.id, path: [p.coord, { q: 3, r: -1 }] }).ok, false);
});
test('ghost at pressure four cannot act', () => {
  const s = fresh(); const p = put(s, 'ghost', 1, -1);
  put(s, 'blade', 0, -1); put(s, 'blade', 2, -1);
  assert.equal(applyAction(s, { kind: 'skill', pieceId: p.id, path: [p.coord, { q: 1, r: -2 }] }).ok, false);
});
test('ghost cannot roll between two different supports across the screenshot gap', () => {
  const s = fresh();
  const king = s.board.cells['4,0'].base;
  for (const [q, r] of [[5, -2], [4, -2], [3, -1], [3, 0], [4, 0]]) {
    s.board.cells[key({ q, r })] = { base: { kind: 'terrain', coord: { q, r } }, rider: null };
  }
  king.coord = { q: 5, r: 0 };
  s.board.cells[key(king.coord)] = { base: king, rider: null };
  const ghost = put(s, 'ghost', 6, -2);
  s.players[0].hand = ['taihua'];
  const across = { q: 6, r: -1 };
  const towardPit = { q: 5, r: -1 };
  const aroundRim = { q: 6, r: -3 };
  assert.ok(isConnected(s.board));
  assert.equal(pressure(s.board, towardPit), 4);
  const travel = path => applyAction(s, { kind: 'skill', pieceId: ghost.id, path: [ghost.coord, ...path] });
  assert.match(travel([across]).error, /相邻棋子或地形/);
  assert.match(travel([towardPit, across]).error, /不能进入或经过坑/);
  assert.ok(travel([aroundRim]).ok);
  const targets = suggestions(s, { pieceId: ghost.id }, 'skill').map(h => key(h.at));
  assert.ok(!targets.includes(key(across)));
  assert.ok(targets.includes(key(aroundRim)));
});
test('an intermediate pit rejects the whole ghost path even if the endpoint is clear', () => {
  const s = fresh();
  const ghost = put(s, 'ghost', 0, -1);
  put(s, 'blade', 3, -1);
  const first = { q: 1, r: -1 };
  const pit = { q: 2, r: -1 };
  const exit = { q: 3, r: -2 };
  const before = structuredClone(s);
  const action = { kind: 'skill', pieceId: ghost.id, path: [ghost.coord, first, pit, exit] };
  assert.equal(pressure(s.board, exit), 1);
  assert.ok(applyAction(s, { ...action, path: [ghost.coord, first] }).ok);
  assert.match(applyAction(s, action).error, /不能进入或经过坑/);
  assert.deepEqual(s, before);
  const crescent = structuredClone(s);
  crescent.board.cells['0,-1'].base.kind = 'crescent';
  assert.ok(applyAction(crescent, action).ok);
});
test('professor mounts a king, suppresses it, then dismounts', () => {
  const s = fresh(); const p = put(s, 'professor', 0, -1);
  const mounted = accepted(s, { kind: 'skill', pieceId: p.id, mountTo: { q: 0, r: 0 } }); mounted.turn = 0;
  assert.equal(mounted.board.cells['0,0'].rider.id, p.id);
  assert.equal(applyAction(mounted, { kind: 'move', pieceId: 'king-0', to: { q: 0, r: 1 } }).ok, false);
  const left = accepted(mounted, { kind: 'move', pieceId: p.id, to: { q: 0, r: -1 } });
  assert.equal(left.board.cells['0,0'].rider, null); assert.equal(left.board.cells['0,-1'].base.kind, 'professor');
});
test('professor cannot mount another professor or an existing rider', () => {
  const s = fresh(); const a = put(s, 'professor', 0, -1); put(s, 'professor', 1, -1);
  assert.equal(applyAction(s, { kind: 'skill', pieceId: a.id, mountTo: { q: 1, r: -1 } }).ok, false);
});
test('dragon pushes an entire continuous segment and remains in place', () => {
  const s = fresh(); const p = put(s, 'dragon', 0, -1); const a = put(s, 'crescent', 1, -1, 1); const b = put(s, 'blade', 2, -1);
  const n = accepted(s, { kind: 'skill', pieceId: p.id, pushDir: { q: 1, r: 0 } });
  assert.equal(n.board.cells['0,-1'].base.id, p.id); assert.equal(n.board.cells['2,-1'].base.id, a.id); assert.equal(n.board.cells['3,-1'].base.id, b.id);
});
test('dragon fails atomically when segment hits terrain, boundary or suppression', () => {
  const s = fresh(); const p = put(s, 'dragon', 0, -1); put(s, 'crescent', 1, -1);
  s.board.cells['2,-1'] = { base: { kind: 'terrain', coord: { q: 2, r: -1 } }, rider: null };
  const copy = structuredClone(s);
  assert.equal(applyAction(s, { kind: 'skill', pieceId: p.id, pushDir: { q: 1, r: 0 } }).ok, false); assert.deepEqual(s, copy);
  delete s.board.cells['2,-1'];
  s.board.cells['1,-1'].rider = { id: 'rider', kind: 'professor', owner: 1, layer: 'rider', coord: { q: 1, r: -1 } };
  assert.equal(applyAction(s, { kind: 'skill', pieceId: p.id, pushDir: { q: 1, r: 0 } }).ok, false);
});
test('dragon can move into an adjacent empty cell as a normal action', () => {
  const state = fresh();
  const dragon = put(state, 'dragon', 0, -1);
  const hint = suggestions(state, { pieceId: dragon.id }, 'move').find(h => key(h.at) === '1,-1');
  assert.ok(hint);
  const next = accepted(state, hint.action);
  assert.equal(next.board.cells['0,-1'], undefined);
  assert.equal(next.board.cells['1,-1'].base.id, dragon.id);
  assert.equal(next.turn, 1);
});
test('a dragon push repairs the first vacated cell of the pushed chain', () => {
  const state = fresh();
  const dragon = put(state, 'dragon', 0, -2);
  put(state, 'blade', 0, -1);
  const first = put(state, 'blade', 1, -2);
  const second = put(state, 'blade', 2, -2);
  state.players[0].hand = ['taihua'];
  const action = { kind: 'skill', pieceId: dragon.id, pushDir: { q: 1, r: 0 } };
  const result = applyAction(state, action);
  assert.ok(result.ok, result.error);
  assert.deepEqual(result.patches, [first.coord]);
  assert.equal(result.state.board.cells['0,-2'].base.id, dragon.id);
  assert.equal(result.state.board.cells['1,-2'].base.kind, 'taihua');
  assert.equal(result.state.board.cells['2,-2'].base.id, first.id);
  assert.equal(result.state.board.cells['3,-2'].base.id, second.id);
});
test('Taihua automatically repairs the vacated cell and records the actual patch', () => {
  const s = fresh(); const p = put(s, 'blade', 2, 0); s.players[0].hand = ['taihua'];
  const action = { kind: 'move', pieceId: p.id, to: { q: 2, r: -1 } };
  const copy = structuredClone(s);
  const outcome = applyAction(s, action);
  assert.ok(outcome.ok, outcome.error);
  assert.deepEqual(outcome.patches, [p.coord]);
  const next = outcome.state;
  assert.equal(next.board.cells['2,0'].base.kind, 'taihua'); assert.equal(next.players[0].hand.length, 0); assert.equal(next.turnCount, 2); assert.ok(isConnected(next.board));
  assert.equal(next.board.cells['3,-1'], undefined);
  assert.deepEqual(playerView(next, 1).history.at(-1).patchCount, 1);
  const legacy = accepted(s, { ...action, patches: [{ q: 3, r: -1 }] });
  assert.deepEqual(next, legacy);
  assert.deepEqual(s, copy);
});
test('a route can continue after an automatic patch on an intermediate step', () => {
  const state = fresh();
  const crescent = put(state, 'crescent', 2, 0);
  state.players[0].hand = ['taihua'];
  const target = { q: 4, r: -1 };
  const hint = suggestions(state, { pieceId: crescent.id }, 'skill').find(h => key(h.at) === key(target));
  assert.ok(hint);
  assert.deepEqual(hint.patches, [crescent.coord]);
  assert.ok(hint.action.path.length > 2);
  const next = accepted(state, hint.action);
  assert.equal(next.board.cells[key(target)].base.id, crescent.id);
  assert.equal(next.board.cells['2,0'].base.kind, 'taihua');
  assert.equal(next.players[0].hand.length, 0);
});
test('disconnected kill is forbidden despite taihua in hand by default', () => {
  const s = fresh(); const b = put(s, 'blade', 2, -1); put(s, 'crescent', 2, 0, 1); s.players[0].hand = ['taihua'];
  const result = applyAction(s, { kind: 'skill', pieceId: b.id, killAt: { q: 2, r: 0 } });
  assert.equal(result.ok, false);
});
test('blade cannot kill kings, terrain or taihua', () => {
  const s = fresh(); const p = put(s, 'blade', 0, -1);
  for (const killAt of [{ q: 0, r: 0 }, { q: 1, r: 0 }]) assert.equal(applyAction(s, { kind: 'skill', pieceId: p.id, killAt }).ok, false);
});
test('killing a suppressed base drops professor and starts independent cooldown', () => {
  const s = fresh(); const p = put(s, 'blade', -1, 0); put(s, 'crescent', 0, -1, 1);
  s.board.cells['0,-1'].rider = { id: 'prof', kind: 'professor', owner: 1, coord: { q: 0, r: -1 }, layer: 'rider' };
  let n = accepted(s, { kind: 'skill', pieceId: p.id, killAt: { q: 0, r: -1 } });
  assert.equal(n.board.cells['0,-1'].base.id, 'prof'); assert.equal(n.board.cells['0,-1'].base.layer, 'base');
  assert.equal(pieces(n).find(x => x.id === p.id).cooling, 2);
  n = accepted(n, { kind: 'pass' }); assert.equal(pieces(n).find(x => x.id === p.id).cooling, 1);
  assert.equal(applyAction(n, { kind: 'skill', pieceId: p.id, killAt: { q: 0, r: -1 } }).ok, false);
  n = accepted(accepted(n, { kind: 'pass' }), { kind: 'pass' });
  assert.equal(pieces(n).find(x => x.id === p.id).cooling, 0);
});
test('draws happen once at turn start, stop at cap and do not burn deck cards', () => {
  const s = fresh({ drawPerTurn: 1 }); s.players[1].hand = Array(12).fill('ghost');
  const before = s.players[1].deck.length, n = accepted(s, { kind: 'pass' });
  assert.equal(n.players[1].hand.length, 12); assert.equal(n.players[1].deck.length, before);
});
test('simultaneous enclosure favors the actor and ended games reject actions', () => {
  const s = fresh();
  for (const king of pieces(s).filter(p => p.kind === 'king')) for (const c of allCells(s.board).filter(c => {
    const dq = c.q - king.coord.q, dr = c.r - king.coord.r; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2 === 1;
  })) if (!s.board.cells[key(c)]) put(s, 'crescent', c.q, c.r);
  const n = accepted(s, { kind: 'pass' }); assert.equal(n.winner, 0); assert.equal(n.phase, 'ended');
  assert.equal(applyAction(n, { kind: 'pass' }).ok, false);
});
test('public player view hides opponent hand, both decks and private history payloads', () => {
  const s = fresh(); const view = playerView(s, 0);
  assert.equal(view.players[1].hand, undefined); assert.equal(view.players[0].deck, undefined); assert.equal(view.players[1].deckCount, 13);
  assert.deepEqual(view.players[0].hand, s.players[0].hand);
});
test('seeded simulated matches preserve connectivity, kings, layering and immutability', () => {
  for (const seed of [1, 7, 42]) {
    let s = createGame({ firstPlayer: 0 }, seededRandom(seed)); const rng = seededRandom(seed + 100);
    for (let i = 0; i < 50 && s.phase === 'playing'; i++) {
      const choices = [];
      for (let handIndex = 0; handIndex < s.players[s.turn].hand.length; handIndex++) choices.push(...suggestions(s, { handIndex }));
      for (const p of pieces(s).filter(p => p.owner === s.turn)) for (const mode of ['move', 'skill', 'extraMove']) choices.push(...suggestions(s, { pieceId: p.id }, mode));
      const a = choices.length ? choices[Math.floor(rng() * choices.length)].action : { kind: s.mainActionUsed ? 'endTurn' : 'pass' };
      const copy = structuredClone(s), result = applyAction(s, a);
      assert.deepEqual(s, copy);
      assert.equal(result.ok, true, result.error); s = result.state;
      assert.ok(isConnected(s.board)); assert.equal(pieces(s).filter(p => p.kind === 'king').length, 2);
      for (const [k, cell] of Object.entries(s.board.cells)) {
        assert.equal(key(cell.base.coord), k);
        if (cell.rider) { assert.equal(cell.rider.kind, 'professor'); assert.notEqual(cell.base.kind, 'professor'); assert.equal(key(cell.rider.coord), k); }
      }
    }
  }
});
