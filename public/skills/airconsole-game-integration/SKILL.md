---
name: airconsole-game-integration
description: >-
  Integrate AirConsole / WaterConsole smartphone-controller multiplayer into HTML5,
  Canvas, Phaser, Godot/Unity WebGL, or existing web games, and optionally package
  them as .wac archives. Use when adding AirConsole SDK support (screen.html and
  controller.html), wiring controller inputs, syncing game/player state, or adapting
  a single-screen local multiplayer game for phone controllers.
---

# AirConsole / WaterConsole Game Integration

Integrate local multiplayer with smartphone controllers using the standard AirConsole `postMessage` SDK (`airconsole-1.9.0.js`), compatible with both AirConsole and self-hosted WaterConsole rooms.

## 1. Required File Layout

Place the host screen and phone controller side by side in the same folder:

```text
my-game/
├── screen.html       # TV / host display (device_id = 0)
├── controller.html   # Phone controller UI (device_id >= 1)
├── manifest.json     # Optional metadata for WaterConsole .wac packages
└── cover.svg         # Optional cover art (png/jpg/webp/svg)
```

- **Sibling URL rule**: Both AirConsole and WaterConsole derive the controller URL by replacing `screen.html` with `controller.html` in the same directory. Keep both files as siblings.
- **SDK script tag**:
  - Online / AirConsole-compatible: `<script src="https://www.airconsole.com/api/airconsole-1.9.0.js"></script>`
  - Fully offline `.wac` package hosted on WaterConsole (`/wac/<slug>/screen.html`): `<script src="../../airconsole.js"></script>`
  - Never include more than one `api/airconsole-*.js` script per HTML document (the SDK alerts and aborts silencing detection).

---

## 2. Screen Integration (`screen.html`)

Initialize `AirConsole` once the DOM / engine is ready:

```js
const ac = new AirConsole({
  synchronize_time: false,
  silence_inactive_players: true,
});

ac.onReady = (code) => {
  // Sync players already in the room before the game loaded
  for (const id of ac.getControllerDeviceIds()) {
    addOrUpdatePlayer(id);
  }
  ac.setCustomDeviceState({ phase: 'lobby' });
};

ac.onConnect = (deviceId) => {
  addOrUpdatePlayer(deviceId);
};

ac.onDisconnect = (deviceId) => {
  markPlayerOffline(deviceId);
};

ac.onDeviceProfileChange = (deviceId) => {
  updatePlayerLabel(deviceId, ac.getNickname(deviceId));
};

ac.onCustomDeviceStateChange = (deviceId, customData) => {
  if (deviceId > 0) handlePlayerState(deviceId, customData);
};

ac.onMessage = (deviceId, data) => {
  handlePlayerInput(deviceId, data);
};
```

### Key Screen Rules
1. **Never assume consecutive `device_id`s**: Players can join, leave, or be reassigned to different slots (`P1`, `P2`, ...) by the host. Map `device_id` dynamically or use `ac.setActivePlayers(maxPlayers)` when starting a round and map via `ac.convertDeviceIdToPlayerNumber(deviceId)` / `ac.convertPlayerNumberToDeviceId(playerNum)`.
2. **Wait for `onReady`**: Do not call `broadcast()`, `message()`, `setActivePlayers()`, or `setCustomDeviceState()` before `onReady` fires (`ac.device_id` is `undefined` until then).
3. **Graceful disconnect handling**: Do not reload the screen or immediately wipe match state if one controller briefly drops; pause or keep the slot resumable if the player reconnects.
4. **Broadcast screen phase**: Store match phase (`lobby`, `playing`, `gameover`), player slot assignments, or scores in `ac.setCustomDeviceState(...)` so controllers joining mid-game render the right UI automatically.

---

## 3. Controller Integration (`controller.html`)

Initialize `AirConsole` with orientation and mobile-friendly touch handling:

```js
const ac = new AirConsole({
  orientation: AirConsole.ORIENTATION_LANDSCAPE, // or ORIENTATION_PORTRAIT
  setup_document: true,
});

ac.onReady = () => {
  syncFromScreen(ac.getCustomDeviceState(AirConsole.SCREEN));
};

ac.onCustomDeviceStateChange = (deviceId, customData) => {
  if (deviceId === AirConsole.SCREEN) syncFromScreen(customData);
};

ac.onActivePlayersChange = (playerNumber) => {
  // undefined = spectator / waiting; 0, 1, ... = active player slot
  renderPlayerBadge(playerNumber, ac.getNickname());
};

ac.onMessage = (fromId, data) => {
  if (fromId === AirConsole.SCREEN) handleScreenEvent(data);
};
```

