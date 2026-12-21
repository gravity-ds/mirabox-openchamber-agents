/*
 * OpenChamber Agents ‚Äî StreamDock plugin (Node.js 20).
 *
 * –ò—Å—Ç–æ—á–Ω–∏–∫ –¥–∞–Ω–Ω—ã—Ö ‚Äî –ª–æ–∫–∞–ª—å–Ω—ã–π HTTP API OpenChamber (127.0.0.1, —Å–ª—É—á–∞–π–Ω—ã–π –ø–æ—Ä—Ç):
 *   GET  /health                    ‚Äî –ø—Ä–æ–≤–µ—Ä–∫–∞, —á—Ç–æ —ç—Ç–æ OpenChamber
 *   GET  /api/sessions/snapshot     ‚Äî —Å—Ç–∞—Ç—É—Å—ã + "—Ç—Ä–µ–±—É–µ—Ç –≤–Ω–∏–º–∞–Ω–∏—è"
 *   GET  /api/session/:id           ‚Äî –∑–∞–≥–æ–ª–æ–≤–æ–∫, –ø—Ä–æ–µ–∫—Ç, –º–æ–¥–µ–ª—å, —Ç–æ–∫–µ–Ω—ã
 *   SSE  /api/event                 ‚Äî —á—Ç–æ –∏–º–µ–Ω–Ω–æ –¥–µ–ª–∞–µ—Ç –∞–≥–µ–Ω—Ç —Å–µ–π—á–∞—Å
 *   POST /api/sessions/:id/view     ‚Äî –ø–µ—Ä–µ–∫–ª—é—á–∏—Ç—å OpenChamber –Ω–∞ —Å–µ—Å—Å–∏—é
 *
 * –ö–∞—Ä—Ç–∏–Ω–∫–∞ –∫–Ω–æ–ø–∫–∏ —Ä–µ–Ω–¥–µ—Ä–∏—Ç—Å—è –Ω–∞—Ç–∏–≤–Ω—ã–º —Ö–µ–ª–ø–µ—Ä–æ–º oc-render.exe (GDI+ ‚Üí GIF),
 * –ø–æ—ç—Ç–æ–º—É —Ç–µ–∫—Å—Ç –æ—Å—Ç–∞—ë—Ç—Å—è —á—ë—Ç–∫–∏–º, –∞ —Ä–∞–±–æ—Ç–∞—é—â–∏–π –∞–≥–µ–Ω—Ç –∞–Ω–∏–º–∏—Ä—É–µ—Ç—Å—è.
 */
'use strict';

const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { spawn, execFile } = require('child_process');

/* ---------- WebSocket to StreamDock ---------- */

