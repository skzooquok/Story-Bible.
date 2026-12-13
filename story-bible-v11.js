// Story Bible — extension for SillyTavern
// Projects, character profiles, relationships, storylines, scenes, who-knows-what, world, rules.
// Active entries are assembled into one block and injected into the prompt.

console.log('[Story Bible] v0.11.0 script executing');

// Load our stylesheet from this module's own folder, so it works even if ST skips manifest "css".
try {
    if (!document.getElementById('sb-css')) {
        const l = document.createElement('link');
        l.id = 'sb-css';
        l.rel = 'stylesheet';
        l.href = new URL('./sb-style-v11.css', import.meta.url).href + '?v=' + Date.now();
        document.head.appendChild(l);
    }
} catch { /* ignore */ }

// Uses only the official SillyTavern.getContext() API, so it survives internal changes.
const getContext = () => globalThis.SillyTavern.getContext();
const saveSettingsDebounced = () => { try { getContext().saveSettingsDebounced(); } catch (e) { console.warn('[Story Bible] save failed', e); } };
const IN_CHAT = 1; // extension_prompt_types.IN_CHAT
const ROLE_SYSTEM = 0; // extension_prompt_roles.SYSTEM

function showErr(e, where) {
    console.error('[Story Bible]', where, e);
    try {
        const d = document.createElement('div');
        d.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:99999;padding:10px 12px;border-radius:10px;background:#5a1020;color:#fff;font:14px sans-serif;';
        d.textContent = `Story Bible: ошибка (${where}): ${e && e.message ? e.message : e}`;
        d.onclick = () => d.remove();
        document.body.appendChild(d);
        setTimeout(() => d.remove(), 20000);
    } catch { /* nothing else to do */ }
}

const MOD = 'story_bible';
const PROMPT_KEY = 'story_bible_prompt';

/* ---------- schema: sections and their fields ---------- */
// field: k = key, l = label in UI, p = label in prompt, t = line | area | sel, o = options, priv = never sent to model
const SECTIONS = {
    characters: {
        label: 'Персонажи', icon: 'fa-user', head: 'CHARACTERS', titleLabel: 'Имя',
        fields: [
            { k: 'aliases', l: 'Другие имена, прозвища, обращения', p: 'Also called', t: 'line' },
            { k: 'summary', l: 'Кратко: кто это, возраст, роль', p: 'Who', t: 'area' },
            { k: 'appearance', l: 'Внешность', p: 'Appearance', t: 'area' },
            { k: 'personality', l: 'Характер', p: 'Personality', t: 'area' },
            { k: 'history', l: 'История', p: 'Background', t: 'area' },
            { k: 'goals', l: 'Желания и страхи', p: 'Wants and fears', t: 'area' },
            { k: 'speech', l: 'Манера речи, словечки', p: 'Speech', t: 'area' },
        ],
    },
    state: {
        label: 'Состояние сейчас', icon: 'fa-heart-pulse', head: 'CURRENT STATE', titleLabel: 'Персонаж',
        fields: [
            { k: 'where', l: 'Где находится', p: 'Location', t: 'line' },
            { k: 'body', l: 'Самочувствие, травмы, одежда', p: 'Condition', t: 'area' },
            { k: 'mood', l: 'Настроение', p: 'Mood', t: 'area' },
        ],
    },
    relationships: {
        label: 'Отношения', icon: 'fa-heart', head: 'RELATIONSHIPS', titleLabel: 'Кто с кем',
        fields: [
            { k: 'kind', l: 'Тип (любовные, семейные, вражда…)', p: 'Type', t: 'line' },
            { k: 'now', l: 'Как обстоят дела сейчас', p: 'Current state', t: 'area' },
            { k: 'history', l: 'История', p: 'History', t: 'area' },
            { k: 'address', l: 'Как обращаются друг к другу (ты/вы, имена)', p: 'Forms of address', t: 'area' },
        ],
    },
    knowledge: {
        label: 'Кто что знает', icon: 'fa-eye-slash', head: 'WHO KNOWS WHAT', titleLabel: 'Факт или секрет',
        fields: [
            { k: 'knows', l: 'Кто знает', p: 'Known by', t: 'line' },
            { k: 'hidden', l: 'От кого скрыто', p: 'Hidden from', t: 'line' },
            { k: 'details', l: 'Подробности', p: 'Details', t: 'area' },
        ],
    },
    storylines: {
        label: 'Сюжет и линии', icon: 'fa-route', head: 'STORYLINES', titleLabel: 'Название линии',
        fields: [
            { k: 'status', l: 'Статус', p: 'Status', t: 'sel', o: ['Идёт', 'На паузе', 'Закрыта', 'Запланирована'] },
            { k: 'about', l: 'О чём линия', p: 'About', t: 'area' },
            { k: 'done', l: 'Что уже было', p: 'Happened so far', t: 'area' },
            { k: 'next', l: 'Что дальше', p: 'Planned next', t: 'area' },
        ],
    },
    scenes: {
        label: 'Ключевые сцены', icon: 'fa-clapperboard', head: 'KEY SCENES', titleLabel: 'Название сцены',
        fields: [
            { k: 'status', l: 'Статус', p: 'Status', t: 'sel', o: ['Была', 'Будет', 'Идёт сейчас'] },
            { k: 'when', l: 'Когда в истории (дата, глава)', p: 'When', t: 'line' },
            { k: 'what', l: 'Что происходит', p: 'What happens', t: 'area' },
            { k: 'after', l: 'Последствия', p: 'Consequences', t: 'area' },
        ],
    },
    world: {
        label: 'Мир и места', icon: 'fa-earth-europe', head: 'WORLD', titleLabel: 'Что это (место, правило, термин)',
        fields: [
            { k: 'text', l: 'Описание', p: 'Description', t: 'area' },
        ],
    },
};
const ORDER = ['characters', 'state', 'relationships', 'knowledge', 'storylines', 'scenes', 'world'];
const PRIVATE_FIELD = { k: 'priv', l: 'Личная заметка (в промпт не уходит)', t: 'area' };

