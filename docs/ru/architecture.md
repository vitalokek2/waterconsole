# Архитектура и протокол

## Общая схема

```text
+------------------+        iframe / postMessage        +---------------------+
|  Игровой экран   | <--------------------------------> |    public/screen.html    |
| (screen.html или |   (через public/game.html в popup) |  (хост комнаты, API)     |
|  сторонний CDN)  |                                    +---------------------+
+------------------+                                       ^               ^
                                          WebSocket /signal|               | WebRTC DataChannel
                                          (hello, signal,  |               | (или relay по WS,
                                           relay, left)    v               |  если P2P не встал)
                                                    +------------+         |
                                                    | server.mjs |         |
                                                    +------------+         |
                                                           ^               |
                                                           | WebSocket     v
+------------------+        iframe / postMessage        +---------------------+
| Контроллер игры  | <--------------------------------> | public/controller.html|
| (controller.html)|                                    |  (клиент игрока)     |
+------------------+                                    +---------------------+
```

### Компоненты

- `server.mjs` — раздаёт статику из `public/`, отдаёт `screen.html` на `/`, `/p` и `/g`, рендерит документацию на `/docs` (через `public/docs.html` и `/docs/*.md`), отдаёт `/api/local-games`, кэширует `/api/games`, ведёт комнаты WebSocket-сигналинга `/signal` и ретранслирует `relay`-сообщения.
- `public/screen.html` — лобби, каталог игр, управление комнатой (`code`), эмуляция родительского окна AirConsole (`devices[0]` = экран, `devices[1..N]` = контроллеры), запуск игры в `#frame` или в отдельном окне `public/game.html`.
- `public/game.html` — тонкая popup-обёртка для выноса игры в отдельное окно. Проксирует `postMessage` между `iframe` игры и `window.opener` (`screen.html`) с проверкой `origin`.
- `public/console.html` — консольный TV-режим (`/console`, `/tv`): интерфейс с управлением от телефона-пульта, клавиатуры и локального пульта.
- `public/controller.html` — страница контроллера для телефона (в режиме консоли показывает D-Pad / A / B пульт для навигации по меню, затем игру; также используется в `#localPad` или popup-окне).

## WebRTC DataChannel и WebSocket relay

1. При подключении к `/signal` клиент шлёт `{ type: 'hello', role: 'screen' | 'controller', code }`.
2. Сервер создаёт или находит комнату `code`. Когда в комнате есть и экран, и контроллер, экран получает `{ type: 'peer', id }`.
3. `screen.html` создаёт `RTCPeerConnection` (`stun:stun.l.google.com:19302`) и `DataChannel('ac')`, после чего отправляет SDP offer и ICE-кандидаты через `{ type: 'signal', to, data }`.
4. `controller.html` отвечает `answer` и ICE-кандидатами.
5. Если `DataChannel` открылся, `activate()` на экране назначает `deviceId` и отправляет игровые сообщения напрямую через `ch.send(...)`.
6. Если за **4 секунды** DataChannel не открылся (симметричный NAT, фаервол, отсутствие TURN), `activate()` всё равно активирует контроллер и `sendToPeer()` автоматически переходит на `{ type: 'relay', to, data }` через WebSocket-сервер (`server.mjs`).

## Протокол сообщений

### 1. Сигналинг (`server.mjs` `/signal`)

| Направление | Сообщение | Назначение |
| --- | --- | --- |
| client → server | `{ type: 'hello', role, code }` | Регистрация экрана или контроллера в комнате |
| server → screen | `{ type: 'peer', id }` | Подключился контроллер с signaling ID `id` |
| client ↔ server ↔ peer | `{ type: 'signal', to?, data }` | Обмен SDP offer/answer и ICE-кандидатами |
| screen → server → peer | `{ type: 'relay', to, data }` | Фолбэк-доставка сообщения контроллеру (`from: 'screen'`) |
| peer → server → screen | `{ type: 'relay', data }` | Фолбэк-доставка сообщения экрану (`from: id`) |
| peer → server | `{ type: 'bye' }` | Явный выход контроллера |
| server → screen | `{ type: 'left', id }` | Контроллер отключился |
| server → peers | `{ type: 'screen-left' }` | Экран закрыл соединение, комната удалена |