function createWsClient(port, handlers) {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
        host: '127.0.0.1',
        port: Number(port),
        path: '/',
        headers: {
            'Connection': 'Upgrade',
            'Upgrade': 'websocket',
            'Sec-WebSocket-Key': key,
            'Sec-WebSocket-Version': '13'
        }
    });

    let sock = null;
    let rxBuf = Buffer.alloc(0);

    function sendText(str) {
        if (!sock || sock.destroyed) return;
        const payload = Buffer.from(str, 'utf8');
        const len = payload.length;
        let headerLen = 2;
        if (len >= 126 && len < 65536) headerLen = 4;
        else if (len >= 65536) headerLen = 10;

        const frame = Buffer.alloc(headerLen + 4 + len);
        frame[0] = 0x81;
        let offset = 2;
        if (len < 126) {
            frame[1] = 0x80 | len;
        } else if (len < 65536) {
            frame[1] = 0x80 | 126;
            frame.writeUInt16BE(len, 2);
            offset = 4;
        } else {
            frame[1] = 0x80 | 127;
            frame.writeUInt32BE(0, 2);
            frame.writeUInt32BE(len, 6);
            offset = 10;
        }
        const mask = crypto.randomBytes(4);
        mask.copy(frame, offset);
        offset += 4;
        for (let i = 0; i < len; i++) frame[offset + i] = payload[i] ^ mask[i & 3];
        sock.write(frame);
    }

    function parseFrames() {
        while (rxBuf.length >= 2) {
            const b0 = rxBuf[0];
            const b1 = rxBuf[1];
            const opcode = b0 & 0x0f;
            const masked = (b1 & 0x80) !== 0;
            let len = b1 & 0x7f;
            let offset = 2;

            if (len === 126) {
                if (rxBuf.length < 4) return;
                len = rxBuf.readUInt16BE(2);
                offset = 4;
            } else if (len === 127) {
                if (rxBuf.length < 10) return;
                len = rxBuf.readUInt32BE(6);
                offset = 10;
            }

            const maskLen = masked ? 4 : 0;
            if (rxBuf.length < offset + maskLen + len) return;

            let data = rxBuf.slice(offset + maskLen, offset + maskLen + len);
            if (masked) {
                const m = rxBuf.slice(offset, offset + 4);
                data = Buffer.from(data);
                for (let i = 0; i < data.length; i++) data[i] ^= m[i & 3];
            }
            rxBuf = rxBuf.slice(offset + maskLen + len);

            if (opcode === 0x1) {
                if (handlers.onMessage) handlers.onMessage(data.toString('utf8'));
            } else if (opcode === 0x9) {
                if (sock && !sock.destroyed) {
                    const pong = Buffer.alloc(6 + data.length);
                    pong[0] = 0x8a;
                    pong[1] = 0x80 | (data.length & 0x7f);
                    const pm = crypto.randomBytes(4);
                    pm.copy(pong, 2);
                    for (let i = 0; i < data.length; i++) pong[6 + i] = data[i] ^ pm[i & 3];
                    sock.write(pong);
                }
            } else if (opcode === 0x8) {
                if (sock) sock.end();
                return;
            }
        }
    }

    req.on('upgrade', (res, socket, head) => {
        sock = socket;
        if (head && head.length) rxBuf = Buffer.concat([rxBuf, head]);
        if (handlers.onOpen) handlers.onOpen();
        if (rxBuf.length) parseFrames();
        socket.on('data', (chunk) => {
            rxBuf = Buffer.concat([rxBuf, chunk]);
            parseFrames();
        });
        socket.on('close', () => { if (handlers.onClose) handlers.onClose(); });
        socket.on('error', () => {});
    });
    req.on('error', () => { if (handlers.onClose) handlers.onClose(); });
    req.end();
    return { send: sendText };
}

/* ---------- Renderer process (GDI+ / GIF) ---------- */

let renderer = null;
let renderSeq = 0;
const renderPending = new Map();

function ensureRenderer() {
    if (renderer) return renderer;
    const exe = path.join(__dirname, 'bin', 'oc-render.exe');
    try {
        renderer = spawn(exe, [], { windowsHide: true });
    } catch (e) {
        renderer = null;
        return null;
    }
    let buf = '';
    renderer.stdout.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line || line[0] !== '{') continue;
            try {
                const msg = JSON.parse(line);
                const cb = renderPending.get(msg.id);
                if (cb) {
                    renderPending.delete(msg.id);
                    cb(msg.error ? null : msg.gif);
                }
            } catch (e) {}
        }
    });
    renderer.stderr.on('data', () => {});
    renderer.on('exit', () => {
        renderer = null;
        renderPending.forEach((cb) => cb(null));
        renderPending.clear();
    });
    return renderer;
}

function requestGif(model, cb) {
    const r = ensureRenderer();
    if (!r) { cb(null); return; }
    const id = ++renderSeq;
    renderPending.set(id, (b64) => {
        if (b64) cb(b64);
    });
    try {
        r.stdin.write(JSON.stringify(Object.assign({ id }, model)) + '\n');
    } catch (e) {
        renderPending.delete(id);
        cb(null);
        return;
    }
    setTimeout(() => {
        if (renderPending.has(id)) {
            renderPending.delete(id);
            cb(null);
        }
    }, 4000);
}

/* ---------- OpenChamber API ---------- */

let apiBase = null;
let apiOnline = false;
let ocPids = [];
let discovering = null;

function execAsync(cmd, args) {
    return new Promise((resolve) => {
        execFile(cmd, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out) => resolve(out || ''));
    });
}

