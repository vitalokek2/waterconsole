# WaterConsole Documentation

WaterConsole is an AirConsole-compatible game host with no runtime dependency on N-Dream servers. Games run in the browser (embedded iframe, dedicated popup window, or TV Console Mode), while smartphones connect as controllers over WebRTC DataChannel with automatic WebSocket relay fallback.

## Sections

- [architecture.md](./architecture.md) — system architecture, signaling protocol, WebRTC vs relay, `action` and `set` key tables, timeouts.
- [deploy.md](./deploy.md) — deployment setup (`systemd`, `nginx`), ports, updates, diagnostics, admin panel.
- [games.md](./games.md) — `/api/games` catalog, normalization, short `/p?g=` links, tabs & pagination, local games / `.wac`/`.zip`, and NAT/STUN limits.
- [sdk.md](./sdk.md) — `airconsole.js` compatibility, local persistent data/high scores, feature flags.
- [../public/turbowarp/README.md](../public/turbowarp/README.md) — WaterConsole unsandboxed extension for TurboWarp.
