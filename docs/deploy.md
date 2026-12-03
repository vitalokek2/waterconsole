# Deployment and Operations

## Environment Layout

- Project directory: `/root/waterconsole`
- Public URL: `https://vi2.hs.vc/abcd/waterconsole/`
- Admin panel: `https://vi2.hs.vc/abcd/waterconsole/admin`
- WebSocket signaling: `wss://vi2.hs.vc/abcd/waterconsole/signal`
- Node.js process listens on `127.0.0.1:4872` (`WATERCONSOLE_PORT=4872` or `PORT`).
- Runtime deps: `ws`. Built-in `node:sqlite` used for instance data.
- Instance data: `/root/waterconsole/data/` (gitignored) — `waterconsole.db`, `config.json`, `admin.json`. Admin password is generated on first start and printed to service logs; also stored in `data/admin.json`.

## Systemd Unit

File `/etc/systemd/system/waterconsole.service`:

```ini
[Unit]
Description=WaterConsole - AirConsole compatible P2P game host
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/root/waterconsole
Environment=WATERCONSOLE_PORT=4872
ExecStart=/usr/bin/node /root/waterconsole/server.mjs
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
```

## Nginx Configuration

File `/etc/nginx/sites-available/vi2.conf`:

```nginx
location = /abcd/waterconsole {
    return 301 /abcd/waterconsole/;
}

location = /abcd/waterconsole/signal {
    proxy_pass http://127.0.0.1:4872/signal;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 86400s;
    proxy_send_timeout 86400s;
}

location /abcd/waterconsole/ {
    proxy_pass http://127.0.0.1:4872/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

> `proxy_read_timeout` and `proxy_send_timeout` are set to `86400s` on `/signal` so long gaming sessions are not dropped by nginx.

## Updating

- Edits under `public/` (`screen.html`, `console.html`, `controller.html`, `game.html`, `docs.html`, `turbowarp/`, `games/`) take effect immediately — `server.mjs` reads files from disk per request.
- Edits to `server.mjs`, `store.mjs`, or `wac.mjs` require restarting the systemd service:

```bash
cd /root/waterconsole
node --check server.mjs
systemctl restart waterconsole && systemctl is-active waterconsole
```

- After editing `vi2.conf`:

```bash
nginx -t && systemctl reload nginx
```

## Diagnostics

```bash
systemctl status waterconsole --no-pager
journalctl -u waterconsole -n 100 --no-pager
ss -ltnp | grep 4872

cd /root/waterconsole && npm test
curl -sI https://vi2.hs.vc/abcd/waterconsole/
curl -sI "https://vi2.hs.vc/abcd/waterconsole/p?g=ch.chessclub.airpegasus"
curl -s https://vi2.hs.vc/abcd/waterconsole/api/games | head -c 300
```
