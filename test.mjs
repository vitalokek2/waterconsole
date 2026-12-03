import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';

const fakeCatalog = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    'b.game': {
      name: 'B Game', description: 'Second', author: 'Studio B', players_min: 2, players_max: 4,
      category: 'pvp', cover: '//img.example/b.jpg', live: 'http://game.example/b/',
      landing_url: '/play/b', ranking: 2, is_available: true,
    },
    'a.game': {
      name: 'A Game', description: 'First', author: 'Studio A', players_min: 1, players_max: null,
      category: 'coop', cover: 'https://img.example/a.jpg', live: 'https://game.example/a',
      landing_url: '/play/a', ranking: 1, is_available: true,
    },
    'hidden.game': { name: 'Hidden', live: 'https://game.example/hidden/', is_available: false },
  }));
});
await new Promise((r) => fakeCatalog.listen(0, '127.0.0.1', r));
const catalogPort = fakeCatalog.address().port;

const port = 39000 + Math.floor(Math.random() * 1000);
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url).pathname,
  env: { ...process.env, PORT: String(port), CATALOG_URL: `http://127.0.0.1:${catalogPort}/games` },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
  let out = '';
  child.stdout.on('data', (d) => {
    out += d.toString();
    if (out.includes('waterconsole:')) resolve();
  });
  child.on('exit', (code) => reject(new Error('server exited early: ' + code)));
  setTimeout(() => reject(new Error('server start timeout')), 5000);
});