/* ---------- helpers ---------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const tokenCounter = async (t) => {
    try { const f = getContext().getTokenCountAsync; if (f) return await f(t); } catch { /* fall back */ }
    return Math.ceil(t.length / 3.2);
};

function S() {
    const store = getContext().extensionSettings;
    if (!store[MOD]) store[MOD] = {};
    const s = store[MOD];
    s.projects ??= {};
    s.enabled ??= true;
    s.depth ??= 2;
    s.scan ??= 4;
    s.activeId ??= null;
    s.fab ??= { x: null, y: null };
    return s;
}

function newProject(name) {
    const p = { id: uid(), name: name || 'Новая история', synopsis: '', now: '', rules: '', quotes: [], period: '', lastScene: '', openQ: '', rStyle: '', rPov: '', rBans: '', rWishes: '', color: Math.floor(Math.random() * 6), updated: 0 };
    ORDER.forEach((k) => { p[k] = []; });
    return p;
}

function proj() {
    const s = S();
    return s.projects[s.activeId] || null;
}

function newEntry() {
    return { id: uid(), title: '', on: true, auto: false, keys: '' };
}

function findEntry(sec, id) {
    return proj()?.[sec]?.find((e) => e.id === id);
}

/* ---------- prompt assembly ---------- */
function entryKeys(sec, e) {
    const raw = [e.keys || ''];
    if (sec === 'characters') raw.push(e.title || '', e.aliases || '');
    return raw.join(',').split(',').map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2);
}

function isActive(sec, e, text) {
    if (e.on) return true;
    if (!e.auto || !text) return false;
    return entryKeys(sec, e).some((k) => text.includes(k));
}

function recentText() {
    try {
        const chat = getContext().chat || [];
        return chat.slice(-S().scan).map((m) => m.mes || '').join('\n').toLowerCase();
    } catch { return ''; }
}

function fmtEntry(sec, e) {
    const def = SECTIONS[sec];
    const lines = [`### ${(e.title || '').trim() || '(untitled)'}`];
    def.fields.forEach((f) => {
        const v = (e[f.k] || '').trim();
        if (v) lines.push(`${f.p}: ${v}`);
    });
    return lines.join('\n');
}

function nowText(p) {
    const L = [];
    if ((p.period || '').trim()) L.push(`Period: ${p.period.trim()}`);
    if ((p.lastScene || '').trim()) L.push(`Last chapter/scene: ${p.lastScene.trim()}`);
    if ((p.openQ || '').trim()) L.push(`Open questions: ${p.openQ.trim()}`);
    if ((p.now || '').trim()) L.push(p.now.trim());
    return L.join('\n');
}
function rulesText(p) {
    const L = [];
    [['rStyle', 'Style'], ['rPov', 'POV'], ['rBans', 'Never'], ['rWishes', 'Wishes']].forEach(([k, l]) => {
        if ((p[k] || '').trim()) L.push(`${l}: ${p[k].trim()}`);
    });
    if ((p.rules || '').trim()) L.push(p.rules.trim());
    return L.join('\n');
}

function buildPrompt(text) {
    const p = proj();
    if (!p) return { text: '', count: 0 };
    const parts = [];
    let count = 0;
    if ((p.synopsis || '').trim()) parts.push(`## OVERALL PLOT\n${p.synopsis.trim()}`);
    if (nowText(p)) parts.push(`## WHERE THE STORY IS NOW\n${nowText(p)}`);
    ORDER.forEach((sec) => {
        const act = (p[sec] || []).filter((e) => isActive(sec, e, text));
        if (!act.length) return;
        count += act.length;
        parts.push(`## ${SECTIONS[sec].head}\n` + act.map((e) => fmtEntry(sec, e)).join('\n\n'));
    });
    if (rulesText(p)) parts.push(`## RULES FOR THIS STORY\n${rulesText(p)}`);
    if (!parts.length) return { text: '', count };
    const body = parts.join('\n\n');
    return {
        text: `[STORY REFERENCE: ${p.name}]\nEstablished facts of this story. Treat them as true. Use them as background; do not quote them and do not mention this reference.\n\n${body}`,
        count,
    };
}

function updatePrompt() {
    const s = S();
    const val = s.enabled ? buildPrompt(recentText()).text : '';
    try {
        getContext().setExtensionPrompt(PROMPT_KEY, val, IN_CHAT, s.depth, false, ROLE_SYSTEM);
    } catch (err) { console.warn('[Story Bible] setExtensionPrompt failed', err); }
}

/* ---------- chat binding ---------- */
function bindChat() {
    try {
        const c = getContext();
        if (c.chatMetadata) { c.chatMetadata[MOD] = S().activeId; c.saveMetadata?.(); }
    } catch { /* no chat open */ }
}
function loadChat() {
    try {
        const id = getContext().chatMetadata?.[MOD];
        if (id && S().projects[id]) S().activeId = id;
    } catch { /* ignore */ }
    updatePrompt();
    if (root?.classList.contains('open')) render();
}

/* ---------- UI ---------- */
let root = null;
let fab = null;
const ui = { rule: null, mode: 'stories', page: 0, open: null, busy: false, menu: null, pages: [], noClick: false };
const PALETTE = ['#e8a28a', '#d98ca3', '#c9a77c', '#9fbf9a', '#9aa6d6', '#b99ad6'];
const colorOf = (p) => PALETTE[(Number.isInteger(p.color) ? p.color : 0) % PALETTE.length];

/* ----- cover: only the title ----- */
function coverHTML() {
    return `<div class="sb-cover" data-act="next">
        <i class="sb-ribbon"></i><i class="sb-band"></i>
        <div class="sb-cv-rule"></div>
        <div class="sb-cv-title">Stories</div>
        <div class="sb-cv-rule"></div>
    </div>`;
}

