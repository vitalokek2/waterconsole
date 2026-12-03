# Деплой и эксплуатация

## Схема окружения

- Каталог проекта: `/root/waterconsole`
- Публичный URL: `https://vi2.hs.vc/abcd/waterconsole/`
- WebSocket сигналинг: `wss://vi2.hs.vc/abcd/waterconsole/signal`
- Процесс Node.js слушает `127.0.0.1:4872` (переменная `WATERCONSOLE_PORT=4872` или `PORT`).
- Зависимость одна: `ws` (ESM, Node.js).

## Systemd unit

Файл `/etc/systemd/system/waterconsole.service`:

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

## Конфигурация Nginx

Файл `/etc/nginx/sites-available/vi2.conf`:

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

> Для WebSocket-сигналинга `proxy_read_timeout` и `proxy_send_timeout` выставлены в `86400s`, чтобы длинные игровые сессии не рвались со стороны nginx.

## Как обновлять проект

- Изменения в `public/` (`screen.html`, `controller.html`, `game.html`, `turbowarp/`, `games/`, `qr.min.js`) **не требуют рестарта** — `server.mjs` читает файлы с диска на каждый запрос.
- Изменения в `server.mjs` **требуют перезапуска сервиса**:

```bash
cd /root/waterconsole
node --check server.mjs
systemctl restart waterconsole && systemctl is-active waterconsole
```

- При изменении `vi2.conf`:

```bash
nginx -t && systemctl reload nginx
```

## Диагностика

```bash
# Статус сервиса и последние 100 строк логов
systemctl status waterconsole --no-pager
journalctl -u waterconsole -n 100 --no-pager

# Проверка, что процесс слушает порт 4872
ss -ltnp | grep 4872

# Проверка эндпоинтов и автотест
cd /root/waterconsole && npm test
curl -sI https://vi2.hs.vc/abcd/waterconsole/
curl -sI "https://vi2.hs.vc/abcd/waterconsole/p?g=ch.chessclub.airpegasus"
curl -s https://vi2.hs.vc/abcd/waterconsole/api/games | head -c 300
```