try {
  const url = `ws://127.0.0.1:${port}/signal`;
  const screen = new WebSocket(url);
  const phone = new WebSocket(url);
  await Promise.all([once(screen, 'open'), once(phone, 'open')]);

  screen.send(JSON.stringify({ type: 'hello', role: 'screen', code: 'TEST' }));
  phone.send(JSON.stringify({ type: 'hello', role: 'controller', code: 'TEST' }));
  const [screenEvent] = await once(screen, 'message');
  const peer = JSON.parse(screenEvent.data);
  assert.equal(peer.type, 'peer');

  const gotAnswer = once(phone, 'message');
  screen.send(JSON.stringify({ type: 'signal', to: peer.id, data: { type: 'offer', sdp: 'x' } }));
  const [phoneEvent] = await gotAnswer;
  assert.equal(JSON.parse(phoneEvent.data).data.sdp, 'x');

  const phone2 = new WebSocket(url);
  await once(phone2, 'open');
  phone2.send(JSON.stringify({ type: 'hello', role: 'controller', code: 'TEST' }));
  const [screenEvent2] = await once(screen, 'message');
  const peer2 = JSON.parse(screenEvent2.data);
  assert.equal(peer2.type, 'peer');

  const gotRelay = once(phone2, 'message');
  screen.send(JSON.stringify({ type: 'relay', to: peer2.id, data: { action: 'session', deviceId: 1 } }));
  const [relayEvent] = await gotRelay;
  assert.deepEqual(JSON.parse(relayEvent.data), { type: 'relay', from: 'screen', data: { action: 'session', deviceId: 1 } });

  const gotScreenRelay = once(screen, 'message');
  phone2.send(JSON.stringify({ type: 'relay', data: { action: 'message', from: 1, data: { x: 1 } } }));
  const [screenRelayEvent] = await gotScreenRelay;
  assert.deepEqual(JSON.parse(screenRelayEvent.data), { type: 'relay', from: peer2.id, data: { action: 'message', from: 1, data: { x: 1 } } });

  phone2.send(JSON.stringify({ type: 'ping', t: 123 }));
  const [pongEvent] = await once(phone2, 'message');
  assert.deepEqual(JSON.parse(pongEvent.data), { type: 'pong', t: 123 });

  const gotKicked = once(phone, 'message');
  const gotKickClose = once(phone, 'close');
  screen.send(JSON.stringify({ type: 'kick', to: peer.id }));
  const [kickEvent] = await gotKicked;
  assert.deepEqual(JSON.parse(kickEvent.data), { type: 'kicked' });
  const [kickCloseEvent] = await gotKickClose;
  assert.equal(kickCloseEvent.code, 4001);

  const stableA = new WebSocket(url);
  await once(stableA, 'open');
  stableA.send(JSON.stringify({ type: 'hello', role: 'controller', code: 'TEST', clientId: 'stabletab1', nickname: 'Alice' }));
  const [stablePeer1] = await once(screen, 'message');
  assert.deepEqual(JSON.parse(stablePeer1.data), { type: 'peer', id: 'stabletab1', nickname: 'Alice' });
  stableA.close();
  await once(stableA, 'close');
  const stableB = new WebSocket(url);
  await once(stableB, 'open');
  stableB.send(JSON.stringify({ type: 'hello', role: 'controller', code: 'TEST', clientId: 'stabletab1' }));
  const [stablePeer2] = await once(screen, 'message');
  assert.deepEqual(JSON.parse(stablePeer2.data), { type: 'peer', id: 'stabletab1', reconnect: true, nickname: 'Alice' });
  const gotLeft = once(screen, 'message');
  stableB.send(JSON.stringify({ type: 'bye' }));
  const [leftEvent] = await gotLeft;
  assert.deepEqual(JSON.parse(leftEvent.data), { type: 'left', id: 'stabletab1' });
  stableB.close();
  await once(stableB, 'close');

  const phone3 = new WebSocket(url);
  await once(phone3, 'open');
  phone3.send(JSON.stringify({ type: 'hello', role: 'controller', code: 'LATE' }));
  const screen2 = new WebSocket(url);
  await once(screen2, 'open');
  screen2.send(JSON.stringify({ type: 'hello', role: 'screen', code: 'LATE' }));
  const [screen2Event] = await once(screen2, 'message');
  assert.equal(JSON.parse(screen2Event.data).type, 'peer');
  screen2.close();
  phone3.close();
  await Promise.all([once(screen2, 'close'), once(phone3, 'close')]);

  const page = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /WaterConsole/);

  const controller = await fetch(`http://127.0.0.1:${port}/controller.html`);
  assert.equal(controller.status, 200);
  assert.match(await controller.text(), /WaterConsole/);

  const gameWin = await fetch(`http://127.0.0.1:${port}/game.html`);
  assert.equal(gameWin.status, 200);
  assert.match(await gameWin.text(), /WaterConsole/);

  for (const shortPath of ['/p?g=a.game', '/g?g=a.game']) {
    const shortRes = await fetch(`http://127.0.0.1:${port}${shortPath}`);
    assert.equal(shortRes.status, 200);
    assert.match(shortRes.headers.get('content-type') || '', /text\/html/);
    assert.match(await shortRes.text(), /WaterConsole/);
  }

  const tw = await fetch(`http://127.0.0.1:${port}/turbowarp/airconsole.js`);
  assert.equal(tw.status, 200);
  assert.match(await tw.text(), /^\(function \(Scratch\)/);

  for (const cPath of ['/console', '/tv']) {
    const cRes = await fetch(`http://127.0.0.1:${port}${cPath}`);
    assert.equal(cRes.status, 200);
    assert.match(cRes.headers.get('content-type') || '', /text\/html/);
    assert.match(await cRes.text(), /WaterConsole/);
  }

  for (const docsPath of ['/docs', '/docs/']) {
    const docsRes = await fetch(`http://127.0.0.1:${port}${docsPath}`);
    assert.equal(docsRes.status, 200);
    assert.match(docsRes.headers.get('content-type') || '', /text\/html/);
    assert.match(await docsRes.text(), /WaterConsole/);
  }
  const mdRes = await fetch(`http://127.0.0.1:${port}/docs/architecture.md`);
  assert.equal(mdRes.status, 200);
  assert.match(await mdRes.text(), /Architecture/);

  const ruMdRes = await fetch(`http://127.0.0.1:${port}/docs/ru/architecture.md`);
  assert.equal(ruMdRes.status, 200);
  assert.match(await ruMdRes.text(), /Архитектура/);

  const i18nRes = await fetch(`http://127.0.0.1:${port}/i18n.js`);
  assert.equal(i18nRes.status, 200);

  const travRes = await fetch(`http://127.0.0.1:${port}/docs/../server.mjs`);
  assert.ok(travRes.status === 403 || travRes.status === 404);

  const localRes = await fetch(`http://127.0.0.1:${port}/api/local-games`);
  assert.equal(localRes.status, 200);
  const localJson = await localRes.json();
  assert.ok(Array.isArray(localJson.games) && localJson.games.some((g) => g.screen === 'demo/screen.html'));
  assert.ok(localJson.games.some((g) => g.screen === 'wac/color-rush/screen.html' && g.format === 'wac'));

  const wacScr = await fetch(`http://127.0.0.1:${port}/wac/color-rush/screen.html`);
  assert.equal(wacScr.status, 200);
  assert.match(await wacScr.text(), /Color Rush/);

  const wacCtrl = await fetch(`http://127.0.0.1:${port}/wac/color-rush/controller.html`);
  assert.equal(wacCtrl.status, 200);
  assert.match(await wacCtrl.text(), /Color Rush Controller/);

  const wacTrav = await fetch(`http://127.0.0.1:${port}/wac/color-rush/../secret`);
  assert.ok(wacTrav.status === 403 || wacTrav.status === 404);

  const sdk = await fetch(`http://127.0.0.1:${port}/airconsole.js`);
  assert.equal(sdk.status, 200);

  const icon = await fetch(`http://127.0.0.1:${port}/icon.svg`);
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type') || '', /image\/svg\+xml/);
  assert.match(await icon.text(), /<svg/);

  const catalogRes = await fetch(`http://127.0.0.1:${port}/api/games`);
  assert.equal(catalogRes.status, 200);
  const { games } = await catalogRes.json();
  assert.deepEqual(games.map((g) => g.name), ['A Game', 'B Game']);
  assert.equal(games[0].screen, 'https://game.example/a/screen.html');
  assert.equal(games[1].screen, 'https://game.example/b/screen.html');
  assert.equal(games[1].cover, 'https://img.example/b.jpg');
  assert.equal(games[1].max, 4);

  const closers = [phone2, phone, screen].filter((sock) => sock.readyState < 2);
  const closeWaits = closers.map((sock) => once(sock, 'close'));
  closers.forEach((sock) => sock.close());
  await Promise.all(closeWaits);
  console.log('ok: signaling, static pages, catalog normalization');
} finally {
  child.kill();
  await once(child, 'exit').catch(() => {});
  fakeCatalog.closeAllConnections?.();
  fakeCatalog.close();
}