async function discoverBase() {
    if (process.env.OPENCHAMBER_API) return process.env.OPENCHAMBER_API.replace(/\/+$/, '');
    const tl = await execAsync('tasklist', ['/FI', 'IMAGENAME eq OpenChamber.exe', '/FO', 'CSV', '/NH']);
    const pids = new Set();
    tl.split(/\r?\n/).forEach((line) => {
        const m = line.match(/^"[^"]+","(\d+)"/);
        if (m) pids.add(m[1]);
    });
    if (!pids.size) return null;
    ocPids = [...pids];

    const ns = await execAsync('netstat', ['-ano', '-p', 'TCP']);
    const ports = new Set();
    ns.split(/\r?\n/).forEach((line) => {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 5) return;
        if (!/LISTENING/i.test(parts[3])) return;
        if (!pids.has(parts[4])) return;
        const addr = parts[1];
        const i = addr.lastIndexOf(':');
        if (i < 0) return;
        const host = addr.slice(0, i);
        const port = addr.slice(i + 1);
        if (host === '127.0.0.1' || host === '0.0.0.0' || host === '[::]' || host === '[::1]') ports.add(port);
    });

    for (const port of ports) {
        const base = 'http://127.0.0.1:' + port;
        try {
            const r = await fetch(base + '/health', { signal: AbortSignal.timeout(1500) });
            if (!r.ok) continue;
            const j = await r.json();
            if (j && j.openchamberVersion) return base;
        } catch (e) {}
    }
    return null;
}

async function ensureBase(force) {
    if (!force && apiBase) return apiBase;
    if (discovering) return discovering;
    discovering = (async () => {
        try {
            apiBase = await discoverBase();
        } finally {
            discovering = null;
        }
        return apiBase;
    })();
    return discovering;
}

