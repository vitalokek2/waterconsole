# WaterConsole

Self-hosted, AirConsole-compatible multiplayer game host and signaling server. Unmodified HTML5/Unity/TurboWarp games built against `airconsole.js` run in the browser on your PC or TV while smartphones connect over WebRTC DataChannel (with automatic WebSocket relay fallback) to act as gamepads.

- **Zero build step frontend** (vanilla HTML/CSS/JS, Material 3 dark UI, EN/RU/ES/DE interface)
- **Minimal backend** (Node.js ESM + built-in `node:sqlite` + single npm dependency `ws`)
- **Self-contained `.wac` game packages**, TV/Console mode (`/console`), host player management, saves/highscores, and admin panel (`/admin`)

Documentation: [docs/README.md](./docs/README.md) · [Документация на русском](./docs/ru/README.md)

---

## Features

- **AirConsole & WaterConsole Catalog Tabs**: Fetches and normalizes the public catalog (`/api/games`) with search, category filters, and pagination (24 per page), plus a dedicated WaterConsole tab for custom URLs, local folders, and `.wac` packages.
- **TV / Console Mode (`/console`, `/tv`)**: Big-Picture interface navigable directly from your phone remote (`controller.html`) or keyboard/D-pad.
- **Phone Controller (`public/controller.html`)**: QR / room-code join (`#CODE`), persistent nickname & language overlay, WebRTC P2P with automatic WebSocket `relay` fallback, silent reconnect with grace period, and transport toggle.
- **Host Player Manager**: View connected players, reassign/swap player slots (`P1`, `P2`, …), or kick individual/all controllers directly from the host lobby or in-game bar.
- **Standalone Game Popup (`public/game.html`)**: Pop the game out into a clean window while keeping room signaling active in the main tab.
- **`.wac` Local Game Archives (`wac.mjs`)**: Single-file ZIP game bundles (≤ 50 MB) uploaded via UI (`POST /api/wac`) and served directly from memory (`/wac/<slug>/...`). Includes built-in `public/games/color-rush.wac` and `public/demo/`.
- **Admin Panel, Saves & Accounts (`store.mjs`, `/admin`)**:
  - SQLite database (`data/waterconsole.db`) for `persistentData`, `highScores`, and optional user accounts (`/api/auth/register|login|logout|me`).
  - Admin password auto-generated on first boot, printed to logs, and stored in `data/admin.json`.
  - Runtime feature flags stored in `data/config.json` (`persistentData`, `highScores`, `accounts`, `stableGuestUid`, `deviceMotion`, `playerSilencing`, `externalUrls`, `rateLimit`, `wacUpload`; `ads` always disabled).
- **TurboWarp Extension (`public/turbowarp/`)**: Unsandboxed extension + starter `template.sb3` for building custom Scratch/TurboWarp controller games.

---

## Quick Start (Local)

**Requirements:** Node.js **22.5+** (recommended: **Node 24 LTS**, required for built-in `node:sqlite`).

```bash
git clone git@github.com:vitalokek2/waterconsole.git
cd waterconsole
npm install
npm start        # listens on http://localhost:4872
```

Run self-checks:

```bash
npm test
```

Open `http://localhost:4872/` in your desktop browser, pick a game (e.g. **Demo (Ping / Pong)** or **Color Rush (.wac)** on the WaterConsole tab), and open the controller link/QR on your phone or in a second tab (`controller.html?code=...`) or click the built-in local gamepad button.

---

## Deploy on Your Own Server

> **Important:** Mobile browsers require **HTTPS** for WebRTC/clipboard features on non-localhost hosts. Always place WaterConsole behind a TLS reverse proxy (Nginx, Caddy, Traefik, Cloudflare Tunnel, etc.) when exposing it on the internet.

### Option 1: Docker Compose

```bash
git clone git@github.com:vitalokek2/waterconsole.git
cd waterconsole
docker compose up -d --build
```

- Listens on port `4872` (override with `WATERCONSOLE_PORT=8080 docker compose up -d`).
- Persists SQLite DB, config, and admin credentials in `./data` and uploaded `.wac` games in `./public/games`.
- Check first-boot generated admin password:

```bash
docker compose logs waterconsole
```

### Option 2: Systemd + Nginx (Bare Linux / VPS)

1. Install Node.js 24+ and clone into `/opt/waterconsole`:

