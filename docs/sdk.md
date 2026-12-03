# Совместимость с AirConsole SDK (`airconsole.js`)

В `public/airconsole.js` лежит локальная копия AirConsole API 1.9.0 (используется в `public/demo/`). Игры, подключающие `airconsole.js` с CDN AirConsole, работают по тому же `postMessage`-протоколу с родительским окном (`screen.html` / `game.html` / `controller.html`).

## Что поддержано полностью

### Инициализация и жизненный цикл
- `new AirConsole(opts)` — отправка `ready` родителю и получение `{ action: 'ready', device_id, devices, code, server_time_offset: 0 }`.
- `onReady(code)`
- `onConnect(device_id)` — срабатывает при подключении контроллера (установке `location`).
- `onDisconnect(device_id)` — срабатывает при уходе контроллера (`device_data: null`).
- `getDeviceId()`, `getMasterControllerDeviceId()`, `getControllerDeviceIds()`
- `getServerTime()` (`server_time_offset: 0`)

### Обмен сообщениями
- `message(device_id, data)`
- `broadcast(data)`
- `onMessage(device_id, data)`

### Состояния и игроки
- `setCustomDeviceState(data)` / `setCustomDeviceStateProperty(key, value)` / `getCustomDeviceState(device_id)`
- `onCustomDeviceStateChange(device_id, custom_data)`
- `onDeviceStateChange(device_id, device_data)`
- `setActivePlayers(max_players)` / `getActivePlayerDeviceIds()`
- `convertPlayerNumberToDeviceId(player_number)` / `convertDeviceIdToPlayerNumber(device_id)`
- `onActivePlayersChange(player_number)`

### Устройство и навигация
- `vibrate(time)` — пробрасывается на контроллеры и вызывает `navigator.vibrate(time)`.
- `onDeviceMotion(data)` — проброс событий `motion` с контроллера.
- `navigateHome()` / `navigateTo(url)` — переключает `controller.html` на соответствующий URL контроллера.
- `getLanguage(device_id)` — возвращает `'ru'`.

## Что заглушено или не поддерживается

WaterConsole не обращается к бэкенду N-Dream, поэтому облачные и монетизационные функции возвращают безопасные пустые значения:

| Функция / группа | Методы SDK | Поведение в WaterConsole |
| --- | --- | --- |
| **Persistent data** | `requestPersistentData()`, `storePersistentData()` | Хост сразу отвечает `{ action: 'persistentrequest', data: {} }` и `{ action: 'persistentstore', uid }` без сохранения |
| **High scores** | `requestHighScores()`, `storeHighScore()` | Хост отвечает `{ action: 'highscores', highscores: [] }` и `{ action: 'highscore', highscore: null }` |
| **Реклама** | `showAd()`, `onAdShow`, `onAdComplete` | Хост отвечает `{ action: 'ad', complete: false }` |
| **Профили и авторизация** | `getUID()`, `getNickname()`, `getProfilePicture()`, `isUserLoggedIn()`, `requestEmailAddress()`, `editProfile()` | Гостевые данные: `uid` = `'screen'` / `'guest-<id>'`, `nickname` = `'Screen'` / `'Игрок <id>'`, `auth: false`. Примечание: метод `getProfilePicture()` в вендорном `airconsole.js` 1.9.0 строит URL вида `https://www.airconsole.com/api/profile-picture?uid=...` |
| **Premium (Hero)** | `isPremium()`, `getPremiumDeviceIds()`, `onPremium()` | Для всех устройств `premium: false` |
| **Системные подсказки** | `setImmersiveState()`, `openExternalUrl()`, `setOrientation()` | Игнорируются хостом (`onSet` обрабатывает только ключи из таблицы выше) |
