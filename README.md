# WaterConsole

AirConsole-compatible game host. Original games built against `airconsole.js` run in an iframe or a separate popup window; the screen and phones talk over WebRTC DataChannel when P2P is available, with WebSocket relay fallback. The server does static files, signaling, catalog and fallback relay.

Documentation: [docs/README.md](./docs/README.md) (architecture, deploy, games & links, SDK compatibility).

## Deployed instance

`https://vi2.hs.vc/abcd/waterconsole/` — nginx proxies static files and `/abcd/waterconsole/signal` (WebSocket upgrade) to `127.0.0.1:4872`. Managed by `waterconsole.service`.

## Run locally

```bash
npm install
npm start          # http://localhost:4872
npm test           # signaling + static self-check
```

Open the URL, pick a game from the catalog (or open a direct link), then open the controller link on a phone (or scan/enter the room code on `controller.html`, or use the local gamepad panel / popup window). Game traffic goes over WebRTC when possible; if P2P fails, the server relays messages over WebSocket.

## Game links and popup window

- **Direct game links:** `/p?g=<id|url>` (and `/g?g=...`) opens a game directly from the URL or via the lobby input field (supports catalog IDs, `airconsole.com/play/...` links, and external `screen.html` URLs).
- **Separate game window:** clicking the popup button in the player bar opens `public/game.html`, running the game in a dedicated window while keeping the lobby's signaling and WebRTC/relay session alive. Closing the popup returns the game to the embedded frame.

## Game catalog

The screen loads `/api/games`, which caches `https://www.airconsole.com/games` for 10 minutes and normalizes each entry: `http` → `https`, filters unavailable games, and appends `screen.html` to the `live` URL. Clicking a game opens its card; **Играть** embeds the game and tells connected phones to load `controller.html` from the same build.

No game download is needed: AirConsole's CDN allows iframing. If a host ever blocks it, download the build into `public/games/<name>/` and open `games/<name>/screen.html`.

## TurboWarp extension

Build custom screen & controller games in TurboWarp using the unsandboxed extension at `public/turbowarp/airconsole.js` (`https://vi2.hs.vc/abcd/waterconsole/turbowarp/airconsole.js`). See [public/turbowarp/README.md](./public/turbowarp/README.md) for blocks, setup, and packaging instructions.

## How compatibility works

`airconsole.js` is only a `postMessage` bridge: it emits `ready`, `set`, `message` to the parent frame and consumes `ready`, `update`, `message`, `profile` etc. from it. This project implements the parent side, so unmodified games work even when they load their own SDK from airconsole.com. A local copy of SDK 1.9.0 is in `public/airconsole.js` for the bundled demo. See [docs/sdk.md](./docs/sdk.md) for the exact supported and stubbed APIs.

## Stack

- `server.mjs` — static files, `/p` and `/g` game link routes, WebSocket signaling rooms, catalog endpoint. Only dependency: `ws`.
- `public/screen.html` — Material 3 dark lobby, catalog (AirConsole & WaterConsole tabs, 24 per page), game host frame, local gamepad.
- `public/console.html` — TV / Console Mode (`/console`, `/tv`): Big-Picture UI controlled from the phone remote (`controller.html`) or keyboard, with local pad fallback.
- `public/game.html` — popup window wrapper forwarding `postMessage` between the game iframe and `window.opener`.
- `public/controller.html` — phone controller: room-code join, waiting state, full-screen game frame.
- `public/turbowarp/` — unsandboxed TurboWarp extension and guide.
- `public/airconsole.js` — SDK 1.9.0 copy used by the bundled demo game.

## Admin, saves, accounts

- Admin panel: `/admin`. Password generated on first start and printed to logs; stored in `data/admin.json` (gitignored).
- Feature flags in `data/config.json`: `persistentData`, `highScores`, `accounts`, `stableGuestUid`, `deviceMotion`, `playerSilencing`, `externalUrls`, `rateLimit`; `ads` always off.
- Persistent data/high scores stored in `data/waterconsole.db` (SQLite, no extra deps) per `gameId + uid`.
- Controllers get a stable guest `uid` in `localStorage` and send it in hello; screen uses it for saves.
- Optional instance accounts: `/api/auth/register|login|logout|me` (cookie session, scrypt password hash).

## Limits

- Multiple controllers per room are supported; device IDs are assigned on join and freed on leave.
- Original airconsole.com controller page is not supported: it only talks to N-Dream servers.
- STUN uses Google's public server (`stun:stun.l.google.com:19302`); WebSocket relay kicks in after 4 s when P2P cannot connect.