async function apiGet(path) {
    const base = await ensureBase();
    if (!base) throw new Error('no api');
    const r = await fetch(base + path, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
}

async function apiPost(path, body) {
    const base = await ensureBase();
    if (!base) throw new Error('no api');
    const r = await fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
}

/* ---------- Session state ---------- */

const sessions = new Map(); // id -> state
const activity = new Map(); // id -> { kind, tool, at }

function session(id) {
    let s = sessions.get(id);
    if (!s) {
        s = { id, status: 'idle', needsAttention: false, isViewed: false, lastUpdateAt: 0, lastUserMessageAt: 0 };
        sessions.set(id, s);
    }
    return s;
}

function applySnapshot(j, activeReply) {
    apiOnline = true;
    const now = Date.now();
    const st = (j && j.statusSessions) || {};
    const at = (j && j.attentionSessions) || {};

    // ÔÓÏÂ˜‡ÂÏ ‚Ò∏ Í‡Í ´ÌÂ ÔË¯ÎÓ ‚ ˝ÚÓÏ ÓÚ‚ÂÚÂª Ë ÒÌËÏ‡ÂÏ ÙÎ‡„Ë
    sessions.forEach((s) => {
        s.present = false;
        s.needsAttention = false;
        s.isViewed = false;
    });

    Object.keys(st).forEach((id) => {
        const s = session(id);
        s.present = true;
        s.lastSeen = now;
        s.status = st[id].status || 'idle';
        s.lastUpdateAt = st[id].lastUpdateAt || 0;
    });

    Object.keys(at).forEach((id) => {
        const s = session(id);
        s.present = true;
        s.lastSeen = now;
        s.needsAttention = !!at[id].needsAttention;
        s.isViewed = !!at[id].isViewed;
        if (at[id].lastUserMessageAt) s.lastUserMessageAt = at[id].lastUserMessageAt;
        if (at[id].lastStatusChangeAt) s.lastStatusChangeAt = at[id].lastStatusChangeAt;
    });

    // Â‡Î¸ÌÓ ‡·ÓÚ‡˛˘ËÂ ÒÂÒÒËË ó ÔÓ ‰‡ÌÌ˚Ï OpenCode
    const running = new Set(Object.keys((activeReply && activeReply.data) || {}));
    sessions.forEach((s) => { s.active = running.has(s.id); });
}

const detailQueue = [];
let detailBusy = false;

function queueDetails(id) {
    const s = session(id);
    if (s.detailAt && Date.now() - s.detailAt < 15000) return;
    if (s.detailLoading) return;
    if (detailQueue.includes(id)) return;
    detailQueue.push(id);
    pumpDetails();
}

function applyDetails(s, d) {
    if (!d) return;
    s.title = d.title || s.title || '';
    s.agent = d.agent || '';
    s.model = d.model || null;
    s.tokens = d.tokens || null;
    s.cost = typeof d.cost === 'number' ? d.cost : 0;
    s.dir = (d.location && d.location.directory) || '';
    s.subpath = d.subpath || '';
    s.project = projectLabel(s);
    s.detailAt = Date.now();
}

async function loadDetails(id, force) {
    const s = session(id);
    if (!force && s.detailAt && Date.now() - s.detailAt < 15000) return s;
    if (s.detailLoading) return s;
    s.detailLoading = true;
    try {
        const j = await apiGet('/api/session/' + encodeURIComponent(id));
        applyDetails(s, (j && j.data) || {});
    } catch (e) {
    } finally {
        s.detailLoading = false;
    }
    return s;
}

async function pumpDetails() {
    if (detailBusy) return;
    const id = detailQueue.shift();
    if (!id) return;
    detailBusy = true;
    try {
        await loadDetails(id, false);
    } finally {
        detailBusy = false;
        if (detailQueue.length) setTimeout(pumpDetails, 30);
    }
}

function projectLabel(s) {
    const src = s.subpath || (s.dir ? path.basename(s.dir) : '');
    return src || 'agent';
}

function shortModel(model) {
    const id = (model && model.id) || '';
    if (!id) return '';
    const low = id.toLowerCase();
    const num = (low.match(/(\d+(?:\.\d+)?)/) || [])[1];
    if (low.includes('deepseek')) return 'DS ' + (num || '');
    if (low.includes('claude')) return 'CL';
    if (low.includes('gpt')) return 'GPT';
    if (low.includes('gemini')) return 'GEM';
    if (low.includes('qwen')) return 'QWEN';
    if (low.includes('llama')) return 'LLM';
    return id.split(/[-/]/)[0].slice(0, 6).toUpperCase();
}

function fmtElapsed(ms) {
    if (!(ms > 0)) return '';
    const s = Math.floor(ms / 1000);
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm';
    const h = Math.floor(m / 60);
    return h + 'h ' + (m % 60) + 'm';
}

const ACTIVE_GRACE_MS = 6000;   // ‰‡∏Ï ÒÚ‡ÚÛÒÛ ‰Ó„Ì‡Ú¸ ÒÓ·˚ÚËÂ
const STALE_MS = 45000;         // busy ·ÂÁ ‡ÍÚË‚ÌÓÒÚË ‰ÓÎ¸¯Â ó Ò˜ËÚ‡ÂÏ Ô‡ÛÁÓÈ

function stateOf(s) {
    if (!apiOnline) return 'offline';
    const now = Date.now();
    const age = s.lastUpdateAt ? now - s.lastUpdateAt : Infinity;
    if (s.status === 'busy') {
        // ÒÚ‡ÚÛÒ busy, ÌÓ ‡„ÂÌÚ ÌÂ ˜ËÒÎËÚÒˇ ‚ /api/session/active ó ÁÌ‡˜ËÚ ‚ÒÚ‡Î Ì‡ Ô‡ÛÁÛ
        if (s.active === false && age > ACTIVE_GRACE_MS) return 'paused';
        // busy, ÌÓ ‰‡ÌÌ˚Â ‰‡‚ÌÓ ÌÂ Ó·ÌÓ‚ÎˇÎËÒ¸ ó ÚÓÊÂ Ô‡ÛÁ‡/Á‡‚ËÒ‡ÌËÂ
        if (age > STALE_MS) return 'paused';
        return 'working';
    }
    if (s.needsAttention && !s.isViewed) return 'attention';
    return 'idle';
}

function statusWord(st) {
    switch (st) {
        case 'working': return 'WORK';
        case 'attention': return 'ASK';
        case 'paused': return 'PAUSE';
        case 'offline': return 'OFF';
        case 'error': return 'ERR';
        default: return 'IDLE';
    }
}

function detailText(s, st) {
    const now = Date.now();
    if (st === 'working') {
        const a = activity.get(s.id);
        const what = (a && a.tool) ? a.tool : 'working';
        const from = s.lastUserMessageAt || s.lastUpdateAt || 0;
        const el = from ? fmtElapsed(now - from) : '';
        return el ? (what + ' ¬∑ ' + el) : what;
    }
    if (st === 'attention') {
        const from = s.lastStatusChangeAt || s.lastUpdateAt || 0;
        const el = from ? fmtElapsed(now - from) : '';
        return el ? ('needs you ¬∑ ' + el) : 'needs you';
    }
    if (st === 'offline') return 'OpenChamber –Ω–µ–¥–æ—Å—Ç—É–ø–µ–Ω';
    const from = s.lastUpdateAt || 0;
    const el = from ? fmtElapsed(now - from) : '';
    return el ? ('idle ¬∑ ' + el) : 'idle';
}

function buildModel(s, design) {
    const st = stateOf(s);
    const working = st === 'working';
    return {
        design: design || 'neon',
        state: st,
        project: projectLabel(s),
        status: statusWord(st),
        detail: detailText(s, st),
        model: shortModel(s.model),
        frames: working ? 8 : (st === 'attention' ? 6 : (st === 'paused' ? 2 : 1)),
        delay: 8
    };
}

/* ---------- SSE ---------- */

let sseAbort = null;

async function sseLoop() {
    const base = await ensureBase();
    if (!base) {
        setTimeout(sseLoop, 5000);
        return;
    }
    sseAbort = new AbortController();
    try {
        const r = await fetch(base + '/api/event', {
            headers: { Accept: 'text/event-stream' },
            signal: sseAbort.signal
        });
        if (!r.ok || !r.body) throw new Error('sse ' + r.status);
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let idx;
            while ((idx = buf.indexOf('\n\n')) >= 0) {
                const chunk = buf.slice(0, idx);
                buf = buf.slice(idx + 2);
                const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
                if (!dataLine) continue;
                try {
                    const ev = JSON.parse(dataLine.slice(5).trim());
                    onEvent(ev);
                } catch (e) {}
            }
        }
    } catch (e) {
    }
    setTimeout(sseLoop, 2000);
}

