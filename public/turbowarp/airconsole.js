(function (Scratch) {
  'use strict';
  if (!Scratch.extensions.unsandboxed) throw new Error('AirConsole must run unsandboxed');

  const DEFAULT_SIGNAL_URL = 'wss://vi2.hs.vc/abcd/waterconsole/signal';
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function genCode() {
    let out = '';
    for (let i = 0; i < 5; i++) {
      out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return out;
  }

  function safeParse(raw) {
    if (typeof raw !== 'string') return raw;
    const s = raw.trim();
    if (!s) return '';
    try {
      return JSON.parse(s);
    } catch {
      return raw;
    }
  }

  function safeStringify(val) {
    if (val === undefined || val === null) return '';
    if (typeof val === 'string') return val;
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }

  function toControllerUrl(url) {
    const value = String(url || '').trim();
    if (!value) return '';
    try {
      const u = new URL(value);
      if (/screen\.html$/i.test(u.pathname)) u.pathname = u.pathname.replace(/screen\.html$/i, 'controller.html');
      else if (u.pathname.endsWith('/')) u.pathname += 'controller.html';
      else u.pathname = u.pathname.replace(/[^/]+$/, 'controller.html');
      return u.href;
    } catch {
      return value.replace(/screen\.html(\?.*)?$/i, 'controller.html$1');
    }
  }

  function startHat(opcode, fields) {
    try {
      if (Scratch.vm && Scratch.vm.runtime && typeof Scratch.vm.runtime.startHats === 'function') {
        Scratch.vm.runtime.startHats('waterconsole_' + opcode, fields);
      }
    } catch (err) {
      console.error('[WaterConsole] startHats failed:', err);
    }
  }

  const TR = {
    ru: {
      'WaterConsole': 'WaterConsole',
      'General & events': 'Общие и события',
      'set role [ROLE]': 'выбрать роль [ROLE]',
      'signaling server [URL]': 'сервер сигналинга [URL]',
      'connection status': 'статус соединения',
      'connected?': 'подключено?',
      'when device connected': 'когда устройство подключилось',
      'when device disconnected': 'когда устройство отключилось',
      'when message received': 'когда получено сообщение',
      'Screen': 'Экран',
      'open room with code [CODE]': 'открыть комнату с кодом [CODE]',
      'room code': 'код комнаты',
      'controller count': 'число контроллеров',
      'active players': 'активные игроки',
      'set active players [LIST]': 'активные игроки [LIST]',
      'send [DATA] to player [ID]': 'отправить [DATA] игроку [ID]',
      'send to all [DATA]': 'отправить всем [DATA]',
      'connected device': 'подключившееся устройство',
      'disconnected device': 'отключившееся устройство',
      'device [ID] connected?': 'устройство [ID] подключилось?',
      'set device [ID] state [JSON]': 'устройство [ID] состояние [JSON]',
      'device [ID] state': 'состояние устройства [ID]',
      'open game [URL]': 'открыть игру [URL]',
      'vibrate [MS] ms for player [ID]': 'вибрация [MS] мс игроку [ID]',
      'Controller': 'Контроллер',
      'connect with code [CODE]': 'подключиться с кодом [CODE]',
      'my id': 'мой id',
      'send [DATA]': 'отправить [DATA]',
      'received data': 'получено',
      'received from': 'получено от',
      'vibrate [MS] ms': 'вибрация [MS] мс',
      'field [KEY] of [JSON]': 'поле [KEY] из [JSON]',
      'screen': 'экран',
      'controller': 'контроллер',
    },
    es: {
      'General & events': 'General y eventos',
      'set role [ROLE]': 'establecer rol [ROLE]',
      'signaling server [URL]': 'servidor de señalización [URL]',
      'connection status': 'estado de conexión',
      'connected?': '¿conectado?',
      'when device connected': 'cuando se conecta un dispositivo',
      'when device disconnected': 'cuando se desconecta un dispositivo',
      'when message received': 'cuando se recibe un mensaje',
      'Screen': 'Pantalla',
      'open room with code [CODE]': 'abrir sala con código [CODE]',
      'room code': 'código de sala',
      'controller count': 'número de mandos',
      'active players': 'jugadores activos',
      'set active players [LIST]': 'jugadores activos [LIST]',
      'send [DATA] to player [ID]': 'enviar [DATA] al jugador [ID]',
      'send to all [DATA]': 'enviar a todos [DATA]',
      'connected device': 'dispositivo conectado',
      'disconnected device': 'dispositivo desconectado',
      'device [ID] connected?': '¿dispositivo [ID] conectado?',
      'set device [ID] state [JSON]': 'estado [JSON] del dispositivo [ID]',
      'device [ID] state': 'estado del dispositivo [ID]',
      'open game [URL]': 'abrir juego [URL]',
      'vibrate [MS] ms for player [ID]': 'vibrar [MS] ms al jugador [ID]',
      'Controller': 'Mando',
      'connect with code [CODE]': 'conectar con código [CODE]',
      'my id': 'mi id',
      'send [DATA]': 'enviar [DATA]',
      'received data': 'datos recibidos',
      'received from': 'recibido de',
      'vibrate [MS] ms': 'vibrar [MS] ms',
      'field [KEY] of [JSON]': 'campo [KEY] de [JSON]',
      'screen': 'pantalla',
      'controller': 'mando',
    },
    de: {
      'General & events': 'Allgemein & Ereignisse',
      'set role [ROLE]': 'Rolle [ROLE] setzen',
      'signaling server [URL]': 'Signalisierungsserver [URL]',
      'connection status': 'Verbindungsstatus',
      'connected?': 'verbunden?',
      'when device connected': 'wenn Gerät verbunden',
      'when device disconnected': 'wenn Gerät getrennt',
      'when message received': 'wenn Nachricht empfangen',
      'Screen': 'Bildschirm',
      'open room with code [CODE]': 'Raum mit Code [CODE] öffnen',
      'room code': 'Raumcode',
      'controller count': 'Controller-Anzahl',
      'active players': 'aktive Spieler',
      'set active players [LIST]': 'aktive Spieler [LIST] setzen',
      'send [DATA] to player [ID]': '[DATA] an Spieler [ID] senden',
      'send to all [DATA]': '[DATA] an alle senden',
      'connected device': 'verbundenes Gerät',
      'disconnected device': 'getrenntes Gerät',
      'device [ID] connected?': 'Gerät [ID] verbunden?',
      'set device [ID] state [JSON]': 'Zustand [JSON] für Gerät [ID] setzen',
      'device [ID] state': 'Zustand von Gerät [ID]',
      'open game [URL]': 'Spiel [URL] öffnen',
      'vibrate [MS] ms for player [ID]': '[MS] ms für Spieler [ID] vibrieren',
      'Controller': 'Controller',
      'connect with code [CODE]': 'mit Code [CODE] verbinden',
      'my id': 'meine ID',
      'send [DATA]': '[DATA] senden',
      'received data': 'empfangene Daten',
      'received from': 'empfangen von',
      'vibrate [MS] ms': '[MS] ms vibrieren',
      'field [KEY] of [JSON]': 'Feld [KEY] aus [JSON]',
      'screen': 'Bildschirm',
      'controller': 'Controller',
    },
  };
  try { if (Scratch.translate && Scratch.translate.setup) Scratch.translate.setup(TR); } catch {}
  const tr = (text) => {
    try { return Scratch.translate({ id: 'wc.' + text, default: text }); } catch { return text; }
  };

  class WaterConsoleExtension {
    constructor() {
      this.signalUrl = DEFAULT_SIGNAL_URL;
      this.role = 'screen';
      this.code = genCode();
      this.ws = null;
      this.status = 'disconnected';
      this.reconnectTimer = null;
      this.shouldConnect = false;
      this.parentMode = false;

      // Screen state
      this.nextDeviceId = 1;
      this.peerToDevice = new Map();
      this.deviceToPeer = new Map();
      this.devices = [{
        location: '',
        custom: {},
        uid: 'screen',
        nickname: 'Screen',
        players: [],
        auth: false,
        premium: false,
        language: 'ru',
        client: { app: 'turbowarp', version: 1 }
      }];
      this.gameLocation = '';
      this.lastConnectedId = '';
      this.lastDisconnectedId = '';

      // Controller & shared message state
      this._myId = 0;
      this.lastMessageData = '';
      this.lastMessageFrom = '';
      this.customState = {};

      this._setupParentBridge();
    }

    _setupParentBridge() {
      if (typeof window === 'undefined' || window.parent === window) return;
      window.addEventListener('message', (e) => {
        if (e.source !== window.parent) return;
        const d = e.data;
        if (!d || typeof d !== 'object' || !d.action) return;

        if (d.action === 'ready') {
          this.parentMode = true;
          this._closeSocket();
          this.status = 'connected';
          this.code = String(d.code || this.code);
          this._myId = Number(d.device_id || 0);
          this.role = this._myId === 0 ? 'screen' : 'controller';
          if (Array.isArray(d.devices)) {
            this.devices = d.devices;
            this._rebuildPeerMapsFromDevices();
          }
          startHat('whenDeviceConnected');
          return;
        }

        if (!this.parentMode) return;
        if (d.action === 'update') {
          const prev = this.devices[d.device_id];
          this.devices[d.device_id] = d.device_data;
          if (!prev && d.device_data) {
            this.lastConnectedId = String(d.device_id);
            startHat('whenDeviceConnected');
          } else if (prev && !d.device_data) {
            this.lastDisconnectedId = String(d.device_id);
            startHat('whenDeviceDisconnected');
          }
        } else if (d.action === 'message') {
          this.lastMessageFrom = String(d.from ?? '');
          this.lastMessageData = safeStringify(d.data);
          startHat('whenMessageReceived');
        }
      });

      try {
        window.parent.postMessage({ action: 'ready', location: location.href }, '*');
      } catch {}
    }

    _rebuildPeerMapsFromDevices() {
      this.peerToDevice.clear();
      this.deviceToPeer.clear();
      for (let i = 1; i < this.devices.length; i++) {
        if (this.devices[i]) {
          const sid = 'parent-' + i;
          this.peerToDevice.set(sid, i);
          this.deviceToPeer.set(i, sid);
        }
      }
    }

    _closeSocket() {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      if (this.ws) {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        try { this.ws.close(); } catch {}
        this.ws = null;
      }
      if (!this.parentMode) this.status = 'disconnected';
    }

    _connect() {
      if (this.parentMode) return;
      this._closeSocket();
      this.shouldConnect = true;
      this.status = 'connecting';

      let ws;
      try {
        ws = new WebSocket(this.signalUrl);
      } catch (err) {
        console.error('[WaterConsole] WebSocket init error:', err);
        this.status = 'disconnected';
        return;
      }

      this.ws = ws;
      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.status = 'connected';
        this._sendRaw({ type: 'hello', role: this.role, code: this.code });
      };

      ws.onmessage = (event) => {
        if (this.ws !== ws) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        this._onSignal(msg);
      };

      ws.onerror = (err) => {
        console.warn('[WaterConsole] WebSocket error:', err);
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.status = 'disconnected';
        if (this.shouldConnect) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this._connect(), 2500);
        }
      };
    }

    _sendRaw(obj) {
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(JSON.stringify(obj));
          return true;
        } catch (err) {
          console.error('[WaterConsole] send error:', err);
        }
      }
      return false;
    }

    _sessionFor(deviceId) {
      return {
        type: 'ac',
        action: this.gameLocation ? 'session' : 'lobby',
        deviceId,
        code: this.code,
        devices: this.devices,
        gameName: 'TurboWarp Game',
        gameLocation: this.gameLocation || null
      };
    }

    _onSignal(m) {
      if (!m || typeof m !== 'object') return;

      if (this.role === 'screen') {
        if (m.type === 'peer') {
          if (this.peerToDevice.has(m.id)) return;
          const devId = this.nextDeviceId++;
          this.peerToDevice.set(m.id, devId);
          this.deviceToPeer.set(devId, m.id);
          const ctrlLoc = this.gameLocation ? toControllerUrl(this.gameLocation) : '';
          this.devices[devId] = {
            location: ctrlLoc,
            custom: {},
            uid: 'guest-' + devId,
            nickname: 'Игрок ' + devId,
            language: 'ru',
            auth: false,
            premium: false,
            client: { app: 'turbowarp', version: 1 }
          };
          this._sendRaw({ type: 'relay', to: m.id, data: this._sessionFor(devId) });
          this._broadcastUpdate(devId, this.devices[devId]);
          this.lastConnectedId = String(devId);
          startHat('whenDeviceConnected');
          return;
        }

        if (m.type === 'left') {
          const devId = this.peerToDevice.get(m.id);
          if (devId !== undefined) {
            this.peerToDevice.delete(m.id);
            this.deviceToPeer.delete(devId);
            this.devices[devId] = undefined;
            this._broadcastUpdate(devId, null);
            this.lastDisconnectedId = String(devId);
            startHat('whenDeviceDisconnected');
          }
          return;
        }

        if (m.type === 'relay') {
          const devId = this.peerToDevice.get(m.from);
          const payload = m.data;
          if (payload && typeof payload === 'object' && payload.type === 'ac') {
            if (payload.action === 'message') {
              const fromId = payload.from !== undefined ? payload.from : devId;
              this.lastMessageFrom = String(fromId ?? m.from ?? '');
              this.lastMessageData = safeStringify(payload.data);
              startHat('whenMessageReceived');
            } else if (payload.action === 'set' && payload.key === 'custom') {
              const id = Number(payload.from ?? devId);
              if (this.devices[id]) {
                this.devices[id] = { ...this.devices[id], custom: payload.value };
                this._broadcastUpdate(id, { ...this.devices[id], _is_custom_update: true });
              }
            }
          } else {
            this.lastMessageFrom = String(devId ?? m.from ?? '');
            this.lastMessageData = safeStringify(payload);
            startHat('whenMessageReceived');
          }
        }
        return;
      }

      // Controller role
      if (m.type === 'screen-left') {
        this.lastDisconnectedId = '0';
        startHat('whenDeviceDisconnected');
        return;
      }

      if (m.type === 'relay') {
        const payload = m.data;
        if (payload && typeof payload === 'object' && payload.type === 'ac') {
          if (payload.action === 'session' || payload.action === 'lobby') {
            const prevId = this._myId;
            if (payload.deviceId !== undefined) this._myId = Number(payload.deviceId);
            if (payload.code) this.code = String(payload.code);
            if (Array.isArray(payload.devices)) this.devices = payload.devices;
            if (prevId !== this._myId || payload.action === 'session') {
              this.lastConnectedId = String(this._myId);
              startHat('whenDeviceConnected');
            }
          } else if (payload.action === 'update') {
            if (Array.isArray(this.devices)) this.devices[payload.device_id] = payload.device_data;
          } else if (payload.action === 'message') {
            this.lastMessageFrom = String(payload.from ?? 0);
            this.lastMessageData = safeStringify(payload.data);
            startHat('whenMessageReceived');
          } else if (payload.action === 'vibrate') {
            this._vibrateLocal(payload.time);
          }
        } else {
          this.lastMessageFrom = String(m.from === 'screen' ? 0 : (m.from ?? 0));
          this.lastMessageData = safeStringify(payload);
          startHat('whenMessageReceived');
        }
      }
    }

    _broadcastUpdate(deviceId, deviceData) {
      const msg = { type: 'ac', action: 'update', device_id: deviceId, device_data: deviceData };
      this.deviceToPeer.forEach((sid) => {
        this._sendRaw({ type: 'relay', to: sid, data: msg });
      });
    }

    _vibrateLocal(ms) {
      const duration = Math.max(0, Number(ms) || 0);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(duration);
        }
      } catch (err) {
        console.warn('[WaterConsole] vibrate failed:', err);
      }
    }

    _ensureScreenConnected() {
      if (this.parentMode) return;
      if (!this.ws && this.role === 'screen') this._connect();
    }

    getInfo() {
      return {
        id: 'waterconsole',
        name: 'WaterConsole',
        color1: '#0b4f73',
        color2: '#083b57',
        color3: '#00344f',
        blocks: [
          { blockType: Scratch.BlockType.LABEL, text: tr('General & events') },
          {
            opcode: 'setRole',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('set role [ROLE]'),
            arguments: {
              ROLE: { type: Scratch.ArgumentType.STRING, menu: 'roles', defaultValue: 'screen' }
            }
          },
          {
            opcode: 'setServerUrl',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('signaling server [URL]'),
            arguments: {
              URL: { type: Scratch.ArgumentType.STRING, defaultValue: DEFAULT_SIGNAL_URL }
            }
          },
          {
            opcode: 'connectionStatus',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('connection status')
          },
          {
            opcode: 'isConnected',
            blockType: Scratch.BlockType.BOOLEAN,
            text: tr('connected?')
          },
          {
            opcode: 'whenDeviceConnected',
            blockType: Scratch.BlockType.EVENT,
            text: tr('when device connected'),
            isEdgeActivated: false
          },
          {
            opcode: 'whenDeviceDisconnected',
            blockType: Scratch.BlockType.EVENT,
            text: tr('when device disconnected'),
            isEdgeActivated: false
          },
          {
            opcode: 'whenMessageReceived',
            blockType: Scratch.BlockType.EVENT,
            text: tr('when message received'),
            isEdgeActivated: false
          },

          { blockType: Scratch.BlockType.LABEL, text: tr('Screen') },
          {
            opcode: 'startScreen',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('open room with code [CODE]'),
            arguments: {
              CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
            }
          },
          {
            opcode: 'roomCode',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('room code')
          },
          {
            opcode: 'controllerCount',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('controller count')
          },
          {
            opcode: 'activePlayersList',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('active players')
          },
          {
            opcode: 'setActivePlayers',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('set active players [LIST]'),
            arguments: {
              LIST: { type: Scratch.ArgumentType.STRING, defaultValue: '[1,2]' }
            }
          },
          {
            opcode: 'sendToDevice',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('send [DATA] to player [ID]'),
            arguments: {
              DATA: { type: Scratch.ArgumentType.STRING, defaultValue: '{"ping":1}' },
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '1' }
            }
          },
          {
            opcode: 'broadcast',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('send to all [DATA]'),
            arguments: {
              DATA: { type: Scratch.ArgumentType.STRING, defaultValue: '{"ping":1}' }
            }
          },
          {
            opcode: 'deviceConnectedId',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('connected device')
          },
          {
            opcode: 'deviceDisconnectedId',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('disconnected device')
          },
          {
            opcode: 'isDeviceConnected',
            blockType: Scratch.BlockType.BOOLEAN,
            text: tr('device [ID] connected?'),
            arguments: {
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '1' }
            }
          },
          {
            opcode: 'setDeviceState',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('set device [ID] state [JSON]'),
            arguments: {
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '0' },
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '{"round":1}' }
            }
          },
          {
            opcode: 'getDeviceState',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('device [ID] state'),
            arguments: {
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '0' }
            }
          },
          {
            opcode: 'openGame',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('open game [URL]'),
            arguments: {
              URL: { type: Scratch.ArgumentType.STRING, defaultValue: 'https://vi2.hs.vc/abcd/waterconsole/demo/screen.html' }
            }
          },
          {
            opcode: 'vibratePeer',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('vibrate [MS] ms for player [ID]'),
            arguments: {
              MS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 200 },
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: 'all' }
            }
          },

          { blockType: Scratch.BlockType.LABEL, text: tr('Controller') },
          {
            opcode: 'connectController',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('connect with code [CODE]'),
            arguments: {
              CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
            }
          },
          {
            opcode: 'myId',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('my id')
          },
          {
            opcode: 'sendToScreen',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('send [DATA]'),
            arguments: {
              DATA: { type: Scratch.ArgumentType.STRING, defaultValue: '{"btn":"A"}' }
            }
          },
          {
            opcode: 'receivedData',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('received data')
          },
          {
            opcode: 'receivedFrom',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('received from')
          },
          {
            opcode: 'vibrateSelf',
            blockType: Scratch.BlockType.COMMAND,
            text: tr('vibrate [MS] ms'),
            arguments: {
              MS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 200 }
            }
          },
          {
            opcode: 'jsonField',
            blockType: Scratch.BlockType.REPORTER,
            text: tr('field [KEY] of [JSON]'),
            arguments: {
              KEY: { type: Scratch.ArgumentType.STRING, defaultValue: 'btn' },
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '{"btn":"A"}' }
            }
          }
        ],
        menus: {
          roles: {
            acceptReporters: false,
            items: [
              { text: tr('screen'), value: 'screen' },
              { text: tr('controller'), value: 'controller' }
            ]
          }
        }
      };
    }

    setRole(args) {
      if (this.parentMode) return;
      const next = String(args.ROLE || 'screen') === 'controller' ? 'controller' : 'screen';
      this.role = next;
      if (next === 'screen') {
        this._myId = 0;
        if (!this.code) this.code = genCode();
        this._connect();
      } else {
        this._closeSocket();
      }
    }

    setServerUrl(args) {
      const url = String(args.URL || '').trim();
      if (url.startsWith('ws://') || url.startsWith('wss://')) {
        this.signalUrl = url;
        if (this.shouldConnect) this._connect();
      } else {
        console.warn('[WaterConsole] Invalid signaling URL:', url);
      }
    }

    connectionStatus() {
      return this.status;
    }

    isConnected() {
      return this.status === 'connected';
    }

    startScreen(args) {
      if (this.parentMode) return;
      this.role = 'screen';
      this._myId = 0;
      const customCode = String(args.CODE || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      this.code = customCode.length >= 4 ? customCode : genCode();
      this.peerToDevice.clear();
      this.deviceToPeer.clear();
      this.nextDeviceId = 1;
      this.devices = [this.devices[0]];
      this._connect();
    }

    roomCode() {
      this._ensureScreenConnected();
      return this.code || '';
    }

    controllerCount() {
      this._ensureScreenConnected();
      if (this.parentMode) {
        let count = 0;
        for (let i = 1; i < this.devices.length; i++) {
          if (this.devices[i]) count++;
        }
        return count;
      }
      return this.deviceToPeer.size;
    }

    activePlayersList() {
      const players = (this.devices[0] && Array.isArray(this.devices[0].players)) ? this.devices[0].players : [];
      return safeStringify(players);
    }

    setActivePlayers(args) {
      const parsed = safeParse(String(args.LIST ?? '[]'));
      let list = [];
      if (Array.isArray(parsed)) {
        list = parsed.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
      } else if (typeof parsed === 'number' && Number.isFinite(parsed)) {
        const connected = Array.from(this.deviceToPeer.keys()).sort((a, b) => a - b);
        list = connected.slice(0, Math.max(0, Math.floor(parsed)));
      }
      if (this.parentMode) {
        try { window.parent.postMessage({ action: 'set', key: 'players', value: list }, '*'); } catch {}
        return;
      }
      if (this.devices[0]) {
        this.devices[0].players = list;
        this._broadcastUpdate(0, { ...this.devices[0], _is_players_update: true });
      }
    }

    sendToDevice(args) {
      this._ensureScreenConnected();
      const devId = Number(args.ID);
      const data = safeParse(String(args.DATA ?? ''));
      if (this.parentMode) {
        try { window.parent.postMessage({ action: 'message', to: devId, data }, '*'); } catch {}
        return;
      }
      const sid = this.deviceToPeer.get(devId);
      if (!sid) return;
      this._sendRaw({ type: 'relay', to: sid, data: { type: 'ac', action: 'message', from: 0, data } });
    }

    broadcast(args) {
      this._ensureScreenConnected();
      const data = safeParse(String(args.DATA ?? ''));
      if (this.parentMode) {
        try { window.parent.postMessage({ action: 'message', data }, '*'); } catch {}
        return;
      }
      this.deviceToPeer.forEach((sid) => {
        this._sendRaw({ type: 'relay', to: sid, data: { type: 'ac', action: 'message', from: 0, data } });
      });
    }

    deviceConnectedId() {
      return this.lastConnectedId;
    }

    deviceDisconnectedId() {
      return this.lastDisconnectedId;
    }

    isDeviceConnected(args) {
      const devId = Number(args.ID);
      if (!Number.isFinite(devId) || devId <= 0) return false;
      return Boolean(this.devices[devId]);
    }

    setDeviceState(args) {
      const devId = Number(args.ID);
      const val = safeParse(String(args.JSON ?? '{}'));
      if (!Number.isFinite(devId) || devId < 0) return;
      if (this.parentMode && devId === 0) {
        try { window.parent.postMessage({ action: 'set', key: 'custom', value: val }, '*'); } catch {}
        return;
      }
      if (this.devices[devId]) {
        this.devices[devId] = { ...this.devices[devId], custom: val };
        this._broadcastUpdate(devId, { ...this.devices[devId], _is_custom_update: true });
      }
    }

    getDeviceState(args) {
      const devId = Number(args.ID);
      const dev = Number.isFinite(devId) ? this.devices[devId] : null;
      return safeStringify((dev && dev.custom) || {});
    }

    openGame(args) {
      this._ensureScreenConnected();
      const url = String(args.URL || '').trim();
      if (!url) return;
      this.gameLocation = url;
      if (this.parentMode) {
        try { window.parent.postMessage({ action: 'set', key: 'home', value: url }, '*'); } catch {}
        return;
      }
      const ctrlUrl = toControllerUrl(url);
      this.deviceToPeer.forEach((sid, devId) => {
        if (this.devices[devId]) this.devices[devId].location = ctrlUrl;
        this._sendRaw({ type: 'relay', to: sid, data: this._sessionFor(devId) });
      });
    }

    vibratePeer(args) {
      const ms = Math.max(0, Number(args.MS) || 0);
      const target = String(args.ID ?? 'all').trim().toLowerCase();
      if (this.parentMode) {
        try { window.parent.postMessage({ action: 'set', key: 'vibrate', value: ms }, '*'); } catch {}
        return;
      }
      if (!target || target === 'all') {
        this.deviceToPeer.forEach((sid) => {
          this._sendRaw({ type: 'relay', to: sid, data: { type: 'ac', action: 'vibrate', time: ms } });
        });
      } else {
        const sid = this.deviceToPeer.get(Number(target));
        if (sid) this._sendRaw({ type: 'relay', to: sid, data: { type: 'ac', action: 'vibrate', time: ms } });
      }
    }

    connectController(args) {
      const clean = String(args.CODE || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (clean.length < 4) {
        console.warn('[WaterConsole] Room code must be at least 4 characters');
        return;
      }
      this.role = 'controller';
      this.code = clean;
      this._myId = -1;
      this._connect();
    }

    myId() {
      return Number.isFinite(this._myId) ? this._myId : -1;
    }

    sendToScreen(args) {
      const data = safeParse(String(args.DATA ?? ''));
      if (this.parentMode) {
        try { window.parent.postMessage({ action: 'message', data }, '*'); } catch {}
        return;
      }
      this._sendRaw({
        type: 'relay',
        data: { type: 'ac', action: 'message', from: this._myId, data }
      });
    }

    receivedData() {
      return this.lastMessageData;
    }

    receivedFrom() {
      return this.lastMessageFrom;
    }

    vibrateSelf(args) {
      this._vibrateLocal(args.MS);
    }

    jsonField(args) {
      const obj = safeParse(String(args.JSON ?? '{}'));
      const key = String(args.KEY ?? '');
      if (obj && typeof obj === 'object' && key in obj) {
        return safeStringify(obj[key]);
      }
      return '';
    }
  }

  Scratch.extensions.register(new WaterConsoleExtension());
})(Scratch);
