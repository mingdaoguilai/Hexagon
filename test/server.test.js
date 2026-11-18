import test from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../scripts/serve.mjs';

test('local server serves app modules but blocks internal and traversal paths', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const path of ['/', '/src/ui/app.js', '/src/ui/style.css', '/src/engine/game.js']) assert.equal((await fetch(base + path)).status, 200);
    for (const path of ['/.git/config', '/package.json', '/.env', '/src/ui/../../package.json', '/%2e%2e%2fpackage.json']) assert.equal((await fetch(base + path)).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
