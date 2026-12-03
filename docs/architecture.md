# Architecture and Protocol

## Overview

```text
+------------------+        iframe / postMessage        +---------------------+
|   Game Screen    | <--------------------------------> |  public/screen.html |
| (local or CDN)   |   (or via public/game.html popup)  |  / console.html     |
+------------------+                                    +---------------------+
                                                           ^               ^
                                          WebSocket /signal|               | WebRTC DataChannel
                                          (hello, signal,  |               | (or WS relay if
                                           relay, left)    v               |  P2P fails)
                                                    +------------+         |
                                                    | server.mjs |         |
                                                    +------------+         |
                                                           ^               |
                                                           | WebSocket     v
+------------------+        iframe / postMessage        +---------------------+
| Game Controller  | <--------------------------------> | public/controller.html|
| (controller.html)|                                    | (remote / gamepad)  |
+------------------+                                    +---------------------+
```

### Components

- `server.mjs` — serves static files from `public/`, maps `/` `/p` `/g` to `screen.html`, `/console` `/tv` to `console.html`, serves `/docs` (`public/docs.html` and `/docs/*.md`), exposes `/api/local-games` and cached `/api/games`, and runs WebSocket signaling & relay on `/signal`.
- `public/screen.html` — lobby, AirConsole/WaterConsole catalog (24 cards per page), room management (`code`), parent-window AirConsole host (`devices[0]` = screen, `devices[1..N]` = controllers), embedded `#frame` or `public/game.html` popup.
- `public/console.html` — TV / Console Mode (`/console`, `/tv`): fullscreen Big-Picture UI controllable from the phone remote, keyboard, or local pad.
- `public/game.html` — lightweight popup wrapper forwarding `postMessage` between the game `iframe` and `window.opener` with origin validation.
- `public/controller.html` — phone controller: shows a D-pad/A/B remote in Console Mode lobby, and loads the game's `controller.html` fullscreen once a game starts. Also used for `#localPad` and its popup window.

## WebRTC DataChannel and WebSocket Relay

1. On `/signal`, each client sends `{ type: 'hello', role: 'screen' | 'controller', code }`.
2. The server creates or looks up room `code` and notifies the screen with `{ type: 'peer', id }`.
3. `screen.html` / `console.html` creates an `RTCPeerConnection` (`stun:stun.l.google.com:19302`) and a `DataChannel('ac')`, exchanging SDP offer/answer and ICE candidates via `{ type: 'signal', to, data }`.
4. Once `DataChannel` opens, `activate()` assigns `deviceId` and exchanges game traffic directly over `ch.send(...)`.
5. If `DataChannel` does not open within **4 seconds** (symmetric NAT, strict firewall, no TURN), `activate()` activates the controller anyway and `sendToPeer()` routes messages via `{ type: 'relay', to, data }` over WebSocket.

## Message Protocol

### 1. Signaling (`server.mjs` `/signal`)

| Direction | Message | Purpose |
| --- | --- | --- |
| client → server | `{ type: 'hello', role, code }` | Join room as `screen` or `controller` |
| server → screen | `{ type: 'peer', id }` | Controller joined with signaling ID `id` |
| client ↔ server ↔ peer | `{ type: 'signal', to?, data }` | SDP offer/answer and ICE candidates |
| screen → server → peer | `{ type: 'relay', to, data }` | Relay payload to controller (`from: 'screen'`) |
| peer → server → screen | `{ type: 'relay', data }` | Relay payload to screen (`from: id`) |
| peer → server | `{ type: 'bye' }` | Explicit controller disconnect |
| server → screen | `{ type: 'left', id }` | Controller disconnected |
| server → peers | `{ type: 'screen-left' }` | Screen closed, room removed |

### 2. Host ↔ Controller (`DataChannel` / `relay` payload `type: 'ac'`)

| Direction | `action` | Fields | Description |
| --- | --- | --- | --- |
| screen → controller | `lobby` | `deviceId?`, `code`, `mode?` | Return to lobby (or `mode: 'console'` remote) |
| screen → controller | `console_state` | `tabLabel`, `focusTitle` | Live focused title update for Console Mode remote |
| controller → screen | `console_nav` | `key` | Remote button (`up`, `down`, `left`, `right`, `ok`, `back`, `tab`, `prev_page`, `next_page`) |
| screen → controller | `session` | `deviceId`, `code`, `devices`, `gameName`, `gameLocation`, `gameLink` | Launch game and share device table |
| screen → controller | `update` | `device_id`, `device_data` | Device state change (join, leave `null`, `custom`, `players`) |
| screen ↔ controller | `message` | `from`, `to?`, `data` | Game message (`message()` / `broadcast()`) |
| screen → controller | `vibrate` | `time` | Trigger `navigator.vibrate(time)` |
| screen → controller | `navigate` | `url` | Switch controller iframe URL |
| controller → screen | `set` | `key: 'custom'`, `value` | Update controller custom state |
| controller → screen | `motion` | `data` | Device motion sensor data |

### 3. Game ↔ Host (`postMessage` from `airconsole.js`)

| Direction | `action` | Details |
| --- | --- | --- |
| iframe → host | `ready` | Game loaded (`location`). Host replies `{ action: 'ready', device_id, devices, code, server_time_offset: 0 }` |
| iframe → host | `message` | `{ to?, data }` — deliver message to device or broadcast |
| iframe → host | `set` | `{ key, value }` — handled per table below |

Supported `key` values for `{ action: 'set', key, value }`:

| `key` | Host behavior |
| --- | --- |
| `custom` | Updates `devices[id].custom` and broadcasts `{ action: 'update', device_id, device_data: { ..., _is_custom_update: true } }` |
| `players` | Updates `devices[0].players` and broadcasts `{ action: 'update', device_id: 0, device_data: { ..., _is_players_update: true } }` |
| `vibrate` | Sends `{ type: 'ac', action: 'vibrate', time: value }` to controllers |
| `home` | Sends `{ type: 'ac', action: 'navigate', url: value }` to controllers |
| `persistentrequest` | Stub: replies `{ action: 'persistentrequest', data: {} }` |
| `persistentstore` | Stub: replies `{ action: 'persistentstore', uid: value?.uid }` |
| `highscores` | Stub: replies `{ action: 'highscores', highscores: [] }` |
| `highscore` | Stub: replies `{ action: 'highscore', highscore: null }` |
| `ad` | Stub: replies `{ action: 'ad', complete: false }` |

## Timeouts

| Component | Timeout | Purpose |
| --- | --- | --- |
| `screen.html` / `console.html` | `4000 ms` | Fallback to WebSocket relay if WebRTC DataChannel has not opened |
| `screen.html` / `console.html` | `30000 ms` | Hide loading overlay if game does not emit `ready` |
| `screen.html` / `console.html` | `2500 ms` | Reconnect signaling WebSocket after close |
| `screen.html` / `console.html` | `500 ms` / `1000 ms` | Poll `closed` state of popup game window / local pad window |
| `controller.html` | `7000 ms` | Wait for screen response before showing "Screen not found" |
| `controller.html` | `10000 ms` | Hide controller iframe loading overlay |
| `controller.html` | `1500 ms` / `2500 ms` / `800 ms` | WS reconnect delays (in-game / waiting / after `screen-left`) |
| `server.mjs` | `10 min` | Catalog cache TTL; upstream fetch timeout is `20000 ms` |