/* ----- one story per sheet: its name and a square to tick ----- */
function storyPage(p, inBook) {
    const on = inBook; // while choosing, every square is empty until she ticks one
    const menu = ui.menu === p.id;
    return `<div class="sb-story" style="--c:${colorOf(p)}">
        <i class="sb-flag"></i>
        <button class="sb-sr-more" data-act="storymenu" data-id="${p.id}" aria-label="Ещё"><i class="fa-solid fa-ellipsis"></i></button>
        ${menu ? `<div class="sb-sr-tools">
            <button data-act="renproj" data-id="${p.id}" title="Переименовать"><i class="fa-solid fa-pen"></i></button>
            <button data-act="recolor" data-id="${p.id}" title="Сменить цвет метки"><i class="fa-solid fa-palette"></i></button>
            <button data-act="export" data-id="${p.id}" title="Экспорт в файл"><i class="fa-solid fa-download"></i></button>
            <button data-act="delproj" data-id="${p.id}" class="sb-danger" title="Удалить"><i class="fa-solid fa-trash"></i></button>
        </div>` : ''}
        <div class="sb-st-name">${esc(p.name)}</div>
        <button class="sb-open" data-act="${inBook ? 'close-story' : 'open-story'}" data-id="${p.id}" aria-label="${inBook ? 'Снять выбор' : 'Выбрать эту историю'}"><span class="sb-box ${on ? 'is-on' : ''}"></span></button>
    </div>`;
}
function newStoryPage() {
    const menu = ui.menu === 'new';
    return `<div class="sb-story">
        <button class="sb-sr-more" data-act="storymenu" data-id="new" aria-label="Ещё"><i class="fa-solid fa-ellipsis"></i></button>
        ${menu ? `<div class="sb-sr-tools"><button class="sb-btn" data-act="import"><i class="fa-solid fa-upload"></i> Импорт из файла</button></div>` : ''}
        <button class="sb-open" data-act="newproj" aria-label="Добавить историю"><span class="sb-box sb-box-plus"></span></button>
    </div>`;
}

/* ----- book mode pages ----- */
function head(title, sec) {
    const add = sec ? `<button class="sb-add" data-act="add" data-sec="${sec}" aria-label="Добавить"><i class="fa-solid fa-plus"></i></button>` : '';
    return `<header class="sb-ph"><h2>${esc(title)}</h2>${add}</header>`;
}
function sectionPage(sec) {
    const list = proj()[sec];
    const body = list.length
        ? list.map((e, i) => cardHTML(sec, e, i, list.length)).join('')
        : '<div class="sb-empty">Пока пусто. Нажми «+», чтобы добавить первую запись.</div>';
    return `<div class="sb-paper">${head(SECTIONS[sec].label, sec)}<div class="sb-list">${body}</div></div>`;
}
const SPARK = (cls = '') => `<svg class="sb-spark ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C12.6 7.4 16.6 11.4 24 12C16.6 12.6 12.6 16.6 12 24C11.4 16.6 7.4 12.6 0 12C7.4 11.4 11.4 7.4 12 0Z"/></svg>`;
const BOW = (cls = '') => `<svg class="sb-bow ${cls}" viewBox="0 0 120 84" aria-hidden="true"><path d="M58 40C44 14 14 8 8 28C3 46 34 54 58 40Z"/><path d="M62 40C76 14 106 8 112 28C117 46 86 54 62 40Z"/><path class="sb-bow-fold" d="M56 40C42 31 27 29 16 31M64 40C78 31 93 29 104 31"/><path d="M55 46C50 62 42 72 30 80C34 70 34 60 40 50Z"/><path d="M65 46C70 62 78 72 90 80C86 70 86 60 80 50Z"/><rect x="53" y="32" width="14" height="16" rx="6"/></svg>`;
const RULE_NAMES = { rStyle: 'Стиль', rPov: 'POV', rBans: 'Запреты', rWishes: 'Пожелания' };

function generalPage() {
    const p = proj();
    const ta = (k, rows, ph = '…') => `<textarea rows="${rows}" data-pf="${k}" data-min="${rows * 26}" placeholder="${ph}">${esc(p[k])}</textarea>`;
    const quotes = (p.quotes || []).map((q) => `<div class="sb-q">
        <span class="sb-qm sb-qm-l">“</span><span class="sb-qm sb-qm-r">”</span>
        <button class="sb-qx" data-act="del-quote" data-id="${q.id}" aria-label="Удалить цитату">×</button>
        <textarea rows="2" data-qid="${q.id}" data-qf="text" data-min="48" placeholder="Цитата…">${esc(q.text)}</textarea>
        <input type="text" data-qid="${q.id}" data-qf="src" placeholder="откуда или кто сказал" value="${esc(q.src)}">
    </div>`).join('');
    const short = (v) => {
        const t = String(v || '').trim().replace(/\s+/g, ' ');
        return t ? (t.length > 14 ? t.slice(0, 13) + '…' : t) : '—';
    };
    const chips = Object.keys(RULE_NAMES).map((k) => `<button class="sb-chip ${ui.rule === k ? 'is-on' : ''}" data-act="rule" data-k="${k}">${RULE_NAMES[k]}: <b>${esc(short(p[k]))}</b></button>`).join('<i class="sb-dotsep"></i>');
    const ruleEdit = ui.rule ? `<div class="sb-fbox sb-rbox"><div class="sb-rlabel">${RULE_NAMES[ui.rule]}</div>${ta(ui.rule, 3)}</div>` : '';
    const trio = [
        ['period', 'fa-regular fa-calendar-days', 'Период:'],
        ['lastScene', 'fa-solid fa-book-open', 'Последняя глава/сцена:'],
        ['openQ', 'fa-regular fa-circle-question', 'Незакрытые вопросы:'],
    ].map(([k, ic, l]) => `<label class="sb-tc"><i class="${ic}"></i><span>${l}</span><textarea rows="1" data-pf="${k}" data-min="26" placeholder="—">${esc(p[k])}</textarea></label>`).join('');
    const legacy = ((p.now || '').trim() ? `<div class="sb-sec">${SPARK('sb-bullet')}<span>Прежняя запись: где история сейчас</span></div><div class="sb-fbox">${ta('now', 3)}</div>` : '')
        + ((p.rules || '').trim() ? `<div class="sb-sec">${SPARK('sb-bullet')}<span>Прежняя запись: правила</span></div><div class="sb-fbox">${ta('rules', 3)}</div>` : '');
    const div = `<div class="sb-div"><i></i>${SPARK()}<i></i></div>`;
    return `<div class="sb-paper sb-dpaper">
        <div class="sb-rail"><i class="sb-r1"></i><i class="sb-thread"></i>${BOW('sb-bow-tl')}${SPARK('sb-s1')}${SPARK('sb-s2')}${SPARK('sb-s3')}${SPARK('sb-s4')}</div>
        <div class="sb-dh"><h2>Общее</h2><i class="sb-dline"></i>${SPARK('sb-dh-s1')}${SPARK('sb-dh-s2')}</div>
        <div class="sb-sec">${SPARK('sb-bullet')}<span>Общий сюжет (о чём история в целом)</span></div>
        <div class="sb-fbox">${ta('synopsis', 5)}<i class="fa-solid fa-feather sb-feather"></i></div>
        ${div}
        <div class="sb-sec">${SPARK('sb-bullet')}<span>Любимые цитаты</span><i class="fa-regular fa-heart sb-heart"></i></div>
        <div class="sb-quotes">${quotes}</div>
        <button class="sb-addq" data-act="add-quote">+ добавить цитату</button>
        ${div}
        <div class="sb-sec">${SPARK('sb-bullet')}<span>Текущее положение</span></div>
        <div class="sb-trio">${trio}</div>
        ${div}
        <div class="sb-sec">${SPARK('sb-bullet')}<span>Правила проекта</span></div>
        <div class="sb-rules">${chips}</div>
        ${ruleEdit}
        ${legacy}
        <div class="sb-foot"><i></i>${SPARK()}<i></i>${BOW('sb-bow-ft')}<i></i>${SPARK()}<i></i></div>
    </div>`;
}
function previewPage() {
    return `<div class="sb-paper">${head('Что уходит в промпт')}<div class="sb-list sb-pad">
        <div class="sb-sub" id="sb_sub2"></div>
        <pre class="sb-pre" id="sb_pre"></pre>
        <button class="sb-btn" data-act="refresh"><i class="fa-solid fa-rotate"></i> Обновить</button>
    </div></div>`;
}
function settingsPage() {
    const s = S();
    return `<div class="sb-paper">${head('Настройки')}<div class="sb-list sb-pad">
        <label class="sb-check"><input type="checkbox" data-sf="enabled" ${s.enabled ? 'checked' : ''}><i></i><span>Добавлять Story Bible в промпт</span></label>
        <label class="sb-field"><span>Глубина вставки (сколько сообщений от конца истории)</span><input type="number" min="0" max="50" data-sf="depth" value="${s.depth}"></label>
        <label class="sb-field"><span>Сколько последних сообщений проверять на упоминания</span><input type="number" min="1" max="30" data-sf="scan" value="${s.scan}"></label>
        <button class="sb-btn" data-act="resetfab"><i class="fa-solid fa-location-crosshairs"></i> Вернуть кнопку на место</button>
    </div></div>`;
}