### Low-Latency Mobile Input Rules
- Use **Pointer Events** (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) rather than `click` or separate `touchstart`/`mousedown` handlers.
- Add `touch-action: none; user-select: none; -webkit-user-select: none;` on interactive controller buttons and joysticks to prevent accidental zoom, scroll, or text selection.
- **Throttle continuous controls** (analog sticks, accelerometers, sliders) to ~20–30 Hz or send only when deltas exceed a small threshold (e.g. `0.03`).
- Avoid sending messages on controller before `onReady`. Guard `navigator` APIs and call `ac.vibrate(ms)` from the screen if haptic feedback is wanted (`controller.html` executes `navigator.vibrate` when supported).

---

## 4. Choosing `message` vs `custom` DeviceState

| Data Type | API | Why |
| --- | --- | --- |
| Button press/release, stick vector, swipe, hit event | `ac.message(id, data)` / `ac.broadcast(data)` | Low-overhead event stream; not replayed to late joiners |
| Match phase (`lobby`/`playing`), team/color choice, ready flag, player score | `ac.setCustomDeviceState(obj)` / `setCustomDeviceStateProperty(k, v)` | Automatically available via `getCustomDeviceState(id)` to screens/controllers that load late or swap slots |

Always keep `custom` state JSON-serializable and compact (< 4 KB). Never mutate `custom` state every animation frame.

---

## 5. Adapting Existing Keyboard / Mouse Games

When retrofitting an existing single-screen game (Canvas, Phaser, Godot, Unity WebGL):
1. Create a lightweight input bridge mapping each active `device_id` (or `playerNumber`) to virtual keys/axes instead of reading `window.KeyboardEvent` globally.
2. Mirror controller action packets (`{ type: 'btn', key: 'jump', down: true }` or `{ type: 'axis', x, y }`) directly into that per-player input state object.
3. Clear held virtual buttons for a `device_id` inside `onDisconnect(device_id)` so a disconnected player never gets stuck holding Move/Fire.
4. Keep keyboard fallback optional for solo debugging on desktop, while giving connected AirConsole controllers priority.

---

## 6. Cloud / Platform Feature Fallbacks

WaterConsole and offline hosts do not talk to N-Dream's backend. Keep these optional with safe fallbacks:
- `isPremium()` / `onPremium()`: Do not lock core gameplay behind AirConsole Hero checks.
- `showAd()`: Always advance game flow in `onAdComplete` even when `complete === false`.
- `requestPersistentData()` / `storePersistentData()` / `requestHighScores()`: Treat empty `{}` / `[]` responses gracefully (you may mirror saves in screen-side `localStorage` as fallback).
- `getNickname(id)`: Expect default values like `"Player 1"` or guest names; guard missing `devices[id]`.

---

## 7. Optional Packaging as `.wac` (WaterConsole Archive)

To bundle the game into a single self-contained file uploadable to WaterConsole:
1. Optional `manifest.json` at the archive root:
```json
{
  "name": "My Game",
  "description": "2-4 player party game.",
  "author": "Studio",
  "min": 1,
  "max": 4,
  "category": "pvp",
  "cover": "cover.svg",
  "screen": "screen.html"
}
```
2. Zip the game files (`screen.html`, `controller.html`, `manifest.json`, optional `cover.*`, and assets) using Store (`-0`) or Deflate (`-9`), keeping total size under 50 MB, and name the archive `<slug>.wac`.

---

## 8. Integration Verification Checklist

Before finishing integration, verify all of these cases:
- [ ] `screen.html` and `controller.html` are siblings in the same directory and load without 404 or console errors.
- [ ] Controller sends inputs only after `onReady` and clears stuck inputs on `onDisconnect`.
- [ ] Joining **before** game launch, **during** gameplay, and after a host **slot reassignment** (`P1 <-> P2`) works without reload or frozen controls.
- [ ] Game works when `isPremium()` is `false` and `persistentrequest` returns `{}`.