function onEvent(ev) {
    const d = (ev && ev.data) || {};
    const id = d.sessionID || d.sessionId;
    if (!id) return;
    const type = ev.type || '';
    let tool = '';
    if (type === 'session.tool.called') {
        tool = d.tool || d.name || (d.part && d.part.tool) || 'tool';
    } else if (type === 'session.execution.started') {
        tool = 'start';
        const s = session(id);
        s.lastUserMessageAt = s.lastUserMessageAt || Date.now();
    } else if (type === 'session.reasoning.delta') {
        tool = 'think';
    } else if (type === 'session.text.delta') {
        tool = 'write';
    } else if (type === 'permission.asked') {
        tool = 'permission';
    } else if (type === 'session.idle' || type === 'session.execution.succeeded' || type === 'session.execution.failed') {
        tool = 'done';
    }
    if (tool) {
        const prev = activity.get(id);
        activity.set(id, { tool, at: Date.now(), kind: type });
        // –æ–±–Ω–æ–≤–ª—è–µ–º –ø–ª–∏—Ç–∫—É —Å—Ä–∞–∑—É, –µ—Å–ª–∏ —ç—Ç–æ —Å–º–µ–Ω–∞ –∏–Ω—Å—Ç—Ä—É–º–µ–Ω—Ç–∞
        if (!prev || prev.tool !== tool) scheduleRender();
    }
}

/* ---------- Rendering views ---------- */

const ACTION = {
    session: 'com.openchamber.agents.session',
    all: 'com.openchamber.agents.all',
    attention: 'com.openchamber.agents.attention'
};

const DESIGNS = ['neon', 'terminal', 'radar', 'minimal', 'split', 'cyberpunk'];
const LAYOUTS = ['rows', 'grid', 'count'];

let ws = null;
let pluginUUID = '';
const views = {};

function send(event, ctx, payload) {
    if (!ws) return;
    ws.send(JSON.stringify({ event: event, context: ctx, payload: payload || {} }));
}

function clearTitle(ctx) { send('setTitle', ctx, { title: '', target: 0 }); }
function setImage(ctx, url) { send('setImage', ctx, { image: url, target: 0 }); }
function saveSettings(ctx, payload) { send('setSettings', ctx, payload); }

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function svgUrl(inner) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">' + inner + '</svg>';
    return 'data:image/svg+xml;charset=utf8,' + encodeURIComponent(svg);
}

const FONT = 'Segoe UI';

const COLORS = {
    working: { bg: '#0c4a6e', accent: '#38bdf8', text: '#bae6fd' },
    idle: { bg: '#065f46', accent: '#4ade80', text: '#a7f3d0' },
    attention: { bg: '#78350f', accent: '#fbbf24', text: '#fde68a' },
    error: { bg: '#7f1d1d', accent: '#f87171', text: '#fecaca' },
    offline: { bg: '#334155', accent: '#94a3b8', text: '#e2e8f0' }
};

function shortText(s, n) {
    const str = String(s || '');
    return str.length <= n ? str : str.slice(0, n - 1) + '‚Ä¶';
}

function orderedSessions() {
    const list = [...sessions.values()].filter((s) => s.id && s.present !== false);
    list.sort((a, b) => {
        const aw = a.status === 'busy' ? 1 : 0;
        const bw = b.status === 'busy' ? 1 : 0;
        if (aw !== bw) return bw - aw;
        return (b.lastUpdateAt || 0) - (a.lastUpdateAt || 0);
    });
    return list;
}