function pageList() {
    const s = S();
    const active = proj();
    const pages = [{ id: 'cover', cls: 'sb-sheet-cover', html: coverHTML() }];
    if (ui.mode === 'book' && active) {
        pages.push({ id: 'story', cls: 'sb-sheet-story', html: storyPage(active, true) });
        pages.push({ id: 'general', cls: 'sb-sheet-deco', html: generalPage() });
        ORDER.forEach((sec) => pages.push({ id: sec, html: sectionPage(sec) }));
        pages.push({ id: 'preview', html: previewPage() });
        pages.push({ id: 'settings', html: settingsPage() });
    } else {
        ui.mode = 'stories';
        Object.values(s.projects).forEach((p) => pages.push({ id: 'story:' + p.id, cls: 'sb-sheet-story', html: storyPage(p, false) }));
        pages.push({ id: 'new', cls: 'sb-sheet-story', html: newStoryPage() });
    }
    return pages;
}

function fieldHTML(sec, e, f) {
    const v = e[f.k] ?? '';
    const attrs = `data-sec="${sec}" data-e="${e.id}" data-f="${f.k}"`;
    let input;
    if (f.t === 'line') input = `<input type="text" ${attrs} value="${esc(v)}">`;
    else if (f.t === 'sel') input = `<select ${attrs}><option value=""></option>${f.o.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
    else input = `<textarea rows="3" ${attrs}>${esc(v)}</textarea>`;
    return `<label class="sb-field"><span>${esc(f.l)}</span>${input}</label>`;
}

function cardHTML(sec, e, idx, total) {
    const def = SECTIONS[sec];
    const open = ui.open === e.id;
    const meta = e.status || e.kind || e.when || '';
    let form = '';
    if (open) {
        const base = `data-sec="${sec}" data-e="${e.id}"`;
        form = `<div class="sb-form">
            <label class="sb-field"><span>${esc(def.titleLabel)}</span><input type="text" ${base} data-f="title" value="${esc(e.title)}"></label>
            ${def.fields.map((f) => fieldHTML(sec, e, f)).join('')}
            <label class="sb-field"><span>Ключевые слова для автоподстановки (через запятую, лучше основы слов)</span><input type="text" ${base} data-f="keys" value="${esc(e.keys)}"></label>
            <label class="sb-check"><input type="checkbox" ${base} data-act="auto" ${e.auto ? 'checked' : ''}><i></i><span>Подтягивать, когда упоминается в последних сообщениях</span></label>
            ${fieldHTML(sec, e, PRIVATE_FIELD)}
            <div class="sb-tools sb-ai">
                <button data-act="draft" data-sec="${sec}" data-e="${e.id}"><i class="fa-solid fa-wand-magic-sparkles"></i> Набросать</button>
                <button data-act="fromchat" data-sec="${sec}" data-e="${e.id}"><i class="fa-solid fa-comments"></i> По чату</button>
            </div>
            <div class="sb-tools">
                <button data-act="up" data-sec="${sec}" data-e="${e.id}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                <button data-act="down" data-sec="${sec}" data-e="${e.id}" ${idx === total - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                <button class="sb-danger" data-act="del" data-sec="${sec}" data-e="${e.id}"><i class="fa-solid fa-trash"></i> Удалить</button>
            </div>
        </div>`;
    }
    return `<div class="sb-card ${open ? 'is-open' : ''} ${e.on ? '' : 'is-off'}">
        <div class="sb-card-head" data-act="edit" data-e="${e.id}">
            <span class="sb-ct">${esc(e.title) || '<em>без названия</em>'}</span>
            ${meta ? `<span class="sb-meta">${esc(meta)}</span>` : ''}
            ${e.auto && !e.on ? '<span class="sb-meta">авто</span>' : ''}
            <label class="sb-sw" title="В промпте"><input type="checkbox" data-act="toggle" data-sec="${sec}" data-e="${e.id}" ${e.on ? 'checked' : ''}><i></i></label>
        </div>${form}
    </div>`;
}




/* ----- page turning: each sheet rotates around the spine (3D only while turning, so text stays sharp) ----- */
const sheetEl = (i) => root?.querySelector(`.sb-sheet[data-i="${i}"]`);
let turnTimer = null;
function markTurning(ms) {
    const book = root?.querySelector('.sb-book');
    if (!book) return;
    book.classList.add('is-turning');
    clearTimeout(turnTimer);
    if (ms) turnTimer = setTimeout(() => book.classList.remove('is-turning'), ms);
}
function pageChanged() {
    if (ui.pages[ui.page]?.id === 'preview') refreshCounts();
}
function autosize(el) {
    el.style.height = 'auto';
    if (el.closest('.sb-dpaper')) {
        el.style.height = Math.max(Number(el.dataset.min) || 26, el.scrollHeight) + 'px';
        return;
    }
    el.style.height = Math.max(64, Math.ceil(el.scrollHeight / 32) * 32) + 'px';
}

function goPage(target) {
    if (!root) return;
    const n = ui.pages.length;
    target = clamp(target, 0, n - 1);
    const from = ui.page;
    if (target === from) return;
    ui.page = target;
    markTurning(1700);
    for (let i = 0; i < n; i++) {
        const el = sheetEl(i);
        if (!el) continue;
        const should = i < target;
        if (el.classList.contains('is-flipped') === should) continue;
        const step = should ? i - from : from - 1 - i;
        el.style.transitionDelay = Math.min(Math.max(step, 0), 6) * 70 + 'ms';
        el.classList.toggle('is-flipped', should);
    }
    setTimeout(() => root?.querySelectorAll('.sb-sheet').forEach((el) => { el.style.transitionDelay = ''; }), 1500);
    pageChanged();
}

function render() {
    if (!root) return;
    const screen = root.querySelector('.sb-screen');
    const keepTop = screen.querySelector(`.sb-sheet[data-i="${ui.page}"] .sb-in`)?.scrollTop || 0;
    const pages = pageList();
    ui.pages = pages;
    ui.page = clamp(ui.page, 0, pages.length - 1);
    const n = pages.length;
    screen.innerHTML = `
        <div class="sb-top"><button class="sb-x" data-act="close" aria-label="Закрыть">×</button></div>
        <div class="sb-book">${pages.map((pg, i) => `<section class="sb-sheet ${pg.cls || ''} ${i < ui.page ? 'is-flipped' : ''}" data-i="${i}" style="z-index:${n - i}"><div class="sb-in">${pg.html}</div></section>`).join('')}</div>`;
    screen.querySelectorAll('textarea').forEach(autosize);
    const cur = screen.querySelector(`.sb-sheet[data-i="${ui.page}"] .sb-in`);
    if (cur) cur.scrollTop = keepTop;
    pageChanged();
    refreshCounts();
}

async function refreshCounts() {
    const { text, count } = buildPrompt(recentText());
    const tokens = text ? await tokenCounter(text) : 0;
    const line = `${count} ${count === 1 ? 'запись' : 'записей'} · ≈${tokens} токенов`;
    const b = root?.querySelector('#sb_sub2');
    if (b) b.textContent = line;
    const pre = root?.querySelector('#sb_pre');
    if (pre) pre.textContent = text || 'Сейчас в промпт ничего не уходит.';
}

let saveTimer = null;
function changed() {
    try { proj().updated = Date.now(); } catch { /* ignore */ }
    saveSettingsDebounced();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { updatePrompt(); refreshCounts(); }, 250);
}

function fitPhone() {
    if (!root) return;
    const vv = window.visualViewport;
    const h = Math.round(vv ? vv.height : window.innerHeight);
    const w = Math.round(vv ? vv.width : window.innerWidth);
    root.style.top = (vv ? Math.round(vv.offsetTop) : 0) + 'px';
    root.style.left = (vv ? Math.round(vv.offsetLeft) : 0) + 'px';
    root.style.width = w + 'px';
    root.style.height = h + 'px';
    const phone = root.querySelector('.sb-phone');
    if (!phone) return;
    if (w <= 500) { phone.style.width = w + 'px'; phone.style.height = h + 'px'; }
    else { phone.style.width = '430px'; phone.style.height = Math.min(820, h) + 'px'; }
}

function openPhone() { root.classList.add('open'); root.style.display = 'flex'; fitPhone(); ui.mode = 'stories'; ui.page = 0; ui.open = null; ui.menu = null; render(); fitPhone(); }
function closePhone() { root.classList.remove('open'); root.style.display = 'none'; updatePrompt(); }

function download(name, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ---------- model helper: draft entries, author edits ---------- */
function chatExcerpt(n = 8) {
    try {
        const chat = getContext().chat || [];
        return chat.slice(-n).filter((m) => !m.is_system)
            .map((m) => `${m.name || '?'}: ${String(m.mes || '').replace(/<[^>]+>/g, '').trim()}`)
            .join('\n\n').slice(-6000);
    } catch { return ''; }
}

function buildAiRequest(sec, e, brief, fromChat) {
    const def = SECTIONS[sec];
    const p = proj();
    const fieldList = def.fields.map((f) => `- "${f.k}": ${f.l}${f.t === 'sel' ? ` (one of: ${f.o.join(' / ')})` : ''}`).join('\n');
    const system = [
        'You help an author maintain a story bible for her Russian-language fanfiction.',
        'Answer with ONE JSON object and nothing else (no markdown, no comments).',
        `Keys: "title" (${def.titleLabel}) and:\n${fieldList}`,
        'Rules: write values in Russian, plain and concrete (1-3 short sentences per field), no flowery or bookish words, no stock archetypes or one-word labels; prefer specific, believable details.',
        'Use only what the author told you or what the chat shows. If something is unknown, return an empty string for that key instead of inventing canon. Never contradict existing facts.',
    ].join('\n');
    const parts = [];
    if ((p.synopsis || '').trim()) parts.push(`OVERALL PLOT:\n${p.synopsis.trim()}`);
    if (nowText(p)) parts.push(`WHERE THE STORY IS NOW:\n${nowText(p)}`);
    if (rulesText(p)) parts.push(`AUTHOR'S RULES:\n${rulesText(p)}`);
    const names = (p.characters || []).map((x) => x.title).filter(Boolean);
    if (names.length) parts.push(`CHARACTERS IN THE STORY: ${names.join(', ')}`);
    const existing = [`Title: ${e.title || ''}`].concat(def.fields.map((f) => (e[f.k] ? `${f.l}: ${e[f.k]}` : '')).filter(Boolean)).join('\n');
    parts.push(`SECTION: ${def.label}\nEXISTING ENTRY:\n${existing}`);
    if (brief) parts.push(`AUTHOR'S NOTE ABOUT THIS ENTRY:\n${brief}`);
    const chat = (fromChat || !brief) ? chatExcerpt() : '';
    if (chat) parts.push(`RECENT CHAT:\n${chat}`);
    parts.push(fromChat
        ? 'Task: update this entry according to the recent chat. Return all keys: keep existing info that is still true and change what has changed.'
        : 'Task: draft this entry. Return all keys.');
    return { system, prompt: parts.join('\n\n') };
}

