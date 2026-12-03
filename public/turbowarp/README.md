# WaterConsole Extension for TurboWarp

Unsandboxed extension `airconsole.js` lets you build WaterConsole screen and controller games directly in TurboWarp (or pair a TurboWarp screen with the standard phone `controller.html`).

Extension URL:

```text
https://vi2.hs.vc/abcd/waterconsole/turbowarp/airconsole.js
```

A starter template [template.sb3](./template.sb3) with the extension preconfigured is included.

## Loading in TurboWarp

1. Open [TurboWarp Editor](https://turbowarp.org/editor.html) (or load [template.sb3](./template.sb3)).
2. Click **Add Extension** → **Custom Extension** → **URL**.
3. Enter `https://vi2.hs.vc/abcd/waterconsole/turbowarp/airconsole.js`.
4. Check **Run extension without sandbox** and click **Load**.

> The extension communicates over `wss://vi2.hs.vc/abcd/waterconsole/signal` (`relay`), so it works behind NAT without TURN. When packaged and embedded inside WaterConsole's `screen.html` iframe, it automatically bridges via `window.parent.postMessage`.

## Blocks (`id: waterconsole`)

- **General & Events:** role selector (`screen` | `controller`), signaling server URL, connection status, `when device connected` / `when device disconnected` / `when message received` hat blocks.
- **Screen:** open room with code, room code, controller count, active players list/setter, send JSON to player / broadcast, connected/disconnected device ID, device state getter/setter, open game URL, vibrate player.
- **Controller:** connect with room code, my ID, send JSON data, received data / sender ID, vibrate self, JSON field helper.

## Packaging via TurboWarp Packager

1. Save `screen.sb3` (and optionally `controller.sb3`).
2. Package in [TurboWarp Packager](https://packager.turbowarp.org/) as **Plain HTML** (`screen.html` / `controller.html`) with the unsandboxed extension URL preserved.
3. Place the output in `/root/waterconsole/public/games/<slug>/` to see it under the **WaterConsole** tab or launch via `/p?g=games/<slug>/screen.html`.