function resolveSession(v) {
    if (v.sessionId && sessions.has(v.sessionId)) return session(v.sessionId);
    const list = orderedSessions();
    return list.length ? list[0] : null;
}

function renderAllTile(list, layout) {
    const top = list.slice(0, 4);
    if (!top.length) {
        return svgUrl(
            '<rect width="144" height="144" rx="22" fill="#0b0f17"/>' +
            '<rect x="3" y="3" width="138" height="138" rx="19" fill="none" stroke="#334155" stroke-width="4"/>' +
            '<text x="72" y="70" fill="#94a3b8" font-family="' + FONT + '" font-size="18" font-weight="bold" text-anchor="middle">–ù–ï–¢ –°–ï–°–°–ò–ô</text>' +
            '<text x="72" y="96" fill="#64748b" font-family="' + FONT + '" font-size="14" font-weight="bold" text-anchor="middle">OpenChamber</text>'
        );
    }
    if (layout === 'count') {
        const busy = list.filter((s) => s.status === 'busy').length;
        const att = list.filter((s) => s.needsAttention).length;
        const col = att ? COLORS.attention : (busy ? COLORS.working : COLORS.idle);
        return svgUrl(
            '<rect width="144" height="144" rx="22" fill="#0b0f17"/>' +
            '<rect x="3" y="3" width="138" height="138" rx="19" fill="none" stroke="' + col.accent + '" stroke-width="4"/>' +
            '<text x="72" y="42" fill="' + col.text + '" font-family="' + FONT + '" font-size="15" font-weight="bold" text-anchor="middle">' + busy + ' / ' + list.length + ' WORK</text>' +
            '<text x="72" y="94" fill="#ffffff" font-family="' + FONT + '" font-size="52" font-weight="bold" text-anchor="middle">' + busy + '</text>' +
            '<text x="72" y="122" fill="' + col.accent + '" font-family="' + FONT + '" font-size="14" font-weight="bold" text-anchor="middle">' + (att ? att + ' –∂–¥—É—Ç –æ—Ç–≤–µ—Ç–∞' : '–≤—Å–µ –∑–∞–Ω—è—Ç—ã –¥–µ–ª–æ–º') + '</text>'
        );
    }
    const rowH = Math.floor(124 / top.length);
    let body = '';
    top.forEach((s, i) => {
        const st = stateOf(s);
        const c = COLORS[st] || COLORS.idle;
        const y = 10 + i * rowH;
        body +=
            '<rect x="6" y="' + y + '" width="132" height="' + (rowH - 4) + '" rx="8" fill="#111827"/>' +
            '<circle cx="18" cy="' + (y + (rowH - 4) / 2) + '" r="5" fill="' + c.accent + '"/>' +
            '<text x="30" y="' + (y + (rowH - 4) / 2 + 5) + '" fill="#ffffff" font-family="' + FONT + '" font-size="' + Math.max(12, Math.min(16, rowH - 10)) + '" font-weight="bold">' + esc(shortText(projectLabel(s), 11)) + '</text>' +
            '<text x="132" y="' + (y + (rowH - 4) / 2 + 5) + '" fill="' + c.accent + '" font-family="' + FONT + '" font-size="' + Math.max(12, Math.min(16, rowH - 10)) + '" font-weight="bold" text-anchor="end">' + statusWord(st) + '</text>';
    });
    return svgUrl(
        '<rect width="144" height="144" rx="22" fill="#0b0f17"/>' +
        '<rect x="3" y="3" width="138" height="138" rx="19" fill="none" stroke="#1e293b" stroke-width="3"/>' + body
    );
}

function renderAttentionTile() {
    const att = [...sessions.values()].filter((s) => s.needsAttention);
    const c = att.length ? COLORS.attention : COLORS.idle;
    const first = att[0];
    return svgUrl(
        '<rect width="144" height="144" rx="22" fill="#0b0f17"/>' +
        '<rect x="3" y="3" width="138" height="138" rx="19" fill="none" stroke="' + c.accent + '" stroke-width="5"/>' +
        '<text x="72" y="30" fill="' + c.text + '" font-family="' + FONT + '" font-size="15" font-weight="bold" text-anchor="middle">' + (att.length ? '–ñ–î–£–¢ –û–¢–í–ï–¢–ê' : '–í–°–Å –ß–ò–°–¢–û') + '</text>' +
        '<text x="72" y="94" fill="#ffffff" font-family="' + FONT + '" font-size="58" font-weight="bold" text-anchor="middle">' + att.length + '</text>' +
        '<text x="72" y="124" fill="' + c.accent + '" font-family="' + FONT + '" font-size="14" font-weight="bold" text-anchor="middle">' + (first ? esc(shortText(projectLabel(first), 14)) : '–Ω–∞–∂–º–∏—Ç–µ –¥–ª—è –æ–±–Ω–æ–≤–ª–µ–Ω–∏—è') + '</text>'
    );
}