function parseJson(t) {
    const s = String(t || '').replace(/```json|```/gi, '');
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('модель вернула не JSON');
    return JSON.parse(s.slice(a, b + 1));
}

let undoState = null;
function sbToast(msg, undo) {
    const phone = root?.querySelector('.sb-phone');
    if (!phone) return;
    phone.querySelector('.sb-toast')?.remove();
    const d = document.createElement('div');
    d.className = 'sb-toast';
    d.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">Вернуть как было</button>' : ''}`;
    phone.appendChild(d);
    setTimeout(() => d.remove(), undo ? 15000 : 5000);
}

async function aiRun(sec, id, fromChat) {
    const e = findEntry(sec, id);
    if (!e || ui.busy) return;
    const brief = prompt(fromChat
        ? 'Подсказка для модели (можно оставить пустым, тогда она посмотрит последние сообщения чата):'
        : 'Что это за запись? Коротко своими словами. Если оставить пустым, модель возьмёт информацию из последних сообщений чата:', '');
    if (brief === null) return;
    ui.busy = true;
    sbToast('Модель пишет…');
    try {
        const ctx = getContext();
        if (!ctx.generateRaw) throw new Error('в этой версии ST нет generateRaw');
        const { system, prompt: userPrompt } = buildAiRequest(sec, e, brief.trim(), fromChat);
        const raw = await ctx.generateRaw({ prompt: userPrompt, systemPrompt: system, responseLength: 1200 });
        const data = parseJson(raw);
        const def = SECTIONS[sec];
        const snap = {};
        const touched = [];
        const set = (k, label, v) => {
            snap[k] = e[k];
            e[k] = v;
            touched.push(label);
        };
        const title = String(data.title ?? '').trim();
        if (title && (fromChat ? title !== e.title : !(e.title || '').trim())) set('title', def.titleLabel, title);
        def.fields.forEach((f) => {
            const v = String(data[f.k] ?? '').trim();
            if (!v) return;
            if (f.t === 'sel' && !f.o.includes(v)) return;
            if (!fromChat && (e[f.k] || '').trim()) return; // draft mode never overwrites
            if ((e[f.k] || '') === v) return;
            set(f.k, f.l, v);
        });
        undoState = { sec, id, snap };
        changed();
        render();
        sbToast(touched.length ? `Заполнено полей: ${touched.length}. Проверь и поправь.` : 'Модель ничего нового не добавила.', touched.length > 0);
    } catch (err) {
        console.warn('[Story Bible] AI draft failed', err);
        sbToast('Не получилось: ' + (err && err.message ? err.message : err));
    } finally {
        ui.busy = false;
    }
}

