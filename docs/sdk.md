# AirConsole SDK Compatibility (`airconsole.js`)

A local copy of AirConsole API 1.9.0 lives in `public/airconsole.js` (used by `public/demo/`). Games loading `airconsole.js` from AirConsole CDN talk over the exact same `postMessage` bridge to the WaterConsole parent frame.

## Supported

### Lifecycle and Devices
- `new AirConsole(opts)` — emits `ready` and receives `{ action: 'ready', device_id, devices, code, server_time_offset: 0 }`.
- `onReady(code)`, `onConnect(device_id)`, `onDisconnect(device_id)`
- `getDeviceId()`, `getMasterControllerDeviceId()`, `getControllerDeviceIds()`
- `getServerTime()` (`server_time_offset: 0`)

### Messaging
- `message(device_id, data)` (screen ↔ controller and controller ↔ controller)
- `broadcast(data)`
- `onMessage(device_id, data)`

### State and Players
- `setCustomDeviceState(data)` / `setCustomDeviceStateProperty(key, value)` / `getCustomDeviceState(device_id)`
- `onCustomDeviceStateChange(device_id, custom_data)` / `onDeviceStateChange(device_id, device_data)`
- `setActivePlayers(max_players)` / `getActivePlayerDeviceIds()`
- `convertPlayerNumberToDeviceId(player_number)` / `convertDeviceIdToPlayerNumber(device_id)`
- `onActivePlayersChange(player_number)`

### Hardware and Navigation
- `vibrate(time)` — forwarded to controllers (`navigator.vibrate(time)`).
- `onDeviceMotion(data)` — forwards `motion` events from controllers.
- `navigateHome()` / `navigateTo(url)` — switches controller iframe URL.
- `getLanguage(device_id)` — returns the active host language (`en` by default).

## Local instance features (feature-flagged)

Config: `data/config.json` (created automatically), public flags at `GET /api/config`, admin panel at `/admin`. `ads` is always `false`.

| Feature | SDK Methods | WaterConsole Behavior |
| --- | --- | --- |
| **Persistent data** | `requestPersistentData()`, `storePersistentData()` | When `persistentData` enabled: stored in server SQLite (`data/waterconsole.db`) per `gameId + uid`, limit `limits.persistBytesPerUidGame` (default 1MB). When disabled: returns empty. |
| **High scores** | `requestHighScores()`, `storeHighScore()` | When `highScores` enabled: stored locally per `gameId/level/version`, returned as local ranks. When disabled: empty. |
| **Ads** | `showAd()`, `onAdShow`, `onAdComplete` | Always `{ action: 'ad', complete: false }`. Never enabled. |
| **Profiles & Auth** | `getUID()`, `getNickname()`, `getProfilePicture()`, `isUserLoggedIn()`, `requestEmailAddress()`, `editProfile()` | Controller gets stable guest `uid` in localStorage (`stableGuestUid` flag) and sends it in hello; screen uses it as device uid. Optional instance accounts (`/api/auth/*`) can be linked to guest uid. Real AirConsole profile/auth/email/premium remain unsupported. |
| **Premium (Hero)** | `isPremium()`, `getPremiumDeviceIds()`, `onPremium()` | `premium: false` for all devices. |
| **System hints** | `setImmersiveState()`, `openExternalUrl()`, `setOrientation()` | Mostly ignored by host; `externalUrls` flag reserved for future gating. |
