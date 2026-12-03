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
          { blockType: Scratch.BlockType.LABEL, text: 'Общие и события' },
          {
            opcode: 'setRole',
            blockType: Scratch.BlockType.COMMAND,
            text: 'выбрать роль [ROLE]',
            arguments: {
              ROLE: { type: Scratch.ArgumentType.STRING, menu: 'roles', defaultValue: 'screen' }
            }
          },
          {
            opcode: 'setServerUrl',
            blockType: Scratch.BlockType.COMMAND,
            text: 'сервер сигналинга [URL]',
            arguments: {
              URL: { type: Scratch.ArgumentType.STRING, defaultValue: DEFAULT_SIGNAL_URL }
            }
          },
          {
            opcode: 'connectionStatus',
            blockType: Scratch.BlockType.REPORTER,
            text: 'статус соединения'
          },
          {
            opcode: 'isConnected',
            blockType: Scratch.BlockType.BOOLEAN,
            text: 'подключено?'
          },
          {
            opcode: 'whenDeviceConnected',
            blockType: Scratch.BlockType.EVENT,
            text: 'когда устройство подключилось',
            isEdgeActivated: false
          },
          {
            opcode: 'whenDeviceDisconnected',
            blockType: Scratch.BlockType.EVENT,
            text: 'когда устройство отключилось',
            isEdgeActivated: false
          },
          {
            opcode: 'whenMessageReceived',
            blockType: Scratch.BlockType.EVENT,
            text: 'когда получено сообщение',
            isEdgeActivated: false
          },

          { blockType: Scratch.BlockType.LABEL, text: 'Screen (экран)' },
          {
            opcode: 'startScreen',
            blockType: Scratch.BlockType.COMMAND,
            text: 'открыть комнату с кодом [CODE]',
            arguments: {
              CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
            }
          },
          {
            opcode: 'roomCode',
            blockType: Scratch.BlockType.REPORTER,
            text: 'код комнаты'
          },
          {
            opcode: 'controllerCount',
            blockType: Scratch.BlockType.REPORTER,
            text: 'число контроллеров'
          },
          {
            opcode: 'activePlayersList',
            blockType: Scratch.BlockType.REPORTER,
            text: 'активные игроки'
          },
          {
            opcode: 'setActivePlayers',
            blockType: Scratch.BlockType.COMMAND,
            text: 'активные игроки [LIST]',
            arguments: {
              LIST: { type: Scratch.ArgumentType.STRING, defaultValue: '[1,2]' }
            }
          },
          {
            opcode: 'sendToDevice',
            blockType: Scratch.BlockType.COMMAND,
            text: 'отправить [DATA] игроку [ID]',
            arguments: {
              DATA: { type: Scratch.ArgumentType.STRING, defaultValue: '{"ping":1}' },
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '1' }
            }
          },
          {
            opcode: 'broadcast',
            blockType: Scratch.BlockType.COMMAND,
            text: 'отправить всем [DATA]',
            arguments: {
              DATA: { type: Scratch.ArgumentType.STRING, defaultValue: '{"ping":1}' }
            }
          },
          {
            opcode: 'deviceConnectedId',
            blockType: Scratch.BlockType.REPORTER,
            text: 'подключившееся устройство'
          },
          {
            opcode: 'deviceDisconnectedId',
            blockType: Scratch.BlockType.REPORTER,
            text: 'отключившееся устройство'
          },
          {
            opcode: 'isDeviceConnected',
            blockType: Scratch.BlockType.BOOLEAN,
            text: 'устройство [ID] подключилось?',
            arguments: {
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '1' }
            }
          },
          {
            opcode: 'setDeviceState',
            blockType: Scratch.BlockType.COMMAND,
            text: 'устройство [ID] состояние [JSON]',
            arguments: {
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '0' },
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '{"round":1}' }
            }
          },
          {
            opcode: 'getDeviceState',
            blockType: Scratch.BlockType.REPORTER,
            text: 'состояние устройства [ID]',
            arguments: {
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: '0' }
            }
          },
          {
            opcode: 'openGame',
            blockType: Scratch.BlockType.COMMAND,
            text: 'открыть игру [URL]',
            arguments: {
              URL: { type: Scratch.ArgumentType.STRING, defaultValue: 'https://vi2.hs.vc/abcd/waterconsole/demo/screen.html' }
            }
          },
          {
            opcode: 'vibratePeer',
            blockType: Scratch.BlockType.COMMAND,
            text: 'вибрация [MS] мс игроку [ID]',
            arguments: {
              MS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 200 },
              ID: { type: Scratch.ArgumentType.STRING, defaultValue: 'all' }
            }
          },

          { blockType: Scratch.BlockType.LABEL, text: 'Controller (контроллер)' },
          {
            opcode: 'connectController',
            blockType: Scratch.BlockType.COMMAND,
            text: 'подключиться с кодом [CODE]',
            arguments: {
              CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
            }
          },
          {
            opcode: 'myId',
            blockType: Scratch.BlockType.REPORTER,
            text: 'мой id'
          },
          {
            opcode: 'sendToScreen',
            blockType: Scratch.BlockType.COMMAND,
            text: 'отправить [DATA]',
            arguments: {
              DATA: { type: Scratch.ArgumentType.STRING, defaultValue: '{"btn":"A"}' }
            }
          },
          {
            opcode: 'receivedData',
            blockType: Scratch.BlockType.REPORTER,
            text: 'получено'
          },
          {
            opcode: 'receivedFrom',
            blockType: Scratch.BlockType.REPORTER,
            text: 'получено от'
          },
          {
            opcode: 'vibrateSelf',
            blockType: Scratch.BlockType.COMMAND,
            text: 'вибрация [MS] мс',
            arguments: {
              MS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 200 }
            }
          },
          {
            opcode: 'jsonField',
            blockType: Scratch.BlockType.REPORTER,
            text: 'поле [KEY] из [JSON]',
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
              { text: 'screen', value: 'screen' },
              { text: 'controller', value: 'controller' }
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