function undoAi() {
    if (!undoState) return;
    const e = findEntry(undoState.sec, undoState.id);
    if (e) Object.entries(undoState.snap).forEach(([k, v]) => { e[k] = v; });
    undoState = null;
    changed();
    render();
    sbToast('Вернула как было.');
}

function onClick(ev) {
    const t = ev.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'toggle' || act === 'auto' || act === 'switch') return; // handled on change
    if (ev.target.closest('.sb-sw')) return;
    const s = S();
    const p = proj();
    const sec = t.dataset.sec;
    switch (act) {
        case 'close': closePhone(); break;
        case 'goto': goPage(Number(t.dataset.i)); break;
        case 'next': goPage(ui.page + 1); break;
        case 'add-quote': {
            if (!p) break;
            (p.quotes = p.quotes || []).push({ id: uid(), text: '', src: '' });
            changed(); render();
            break;
        }
        case 'del-quote': {
            if (!p) break;
            p.quotes = (p.quotes || []).filter((q) => q.id !== t.dataset.id);
            changed(); render();
            break;
        }
        case 'rule': ui.rule = ui.rule === t.dataset.k ? null : t.dataset.k; render(); break;
        case 'storymenu': ui.menu = ui.menu === t.dataset.id ? null : t.dataset.id; render(); break;
        case 'open-story': {
            if (!s.projects[t.dataset.id]) break;
            s.activeId = t.dataset.id; ui.menu = null; ui.open = null;
            t.querySelector('.sb-box')?.classList.add('is-on');
            bindChat(); changed();
            setTimeout(() => { ui.mode = 'book'; ui.page = 1; render(); setTimeout(() => goPage(2), 250); }, 380);
            break;
        }
        case 'close-story': {
            ui.mode = 'stories'; ui.menu = null; ui.open = null;
            ui.page = 1 + Math.max(0, Object.keys(s.projects).indexOf(s.activeId));
            render();
            break;
        }
        case 'recolor': {
            const tp = s.projects[t.dataset.id];
            if (!tp) break;
            tp.color = ((Number.isInteger(tp.color) ? tp.color : 0) + 1) % PALETTE.length;
            changed(); render();
            break;
        }
        case 'add': {
            const e = newEntry();
            p[sec].push(e);
            ui.open = e.id;
            changed(); render();
            break;
        }
        case 'edit': ui.open = ui.open === t.dataset.e ? null : t.dataset.e; render(); break;
        case 'del': {
            if (!confirm('Удалить эту запись?')) break;
            p[sec] = p[sec].filter((e) => e.id !== t.dataset.e);
            ui.open = null; changed(); render();
            break;
        }
        case 'up':
        case 'down': {
            const list = p[sec];
            const i = list.findIndex((e) => e.id === t.dataset.e);
            const j = act === 'up' ? i - 1 : i + 1;
            if (i < 0 || j < 0 || j >= list.length) break;
            [list[i], list[j]] = [list[j], list[i]];
            changed(); render();
            break;
        }
        case 'newproj': {
            const name = prompt('Название новой истории:', 'Новая история');
            if (!name) break;
            const np = newProject(name.trim());
            s.projects[np.id] = np;
            ui.mode = 'stories'; ui.menu = null; ui.page = Object.keys(s.projects).length;
            changed(); render();
            break;
        }
        case 'renproj': {
            const tp = s.projects[t.dataset.id] || p;
            const name = prompt('Новое название:', tp.name);
            if (!name) break;
            tp.name = name.trim(); changed(); render();
            break;
        }
        case 'delproj': {
            const tp = s.projects[t.dataset.id] || p;
            if (!confirm(`Удалить историю «${tp.name}» со всем содержимым? Это нельзя отменить.`)) break;
            delete s.projects[tp.id];
            if (s.activeId === tp.id) s.activeId = null;
            ui.mode = 'stories'; ui.menu = null; ui.page = Math.min(ui.page, Object.keys(s.projects).length + 1);
            bindChat(); changed(); render();
            break;
        }
        case 'export': {
            const tp = s.projects[t.dataset.id] || p;
            download(`story-bible_${tp.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.json`, tp);
            break;
        }
        case 'import': {
            const inp = document.createElement('input');
            inp.type = 'file'; inp.accept = 'application/json,.json';
            inp.onchange = async () => {
                try {
                    const data = JSON.parse(await inp.files[0].text());
                    if (!data || typeof data !== 'object') throw new Error('bad file');
                    const np = Object.assign(newProject(data.name || 'Импорт'), data, { id: uid() });
                    ORDER.forEach((k) => { if (!Array.isArray(np[k])) np[k] = []; });
                    if (!Array.isArray(np.quotes)) np.quotes = [];
                    s.projects[np.id] = np;
                    ui.mode = 'stories'; ui.menu = null; ui.page = Object.keys(s.projects).length;
                    changed(); render();
                } catch { alert('Не удалось прочитать файл. Нужен JSON, который был экспортирован из Story Bible.'); }
            };
            inp.click();
            break;
        }
        case 'draft': aiRun(sec, t.dataset.e, false); break;
        case 'fromchat': aiRun(sec, t.dataset.e, true); break;
        case 'undo': undoAi(); break;
        case 'refresh': refreshCounts(); break;
        case 'resetfab': s.fab = { x: null, y: null }; placeFab(); saveSettingsDebounced(); break;
        default: break;
    }
}

