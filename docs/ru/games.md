# Каталог игр, ссылки и локальные игры

## Каталог `/api/games`

`server.mjs` запрашивает `CATALOG_URL` (по умолчанию `https://www.airconsole.com/games`) и кэширует результат в памяти на 10 минут (`Cache-Control: public, max-age=300`). При сбое внешнего API, если в памяти уже есть прошлый снимок каталога, сервер отдаёт stale-кэш с заголовком `x-catalog-stale: 1` и `cache-control: no-store`; если кэша нет — `502 { "error": "catalog_unavailable" }`.

### Нормализация записи игры

Из ответа AirConsole отбираются игры, у которых есть `name`, `is_available !== false` и строковый `live`. Список сортируется по `ranking` и преобразуется в формат:

```json
{
  "id": "com.yellowdot.letscooktogether",
  "name": "Let's Cook Together",
  "description": "...",
  "author": "Yellow Dot Games",
  "min": 2,
  "max": 2,
  "category": "coop",
  "cover": "https://...",
  "screen": "https://.../screen.html",
  "landing": "https://www.airconsole.com/play/..."
}
```

Правила нормализации в `server.mjs`:
- `http:` в `live` и `cover` заменяется на `https:`, протокол-относительные `//` — на `https://`.
- К `live` дописывается `screen.html` (со слешем, если его нет).
- `landing_url` преобразуется в абсолютный URL относительно `https://www.airconsole.com`.
- Для контроллеров `screen.html` и `controller.html` заменяют суффикс `screen.html` на `controller.html`.

## Ссылки на игры и `/p?g=`

`server.mjs` отдаёт `public/screen.html` для путей `/`, `/p` и `/g`.

Поддерживаются форматы ввода в поле «Ссылка на игру или ID» и в query-параметре `?g=` (или `?game=`):
- Точный ID игры из каталога (`ch.chessclub.airpegasus`).
- Ссылка на страницу игры AirConsole (`https://www.airconsole.com/play/...` или `/play/...`).
- Прямой URL на `.../screen.html` (или домен/папка без `screen.html` — дописывается автоматически).
- `http://` автоматически повышается до `https://` (кроме `localhost` и `127.0.0.1`).
- Если каталог недоступен (офлайн-фолбэк), прямые URL-ссылки в `/p?g=https://...` всё равно запускаются; для ID показывается уведомление без падения страницы.

## Вкладки, пагинация и своя карточка (`+`)

В лобби (`public/screen.html`) каталог разделён на две вкладки:
- **AirConsole** — каталог `/api/games` с постраничным выводом по **24 карточки** на страницу (чтобы не загружать все 180 обложек сразу), фильтрацией по категориям и поиском.
- **WaterConsole** — локальные игры с сервера (`GET /api/local-games`: `public/demo/` и `public/games/*/`) и пользовательские игры, добавленные вручную через первую карточку **`+` («Добавить игру»)** и сохранённые в `localStorage`.

## Формат локальных игр `.wac` / `.zip`

WaterConsole поддерживает однофайловый формат `.wac` (обычный ZIP-архив; `.zip` тоже принимается). Можно положить в `public/games/<slug>.wac` или загрузить через **`+` → Загрузить файл**. Внутри одного файла хранится вся игра:

- `screen.html` (обязателен) — экран игры
- `controller.html` (обязателен) — контроллер игры
- `manifest.json` (опционально) — метаданные (`name`, `description`, `author`, `min`, `max`, `category`, `icon`, `cover`, `screen`, `controller`)
- `icon.png` / `icon.svg` (опционально, приоритет) или `cover.png` / `cover.svg` / `cover.jpg` / `cover.jpeg` / `cover.webp` — иконка/обложка. Приоритет: `icon`/`cover` из manifest → `icon.png` → `icon.svg` → `cover.png` → `cover.svg` → остальные форматы cover; если ничего нет, в UI показывается первая буква названия.
- Любые ресурсы (`js`, `css`, изображения, звук, `.wasm`)

`server.mjs` читает `.wac` напрямую через встроенный `node:zlib` (с кэшированием в памяти) и раздаёт по адресу `/wac/<slug>/screen.html` (путь `../../airconsole.js` работает без правок). Пример готового пакета лежит в `public/games/color-rush.wac`.

## Как добавить свою игру локально

1. Положите файлы игры в `public/games/<slug>/` — обязательно должны быть:
   - `public/games/<slug>/screen.html`
   - `public/games/<slug>/controller.html`
2. В коде игры подключайте локальный SDK: `<script src="../../airconsole.js"></script>` (или `https://www.airconsole.com/api/airconsole-1.9.0.js`).
3. Откройте игру в WaterConsole по ссылке:
   `https://vi2.hs.vc/abcd/waterconsole/p?g=games/<slug>/screen.html`
   (или введите `games/<slug>/screen.html` в поле открытия игры в лобби).

В репозитории уже есть минимальный пример в `public/demo/` (`demo/screen.html` и `demo/controller.html`).

## Ограничения

- **STUN без TURN:** используется публичный сервер `stun:stun.l.google.com:19302`. За симметричным NAT P2P WebRTC может не установиться — через 4 секунды трафик автоматически пойдёт через WebSocket relay (`server.mjs`). Для прямого P2P в сложных сетях нужен собственный TURN-сервер.
- **CORS / X-Frame-Options:** внешние игры работают, пока их хостинг разрешает встраивание в `<iframe>`. Если сторонний хост блокирует iframe, соберите игру локально в `public/games/<slug>/`.
- **Контроллер airconsole.com:** штатное мобильное приложение AirConsole и страница `airconsole.com` общаются только с серверами N-Dream и не подключаются к WaterConsole — используйте `controller.html`.
