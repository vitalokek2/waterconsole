# WaterConsole

AirConsole-compatible game host. Original games built against `airconsole.js` run in an iframe; the screen and phones talk over WebRTC DataChannel when P2P is available, with WebSocket relay fallback. The server does static files, signaling, catalog and fallback relay.

## Deployed instance

`https://vi2.hs.vc/abcd/waterconsole/` — nginx proxies static files and `/abcd/waterconsole/signal` (WebSocket upgrade) to `127.0.0.1:4872`. Managed by `waterconsole.service`.

## Run locally

```bash
npm install
npm start          # http://localhost:4872
npm test           # signaling + static self-check
```

Open the URL, pick a game from the catalog, then open the controller link on a phone (or scan/enter the room code on `controller.html`). Game traffic goes over WebRTC when possible; if P2P fails, the server relays messages over WebSocket.

## Game catalog

The screen loads `/api/games`, which caches `https://www.airconsole.com/games` for 10 minutes and normalizes each entry: `http` → `https`, filters unavailable games, and appends `screen.html` to the `live` URL. Clicking a game opens its card; **Играть** embeds the game and tells connected phones to load `controller.html` from the same build.

No game download is needed: AirConsole's CDN allows iframing. If a host ever blocks it, download the build into `public/games/<name>/` and use a local URL.

## How compatibility works

`airconsole.js` is only a `postMessage` bridge: it emits `ready`, `set`, `message` to the parent frame and consumes `ready`, `update`, `message`, `profile` etc. from it. This project implements the parent side, so unmodified games work even when they load their own SDK from airconsole.com. A local copy of SDK 1.9.0 is in `public/airconsole.js` for the bundled demo.

Currently stubbed: persistent data, high scores, profiles, ads, premium. They answer with empty values instead of contacting N-Dream.

## Stack

- `server.mjs` — static files, WebSocket signaling rooms, catalog endpoint. Only dependency: `ws`.
- `public/screen.html` — Material 3 dark lobby, catalog, game host frame.
- `public/controller.html` — phone controller: room-code join, waiting state, full-screen game frame.
- `public/airconsole.js` — SDK 1.9.0 copy used by the bundled demo game.

## Limits

- Multiple controllers per room are supported; device IDs are assigned on join and freed on leave.
- Original airconsole.com controller page is not supported: it only talks to N-Dream servers.
- STUN uses Google's public server; self-host a STUN/TURN for reliable NAT traversal.