function onChange(ev) {
    const t = ev.target;
    const s = S();
    if (t.dataset.act === 'switch') {
        s.activeId = t.value; ui.open = null; bindChat(); changed(); render();
    } else if (t.dataset.act === 'toggle' || t.dataset.act === 'auto') {
        const e = findEntry(t.dataset.sec, t.dataset.e);
        if (!e) return;
        if (t.dataset.act === 'toggle') e.on = t.checked; else e.auto = t.checked;
        changed();
        t.closest('.sb-card')?.classList.toggle('is-off', !e.on);
        refreshCounts();
    } else if (t.dataset.sf === 'enabled') {
        s.enabled = t.checked; changed();
    }
}

function onInput(ev) {
    const t = ev.target;
    if (t.dataset.f) {
        const e = findEntry(t.dataset.sec, t.dataset.e);
        if (!e) return;
        e[t.dataset.f] = t.value;
        if (t.tagName === 'TEXTAREA') autosize(t);
        if (t.dataset.f === 'title') { const ct = t.closest('.sb-card')?.querySelector('.sb-ct'); if (ct) ct.textContent = t.value || 'без названия'; }
        changed();
    } else if (t.dataset.pf) {
        const pr = proj();
        if (pr) pr[t.dataset.pf] = t.value;
        if (t.tagName === 'TEXTAREA') autosize(t);
        const chipVal = root.querySelector(`.sb-chip[data-k="${t.dataset.pf}"] b`);
        if (chipVal) {
            const v = t.value.trim().replace(/\s+/g, ' ');
            chipVal.textContent = v ? (v.length > 14 ? v.slice(0, 13) + '…' : v) : '—';
        }
        changed();
    } else if (t.dataset.qid) {
        const q = proj()?.quotes?.find((x) => x.id === t.dataset.qid);
        if (q) {
            q[t.dataset.qf] = t.value;
            if (t.tagName === 'TEXTAREA') autosize(t);
            changed();
        }
    } else if (t.dataset.sf && t.dataset.sf !== 'enabled') {
        S()[t.dataset.sf] = clamp(Number(t.value) || 0, 0, 50); changed();
    }
}

/* ---------- floating button (draggable) ---------- */
function placeFab() {
    const f = S().fab;
    if (f?.x == null) {
        fab.style.left = ''; fab.style.top = '';
        fab.style.right = '12px'; fab.style.bottom = '130px';
        return;
    }
    fab.style.right = 'auto'; fab.style.bottom = 'auto';
    fab.style.left = clamp(f.x * innerWidth, 0, innerWidth - 44) + 'px';
    fab.style.top = clamp(f.y * innerHeight, 0, innerHeight - 44) + 'px';
}