function forceRenderAll() {
    Object.keys(views).forEach((ctx) => {
        const v = views[ctx];
        if (v) { v.lastKey = null; v.lastAt = 0; }
    });
    renderAll();
}

let renderScheduled = false;
function scheduleRender() {
    if (renderScheduled) return;
    renderScheduled = true;
    setTimeout(() => { renderScheduled = false; renderAll(); }, 60);
}

function renderAll() {
    Object.keys(views).forEach((ctx) => {
        const v = views[ctx];
        if (!v) return;
        clearTitle(ctx);
        if (v.kind === 'session') {
            const s = resolveSession(v);
            if (!s) {
                requestGif({
                    design: v.design, state: 'offline', project: 'OpenChamber',
                    status: 'OFF', detail: '–Ω–µ—Ç —Å–µ—Å—Å–∏–π', model: '', frames: 1, delay: 10
                }, (b64) => { if (b64) setImage(ctx, 'data:image/gif;base64,' + b64); });
                return;
            }
            queueDetails(s.id);
            const model = buildModel(s, v.design);
            const key = JSON.stringify(model);
            const working = model.state === 'working' || model.state === 'attention';
            const ttl = working ? 2000 : 12000;
            const now = Date.now();
            if (key === v.lastKey && now - (v.lastAt || 0) < ttl) return;
            v.lastKey = key;
            v.lastAt = now;
            requestGif(model, (b64) => {
                if (b64) setImage(ctx, 'data:image/gif;base64,' + b64);
            });
        } else if (v.kind === 'all') {
            const list = orderedSessions();
            list.slice(0, 4).forEach((s) => queueDetails(s.id));
            setImage(ctx, renderAllTile(list, v.layout));
        } else {
            setImage(ctx, renderAttentionTile());
        }
    });
}

/* ---------- Polling ---------- */

async function pollStatus() {
    try {
        const [snap, active] = await Promise.all([
            apiGet('/api/sessions/snapshot'),
            apiGet('/api/session/active').catch(() => null)
        ]);
        applySnapshot(snap, active);
        scheduleRender();
    } catch (e) {
        apiOnline = false;
        apiBase = null;
        scheduleRender();
    }
}

/* ---------- Switching ---------- */

function focusOpenChamber() {
    if (!ocPids.length) return;
    const args = ['-NoProfile', '-Command', '(New-Object -ComObject WScript.Shell).AppActivate(' + ocPids[0] + ') | Out-Null'];
    execFile('powershell.exe', args, { windowsHide: true }, () => {});
}

async function switchTo(id) {
    if (!id) return;
    try {
        await apiPost('/api/sessions/' + encodeURIComponent(id) + '/view', {});
        const s = session(id);
        s.needsAttention = false;
        s.isViewed = true;
        focusOpenChamber();
        scheduleRender();
    } catch (e) {}
}

/* ---------- StreamDock events ---------- */

