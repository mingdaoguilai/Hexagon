import { applyAction, pieces, availableBells, mirrorDestination } from './game.js';
import { ABILITIES } from './config.js';
import { neighbors, DIRS, key, isEmpty } from './hex.js';

// UI suggestions use the exact same reducer as submitted actions.
export function suggestions(state, selection, mode = 'move', selectedBellId) {
  return actionOutcomes(state, selection, mode, selectedBellId).map(({ outcome, ...hint }) => ({
    ...hint, patch: !!outcome.needsPatch,
  }));
}

export function actionOutcomes(state, selection, mode = 'move', selectedBellId) {
  if (state.phase !== 'playing' || !selection) return [];
  const extraMove = mode === 'extraMove';
  const bellId = extraMove ? selectedBellId ?? availableBells(state)[0]?.id : undefined;
  if (extraMove ? !bellId || selection.handIndex !== undefined : state.mainActionUsed) return [];
  const result = new Map();
  const probe = (action, at, destination) => {
    const outcome = applyAction(state, action);
    const previous = result.get(key(at));
    if ((outcome.ok || outcome.needsPatch) && (!previous || (outcome.ok && !previous.outcome.ok))) {
      result.set(key(at), { action, at, destination, outcome });
    }
    return outcome;
  };
  const owned = pieces(state).filter(p => p.owner === state.turn);
  if (selection.handIndex !== undefined) {
    const frontier = new Map();
    for (const p of owned) for (const at of neighbors(state.board, p.coord)) {
      if (isEmpty(state.board, at)) frontier.set(key(at), at);
    }
    for (const at of frontier.values()) probe({ kind: 'deploy', handIndex: selection.handIndex, to: at }, at);
    return [...result.values()];
  }
  const p = owned.find(p => p.id === selection.pieceId);
  const ability = extraMove ? 'move' : mode;
  if (!p || !ABILITIES[p.kind]?.includes(ability)) return [];
  if (ability === 'move') {
    for (const at of neighbors(state.board, p.coord)) {
      const action = { kind: 'move', pieceId: p.id, to: at };
      if (extraMove) action.bellId = bellId;
      probe(action, at);
    }
  } else if (p.kind === 'ghost' || p.kind === 'crescent') {
    const queue = [[p.coord]], seen = new Set([key(p.coord)]);
    for (let i = 0; i < queue.length; i++) {
      const path = queue[i];
      if (p.kind === 'crescent' && path.length >= 4) continue;
      for (const at of neighbors(state.board, path.at(-1))) {
        if (seen.has(key(at)) || !isEmpty(state.board, at)) continue;
        const nextPath = [...path, at], outcome = probe({ kind: 'skill', pieceId: p.id, path: nextPath }, at);
        if (outcome.ok) { seen.add(key(at)); queue.push(nextPath); }
      }
    }
  } else if (p.kind === 'dragon') {
    for (const d of DIRS) probe({ kind: 'skill', pieceId: p.id, pushDir: d }, { q: p.coord.q + d.q, r: p.coord.r + d.r });
  } else if (p.kind === 'mirror') {
    for (const at of neighbors(state.board, p.coord)) {
      probe({ kind: 'skill', pieceId: p.id, mirrorFrom: at }, at, mirrorDestination(p.coord, at));
    }
  } else {
    for (const at of neighbors(state.board, p.coord)) probe({ kind: 'skill', pieceId: p.id, ...(p.kind === 'professor' ? { mountTo: at } : { killAt: at }) }, at);
  }
  return [...result.values()];
}