### 2. Хост ↔ контроллер (`DataChannel` / `relay` payload `type: 'ac'`)

| Направление | `action` | Поля | Описание |
| --- | --- | --- | --- |
| screen → controller | `lobby` | `deviceId?`, `code` | Игра не запущена (или выход в лобби) |
| screen → controller | `session` | `deviceId`, `code`, `devices`, `gameName`, `gameLocation`, `gameLink` | Запуск игры и передача таблицы устройств |
| screen → controller | `update` | `device_id`, `device_data` | Обновление состояния устройства (подключение, отключение `null`, `custom`, `players`) |
| screen ↔ controller | `message` | `from`, `data` | Игровое сообщение `airconsole.message()` / `broadcast()` |
| screen → controller | `vibrate` | `time` | Вибрация через `navigator.vibrate(time)` |
| screen → controller | `navigate` | `url` | Переключение URL контроллера (при `navigateHome` / `navigateTo`) |
| controller → screen | `set` | `key: 'custom'`, `value`, `from` | Обновление `custom`-состояния контроллера |
| controller → screen | `motion` | `data`, `from` | Данные акселерометра/гироскопа (`device_motion`) |

### 3. Игра ↔ хост (`postMessage` от `airconsole.js`)

| Направление | `action` | Детали |
| --- | --- | --- |
| iframe → host | `ready` | Игра загружена (`location`). Хост отвечает `{ action: 'ready', device_id, devices, code, server_time_offset: 0 }` |
| iframe → host | `message` | `{ to?, data }` — отправка сообщения контроллеру/экрану |
| iframe → host | `set` | `{ key, value }` — обработка ниже |

Таблица поддерживаемых `key` для `{ action: 'set', key, value }` на стороне `screen.html`:

| `key` | Реакция хоста |
| --- | --- |
| `custom` | Обновляет `devices[id].custom` и рассылает `{ action: 'update', device_id, device_data: { ..., _is_custom_update: true } }` |
| `players` | Обновляет `devices[0].players` и рассылает `{ action: 'update', device_id: 0, device_data: { ..., _is_players_update: true } }` |
| `vibrate` | Отправляет контроллерам `{ type: 'ac', action: 'vibrate', time: value }` |
| `home` | Отправляет контроллерам `{ type: 'ac', action: 'navigate', url: value }` |
| `persistentrequest` | Заглушка: отвечает игре `{ action: 'persistentrequest', data: {} }` |
| `persistentstore` | Заглушка: отвечает игре `{ action: 'persistentstore', uid: value?.uid }` |
| `highscores` | Заглушка: отвечает игре `{ action: 'highscores', highscores: [] }` |
| `highscore` | Заглушка: отвечает игре `{ action: 'highscore', highscore: null }` |
| `ad` | Заглушка: отвечает игре `{ action: 'ad', complete: false }` |

## Таймауты

| Компонент | Таймаут | Назначение |
| --- | --- | --- |
| `screen.html` | `4000 мс` (4 с) | Активация peer и переход на WebSocket relay, если WebRTC DataChannel не открылся |
| `screen.html` | `30000 мс` (30 с) | Скрытие оверлея загрузки игры (`#gameLoading`), если игра не прислала `ready` |
| `screen.html` | `2500 мс` (2.5 с) | Переподключение WebSocket сигналинга после обрыва |
| `screen.html` | `500 мс` / `1000 мс` | Проверка закрытия popup-окна игры (`state.host`) / локального контроллера (`state.padWin`) |
| `controller.html` | `7000 мс` (7 с) | Ожидание ответа экрана до показа «Экран не найден» |
| `controller.html` | `10000 мс` (10 с) | Скрытие оверлея загрузки контроллера (`#gameLoading`) |
| `controller.html` | `1500 мс` / `2500 мс` / `800 мс` | Переподключение WS во время игры / в ожидании / после `screen-left` |
| `server.mjs` | `10 мин` (600 000 мс) | TTL кэша каталога игр; запрос к `airconsole.com` имеет таймаут `20000 мс` (20 с) |