function initFab() {
    fab = document.createElement('div');
    fab.id = 'sb_fab';
    fab.title = 'Story Bible';
    fab.style.cssText = 'position:fixed;right:12px;bottom:130px;width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#3b1727;color:#f1b4a6;border:1px solid #7a3a4c;z-index:4000;cursor:pointer;touch-action:none;font-size:17px;';
    fab.innerHTML = '<i class="fa-solid fa-book-open"></i>';
    document.documentElement.appendChild(fab);
    placeFab();
    let drag = null;
    fab.addEventListener('pointerdown', (e) => {
        drag = { sx: e.clientX, sy: e.clientY, ox: fab.offsetLeft, oy: fab.offsetTop, moved: false };
        fab.setPointerCapture(e.pointerId);
    });
    fab.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.sx;
        const dy = e.clientY - drag.sy;
        if (Math.abs(dx) + Math.abs(dy) > 8) drag.moved = true;
        if (!drag.moved) return;
        fab.style.right = 'auto'; fab.style.bottom = 'auto';
        fab.style.left = clamp(drag.ox + dx, 0, innerWidth - fab.offsetWidth) + 'px';
        fab.style.top = clamp(drag.oy + dy, 0, innerHeight - fab.offsetHeight) + 'px';
    });
    fab.addEventListener('pointerup', () => {
        if (!drag) return;
        if (drag.moved) {
            S().fab = { x: fab.offsetLeft / innerWidth, y: fab.offsetTop / innerHeight };
            saveSettingsDebounced();
        } else openPhone();
        drag = null;
    });
    window.addEventListener('resize', placeFab);
}

function initRoot() {
    root = document.createElement('div');
    root.id = 'sb_root';
    root.style.cssText = 'position:fixed;inset:0;z-index:30000;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);';
    root.innerHTML = '<div class="sb-phone"><div class="sb-screen"></div></div>';
    document.documentElement.appendChild(root);
    root.addEventListener('click', (ev) => { if (ui.noClick) return; if (ev.target === root) closePhone(); else onClick(ev); });
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    // swipe to turn pages: the sheet follows the finger and flips over the spine
    let drag = null;
    const bookEl = () => root.querySelector('.sb-book');
    root.addEventListener('pointerdown', (e) => {
        if (e.button > 0 || !e.target.closest('.sb-book')) return;
        if (e.target.closest('input, textarea, select')) return;
        drag = { x: e.clientX, y: e.clientY, id: e.pointerId, active: false, dir: 0, w: bookEl().clientWidth || 1, t: Date.now(), sheet: null, p: 0 };
    });
    root.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.active) {
            if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
            drag.dir = dx < 0 ? 1 : -1;
            if ((drag.dir === 1 && ui.page >= ui.pages.length - 1) || (drag.dir === -1 && ui.page <= 0)) { drag = null; return; }
            drag.sheet = sheetEl(drag.dir === 1 ? ui.page : ui.page - 1);
            if (!drag.sheet) { drag = null; return; }
            drag.active = true;
            bookEl().classList.add('sb-dragging');
            markTurning(0);
            window.getSelection?.()?.removeAllRanges();
            drag.sheet.style.transition = 'none';
            drag.sheet.style.transitionDelay = '0ms';
            try { bookEl().setPointerCapture(e.pointerId); } catch { /* ignore */ }
        }
        drag.p = clamp((drag.dir === 1 ? -dx : dx) / drag.w, 0, 1);
        drag.sheet.style.transform = `rotateY(${drag.dir === 1 ? -180 * drag.p : -180 * (1 - drag.p)}deg)`;
    });
    const endDrag = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        if (!d.active) return;
        bookEl()?.classList.remove('sb-dragging');
        markTurning(1100);
        ui.noClick = true;
        setTimeout(() => { ui.noClick = false; }, 80);
        const commit = d.p > 0.33 || (d.p > 0.12 && Date.now() - d.t < 280);
        d.sheet.style.transition = '';
        d.sheet.style.transform = '';
        if (commit) {
            if (d.dir === 1) { ui.page += 1; d.sheet.classList.add('is-flipped'); }
            else { ui.page -= 1; d.sheet.classList.remove('is-flipped'); }
        }
        pageChanged();
    };
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', fitPhone);
    window.visualViewport?.addEventListener('resize', fitPhone);
    window.visualViewport?.addEventListener('scroll', fitPhone);
    document.addEventListener('keydown', (ev) => {
        if (!root.classList.contains('open')) return;
        if (ev.key === 'Escape') closePhone();
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target?.tagName || '');
        if (!typing && ev.key === 'ArrowRight') goPage(Math.min(ui.pages.length - 1, ui.page + 1));
        if (!typing && ev.key === 'ArrowLeft') goPage(Math.max(0, ui.page - 1));
    });
}

/* ---------- extra entry points ---------- */
function addEntryPoints() {
    const menu = document.getElementById('extensionsMenu');
    if (menu && !document.getElementById('sb_menu')) {
        const it = document.createElement('div');
        it.id = 'sb_menu';
        it.className = 'list-group-item flex-container flexGap5';
        it.innerHTML = '<div class="fa-solid fa-book-open extensionsMenuExtensionButton"></div>Story Bible';
        it.addEventListener('click', openPhone);
        menu.appendChild(it);
    }
    const panel = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (panel && !document.getElementById('sb_open_btn')) {
        const d = document.createElement('div');
        d.innerHTML = '<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>Story Bible</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content"><div class="menu_button" id="sb_open_btn">Открыть Story Bible</div></div></div>';
        panel.appendChild(d);
        document.getElementById('sb_open_btn').addEventListener('click', openPhone);
    }
}

/* ---------- init ---------- */
function boot() {
    try { S(); } catch (e) { showErr(e, 'настройки'); return; }
    try { initRoot(); initFab(); } catch (e) { showErr(e, 'интерфейс'); return; }
    try { addEntryPoints(); } catch (e) { showErr(e, 'меню'); }
    try {
        const ctx = getContext();
        ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED, loadChat);
        ctx.eventSource.on(ctx.eventTypes.GENERATION_STARTED, updatePrompt);
        loadChat();
    } catch (e) { showErr(e, 'события'); }
    console.log('[Story Bible] loaded');
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
