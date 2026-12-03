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

## Stubbed or Unsupported

WaterConsole does not contact N-Dream's backend, so cloud and monetization calls receive safe empty responses:

| Feature | SDK Methods | WaterConsole Behavior |
| --- | --- | --- |
| **Persistent data** | `requestPersistentData()`, `storePersistentData()` | Immediately returns `{ action: 'persistentrequest', data: {} }` / `{ action: 'persistentstore', uid }` without saving |
| **High scores** | `requestHighScores()`, `storeHighScore()` | Returns `{ action: 'highscores', highscores: [] }` / `{ action: 'highscore', highscore: null }` |
| **Ads** | `showAd()`, `onAdShow`, `onAdComplete` | Immediately replies `{ action: 'ad', complete: false }` |
| **Profiles & Auth** | `getUID()`, `getNickname()`, `getProfilePicture()`, `isUserLoggedIn()`, `requestEmailAddress()`, `editProfile()` | Guest values (`uid`: `'screen'` / `'guest-<id>'`, `auth: false`). Note: `getProfilePicture()` in vendored SDK 1.9.0 builds an `airconsole.com` URL |
| **Premium (Hero)** | `isPremium()`, `getPremiumDeviceIds()`, `onPremium()` | `premium: false` for all devices |
| **System hints** | `setImmersiveState()`, `openExternalUrl()`, `setOrientation()` | Ignored by host |