function handleMessage(msg) {
    switch (msg.event) {
        case 'willAppear': {
            const s = (msg.payload && msg.payload.settings) || {};
            if (msg.action === ACTION.session) {
                views[msg.context] = {
                    kind: 'session',
                    design: DESIGNS.includes(s.design) ? s.design : 'neon',
                    sessionId: s.sessionId || ''
                };
            } else if (msg.action === ACTION.all) {
                views[msg.context] = {
                    kind: 'all',
                    layout: LAYOUTS.includes(s.layout) ? s.layout : 'rows'
                };
            } else if (msg.action === ACTION.attention) {
                views[msg.context] = { kind: 'attention' };
            }
            pollStatus();
            renderAll();
            break;
        }
        case 'willDisappear':
            delete views[msg.context];
            break;
        case 'keyDown':
        case 'dialDown': {
            const v = views[msg.context];
            if (!v) break;
            if (v.kind === 'session') {
                const s = resolveSession(v);
                if (s) switchTo(s.id);
            } else if (v.kind === 'attention') {
                const first = [...sessions.values()].find((x) => x.needsAttention);
                if (first) switchTo(first.id);
                else pollStatus();
            } else {
                pollStatus();
                forceRenderAll();
            }
            break;
        }
        case 'dialRotate': {
            const v = views[msg.context];
            if (!v) break;
            const ticks = (msg.payload && msg.payload.ticks) || 0;
            if (!ticks) break;
            const step = ticks >= 0 ? 1 : -1;
            if (v.kind === 'session') {
                const list = orderedSessions();
                if (!list.length) break;
                let idx = list.findIndex((s) => s.id === v.sessionId);
                if (idx < 0) idx = -1;
                idx = (idx + step + list.length) % list.length;
                v.sessionId = list[idx].id;
                saveSettings(msg.context, { design: v.design, sessionId: v.sessionId });
                v.lastKey = null;
                renderAll();
            } else if (v.kind === 'all') {
                const i = LAYOUTS.indexOf(v.layout);
                v.layout = LAYOUTS[(i + step + LAYOUTS.length) % LAYOUTS.length];
                saveSettings(msg.context, { layout: v.layout });
                renderAll();
            }
            break;
        }
        case 'didReceiveSettings': {
            const s = (msg.payload && msg.payload.settings) || {};
            const v = views[msg.context];
            if (!v) break;
            if (v.kind === 'session') {
                if (s.design && DESIGNS.includes(s.design)) v.design = s.design;
                if (s.sessionId !== undefined) v.sessionId = s.sessionId || '';
                v.lastKey = null;
            } else if (v.kind === 'all') {
                if (s.layout && LAYOUTS.includes(s.layout)) v.layout = s.layout;
            }
            renderAll();
            break;
        }
        case 'sendToPlugin': {
            const p = msg.payload || {};
            forceRenderAll();
            // ÒÌ‡˜‡Î‡ Ó·ÌÓ‚ÎˇÂÏ ‰‡ÌÌ˚Â, ÔÓÚÓÏ ÓÚ‚Â˜‡ÂÏ ËÌÒÔÂÍÚÓÛ ó ËÌ‡˜Â ÒÔËÒÓÍ ÔÛÒÚÓÈ
            pollStatus().then(async () => {
                if (p.cmd !== 'list') return;
                const ids = orderedSessions().map((s) => s.id);
                await Promise.all(ids.map((id) => loadDetails(id, true)));
                const list = orderedSessions().map((s) => ({
                    id: s.id,
                    title: s.title || s.id,
                    project: projectLabel(s),
                    state: stateOf(s),
                    model: shortModel(s.model),
                    busy: s.status === 'busy',
                    attention: !!s.needsAttention
                }));
                send('sendToPropertyInspector', msg.context, { sessions: list, apiOnline });
            });
            break;
        }
        default:
            break;
    }
}

/* ---------- Entry ---------- */

function parseArgs(argv) {
    const out = {};
    for (let i = 2; i < argv.length; i++) {
        const a = argv[i];
        if (a === '-port' && argv[i + 1]) out.port = argv[++i];
        else if (a === '-pluginUUID' && argv[i + 1]) out.uuid = argv[++i];
        else if (a === '-registerEvent' && argv[i + 1]) out.registerEvent = argv[++i];
    }
    if (!out.port && argv[3]) {
        out.port = argv[3];
        out.uuid = argv[5];
        out.registerEvent = argv[7];
    }
    return out;
}

const args = parseArgs(process.argv);
if (args.port && args.uuid && args.registerEvent) {
    pluginUUID = args.uuid;

    setInterval(pollStatus, 1500);
    setInterval(() => {
        const now = Date.now();
        sessions.forEach((s, id) => {
            if (!s.present && s.lastSeen && now - s.lastSeen > 120000) sessions.delete(id);
        });
        sessions.forEach((s) => {
            if (s.present !== false && (s.status === 'busy' || s.needsAttention)) queueDetails(s.id);
        });
        renderAll();
    }, 1000);

    ws = createWsClient(args.port, {
        onOpen: () => ws.send(JSON.stringify({ event: args.registerEvent, uuid: pluginUUID })),
        onMessage: (raw) => {
            try { handleMessage(JSON.parse(raw)); } catch (e) {}
        },
        onClose: () => {
            if (renderer) { try { renderer.kill(); } catch (e) {} }
            process.exit(0);
        }
    });

    sseLoop();
}
