# Документация WaterConsole

WaterConsole — AirConsole-совместимый хост игр без зависимости от серверов N-Dream. Игры запускаются в браузере (встроенный iframe или отдельное popup-окно), а смартфоны подключаются как контроллеры по WebRTC DataChannel с автоматическим фолбэком на WebSocket relay.

## Разделы

- [architecture.md](./architecture.md) — архитектура, протокол сигналинга, WebRTC vs relay, таблица `action` и `set`-ключей, таймауты.
- [deploy.md](./deploy.md) — схема деплоя (`systemd`, `nginx`), порты, обновление и диагностика.
- [games.md](./games.md) — каталог `/api/games`, нормализация записей, короткие ссылки `/p?g=`, локальные игры в `public/games/` и ограничения NAT/STUN.
- [sdk.md](./sdk.md) — совместимость с `airconsole.js`: поддержанные методы, события и заглушки.
- [../public/turbowarp/README.md](../public/turbowarp/README.md) — расширение WaterConsole для TurboWarp (unsandboxed).