```bash
git clone git@github.com:vitalokek2/waterconsole.git /opt/waterconsole
cd /opt/waterconsole
npm ci --omit=dev
```

2. Install the systemd service from [`deploy/waterconsole.service.example`](./deploy/waterconsole.service.example):

```bash
sudo cp deploy/waterconsole.service.example /etc/systemd/system/waterconsole.service
# Ensure the service user owns /opt/waterconsole/data and /opt/waterconsole/public/games
sudo chown -R www-data:www-data /opt/waterconsole
sudo systemctl daemon-reload
sudo systemctl enable --now waterconsole
sudo journalctl -u waterconsole -n 30 --no-pager   # grab initial /admin password
```

3. Configure Nginx using [`deploy/nginx.conf.example`](./deploy/nginx.conf.example) (supports both root domain `/` and subpath `/waterconsole/` deployments):

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/waterconsole.conf
# Edit server_name and SSL cert paths inside waterconsole.conf
sudo ln -s /etc/nginx/sites-available/waterconsole.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Key Nginx settings included in the example:
- WebSocket upgrade on `= /signal` (or `= /waterconsole/signal`) with `proxy_read_timeout 86400s` and `proxy_send_timeout 86400s`.
- `client_max_body_size 55m` so `.wac` archives up to 50 MB can be uploaded.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `WATERCONSOLE_PORT` / `PORT` | `4872` | HTTP + WebSocket listening port |
| `WATERCONSOLE_DATA_DIR` | `./data` | Directory for `waterconsole.db`, `config.json`, `admin.json` |
| `CATALOG_URL` | `https://www.airconsole.com/games` | Upstream catalog JSON endpoint |
| `SCREEN_GRACE_MS` | `8000` | Grace period (ms) before closing a room if host WS drops |
| `PEER_GRACE_MS` | `6000` | Grace period (ms) before dropping a player on controller WS disconnect |

---

## Packaging Local Games (`.wac`)

A `.wac` file is a standard ZIP archive (Store `0` or Deflate `8`, ≤ 50 MB) containing:
- `screen.html` — host view (`../../airconsole.js` if offline, or AirConsole CDN `airconsole-1.9.0.js`)
- `controller.html` — controller view loaded on phones
- `manifest.json` *(optional)* — `{ "name", "description", "author", "min", "max", "category", "cover", "screen" }`
- `cover.svg` / `.png` / `.jpg` / `.webp` *(optional)* and any game assets

Upload `.wac` files from the **WaterConsole** tab (`+ Add game` -> `Upload .wac file`) or copy them into `public/games/`.

---

## Project Layout

```text
server.mjs               # HTTP server, routes, /signal WebSocket rooms & relay
store.mjs                # SQLite persistence (node:sqlite), config flags, admin & auth
wac.mjs                  # Zero-dep ZIP parser and .wac metadata loader
test.mjs                 # Automated signaling, HTTP, .wac, and catalog tests
Dockerfile               # Node 24 container image
docker-compose.yml       # Ready-to-run self-host stack
deploy/                  # Nginx & systemd configuration examples
docs/                    # Built-in documentation (EN & RU), served at /docs
public/
  screen.html            # Main desktop/host lobby & game player
  console.html           # Big-Picture TV/Console mode (/console, /tv)
  controller.html        # Mobile & local gamepad controller
  game.html              # Separate popup game window wrapper
  admin.html             # Admin settings & stats UI (/admin)
  docs.html              # Markdown docs viewer (/docs)
  i18n.js                # Translations (en, ru, es, de)
  airconsole.js          # Local AirConsole SDK 1.9.0 copy
  demo/                  # Built-in Ping/Pong sample game
  games/color-rush.wac   # Sample .wac game package
  turbowarp/             # TurboWarp extension & starter .sb3 template
```

## Notes & Limits

- STUN uses Google's public `stun:stun.l.google.com:19302` server; when P2P cannot punch through symmetric NAT, traffic transparently falls back to WebSocket `relay` through `server.mjs`.
- Official `airconsole.com` phone apps/pages only talk to N-Dream servers; players should always join through this server's `controller.html` or QR code.
- If you mirror this repo on your own domain, update canonical/OG URLs in `public/*.html`, `public/robots.txt`, and `public/sitemap.xml` if needed (all gameplay/signaling URLs are already host-relative).
