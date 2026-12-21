(function () {
    'use strict';

    var ws = null;
    var piUUID = '';
    var actionUUID = '';

    var DESIGNS = [
        ['neon', 'Neon Pulse'],
        ['terminal', 'Terminal'],
        ['radar', 'Radar'],
        ['minimal', 'Minimal'],
        ['split', 'Split'],
        ['cyberpunk', 'Cyberpunk']
    ];
    var LAYOUTS = [
        ['rows', 'Список'],
        ['grid', 'Плитка'],
        ['count', 'Счётчик']
    ];

    function $(id) { return document.getElementById(id); }

    function renderCards(containerId, items, active, attribute) {
        var grid = $(containerId);
        if (!grid) return;
        grid.innerHTML = '';
        items.forEach(function (it) {
            var el = document.createElement('div');
            el.className = 'design-card' + (it[0] === active ? ' active' : '');
            el.setAttribute(attribute, it[0]);
            el.textContent = it[1];
            grid.appendChild(el);
        });
    }

    function activeValue(containerId, attribute) {
        var el = $(containerId).querySelector('.active');
        return el ? el.getAttribute(attribute) : '';
    }

    function sendSettings() {
        if (!ws || ws.readyState !== 1) return;
        var payload = {};
        if (actionUUID === 'com.openchamber.agents.session') {
            payload.design = activeValue('designGrid', 'data-design') || 'neon';
            payload.sessionId = $('sessionId').value || '';
        } else if (actionUUID === 'com.openchamber.agents.all') {
            payload.layout = activeValue('layoutGrid', 'data-layout') || 'rows';
        }
        ws.send(JSON.stringify({ event: 'setSettings', context: piUUID, payload: payload }));
    }

    var STATE_LABEL = {
        working: 'работает',
        idle: 'свободна',
        attention: 'ждёт ответа',
        offline: 'нет связи',
        error: 'ошибка'
    };

    function setSessions(list, apiOnline) {
        var sel = $('sessionId');
        if (!sel) return;
        var current = sel.value;
        sel.innerHTML = '<option value="">Авто (самая активная)</option>';
        (list || []).forEach(function (s) {
            var opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = (s.project || 'agent') + ' — ' + (s.title || s.id).slice(0, 38) + ' [' + (STATE_LABEL[s.state] || s.state) + ']';
            sel.appendChild(opt);
        });
        sel.value = current;

        var lines = (list || []).map(function (s) {
            return '• ' + (s.project || 'agent') + ': ' + (STATE_LABEL[s.state] || s.state) + (s.model ? ' · ' + s.model : '');
        });
        setStatus(apiOnline === false ? 'OpenChamber API недоступен' : (lines.join('\n') || 'Сессий не найдено'));
    }

    function setStatus(text) {
        var el = $('status');
        if (el) el.textContent = text;
    }

    function connectElgatoStreamDeckSocket(inPort, inPropertyInspectorUUID, inRegisterEvent, inInfo, inActionInfo) {
        piUUID = inPropertyInspectorUUID;
        var settings = {};
        try {
            var ai = JSON.parse(inActionInfo || '{}');
            actionUUID = ai.action || '';
            settings = (ai.payload && ai.payload.settings) || {};
        } catch (e) {}

        var isSession = actionUUID === 'com.openchamber.agents.session';
        var isAll = actionUUID === 'com.openchamber.agents.all';
        if ($('sessionRow')) $('sessionRow').style.display = isSession ? 'block' : 'none';
        if ($('layoutRow')) $('layoutRow').style.display = isAll ? 'block' : 'none';
        if ($('designRow')) $('designRow').style.display = isSession ? 'block' : 'none';
        if ($('attentionNote')) $('attentionNote').style.display = (actionUUID === 'com.openchamber.agents.attention') ? 'block' : 'none';

        renderCards('designGrid', DESIGNS, settings.design || 'neon', 'data-design');
        renderCards('layoutGrid', LAYOUTS, settings.layout || 'rows', 'data-layout');

        ws = new WebSocket('ws://127.0.0.1:' + inPort);
        ws.onopen = function () {
            ws.send(JSON.stringify({ event: inRegisterEvent, uuid: piUUID }));
            ws.send(JSON.stringify({ event: 'getSettings', context: piUUID }));
            ws.send(JSON.stringify({ event: 'sendToPlugin', context: piUUID, payload: { cmd: 'list' } }));
        };
        ws.onmessage = function (evt) {
            var msg;
            try { msg = JSON.parse(evt.data); } catch (e) { return; }
            if (msg.event === 'didReceiveSettings' && msg.payload && msg.payload.settings) {
                var s = msg.payload.settings;
                if (s.design) renderCards('designGrid', DESIGNS, s.design, 'data-design');
                if (s.layout) renderCards('layoutGrid', LAYOUTS, s.layout, 'data-layout');
                if (s.sessionId && $('sessionId')) $('sessionId').value = s.sessionId;
            }
            if (msg.event === 'sendToPropertyInspector' && msg.payload) {
                setSessions(msg.payload.sessions, msg.payload.apiOnline);
            }
        };
    }

    window.connectElgatoStreamDeckSocket = connectElgatoStreamDeckSocket;

    ['designGrid', 'layoutGrid'].forEach(function (id) {
        var grid = $(id);
        if (!grid) return;
        grid.addEventListener('click', function (e) {
            var card = e.target.closest ? e.target.closest('.design-card') : null;
            if (!card) return;
            var cards = grid.querySelectorAll('.design-card');
            for (var i = 0; i < cards.length; i++) cards[i].classList.remove('active');
            card.classList.add('active');
            sendSettings();
        });
    });

    if ($('sessionId')) $('sessionId').addEventListener('change', sendSettings);

    if ($('refresh')) {
        $('refresh').addEventListener('click', function () {
            if (ws && ws.readyState === 1) {
                ws.send(JSON.stringify({ event: 'sendToPlugin', context: piUUID, payload: { cmd: 'list' } }));
            }
        });
    }
})();
