# Game Catalog, Links, and Local Games

## `/api/games` Catalog

`server.mjs` fetches `CATALOG_URL` (default `https://www.airconsole.com/games`) and caches it in memory for 10 minutes (`Cache-Control: public, max-age=300`). If the upstream request fails while a cached snapshot exists, the server serves the stale cache with `x-catalog-stale: 1` and `cache-control: no-store`; otherwise it returns `502 { "error": "catalog_unavailable" }`.

### Entry Normalization

Entries with `name`, `is_available !== false`, and a string `live` field are sorted by `ranking` and normalized to:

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

- `http:` in `live` and `cover` is upgraded to `https:`, protocol-relative `//` becomes `https://`.
- `screen.html` is appended to `live`.
- `landing_url` is resolved against `https://www.airconsole.com`.
- Controllers replace `screen.html` with `controller.html` (preserving query parameters).

## Tabs, Pagination, and Custom `+` Card

The lobby (`screen.html` and `console.html`) splits games into two tabs:
- **AirConsole** — paginated catalog (**24 games per page** so cover images load incrementally), with category chips and search.
- **WaterConsole** — local games served from `GET /api/local-games` (`public/demo/` and `public/games/*/`) plus custom games added via the **`+` (Add game)** card and persisted in `localStorage`.

## Direct Game Links (`/p?g=`)

`server.mjs` serves `public/screen.html` on `/`, `/p`, and `/g`. Both the lobby input box and `?g=` / `?game=` accept:
- Exact catalog ID (`ch.chessclub.airpegasus`).
- `airconsole.com/play/...` or `/play/...` links.
- Direct `.../screen.html` URLs or domain/folder paths (`screen.html` is appended automatically).
- `http://` is upgraded to `https://` (except `localhost` and `127.0.0.1`).
- Direct URLs in `/p?g=https://...` still launch even if `/api/games` is unavailable.

## `.wac` / `.zip` Single-File Game Packages

WaterConsole supports `.wac` packages (standard ZIP archives; `.zip` is also accepted). Store under `public/games/<slug>.wac` or upload via the **`+` → Upload** button. Everything lives in one file:

- `screen.html` (required) — screen entry point
- `controller.html` (required) — controller entry point
- `manifest.json` (optional) — metadata (`name`, `description`, `author`, `min`, `max`, `category`, `icon`, `cover`, `screen`, `controller`)
- `icon.png` / `icon.svg` (optional, preferred) or `cover.png` / `cover.svg` / `cover.jpg` / `cover.jpeg` / `cover.webp` — game icon/cover art. Priority: manifest `icon`/`cover` → `icon.png` → `icon.svg` → `cover.png` → `cover.svg` → other cover formats; if none, UI shows the first letter of the game name.
- Any JS, CSS, audio, image, or `.wasm` assets referenced relatively

`server.mjs` reads `.wac` archives directly in memory via `node:zlib` and serves them at `/wac/<slug>/screen.html` (so `<script src="../../airconsole.js"></script>` resolves cleanly). A sample package `public/games/color-rush.wac` is included.

## Adding Your Own Local Game

1. Place game files under `public/games/<slug>/` with:
   - `public/games/<slug>/screen.html`
   - `public/games/<slug>/controller.html`
2. Include `<script src="../../airconsole.js"></script>` (or CDN SDK).
3. Your game appears automatically in the **WaterConsole** tab, or via `/p?g=games/<slug>/screen.html`.

A minimal example is bundled in `public/demo/`.

## Limits

- **STUN without TURN:** uses `stun:stun.l.google.com:19302`. Behind symmetric NAT, WebRTC fails over to WebSocket relay after 4 seconds.
- **CORS / X-Frame-Options:** external games work as long as their host permits iframing.
- **Official airconsole.com controller:** N-Dream's mobile app/website only talks to N-Dream servers; use `controller.html`.
