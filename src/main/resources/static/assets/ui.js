const icons = {
    bus: '<rect x="4" y="3" width="16" height="16" rx="4"/><path d="M4 11h16M7 19v2m10-2v2M8 15h.01M16 15h.01"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    swap: '<path d="M4 8h15m-3-3 3 3-3 3M20 16H5m3-3-3 3 3 3"/>',
    map: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>'
};

export const root = document.querySelector('#content');
export const session = { username: null, role: null, csrf: null };
export const statusLabels = {
    PLANNED: 'Запланирован',
    AWAITING: 'Ожидает подтверждения',
    IN_PROGRESS: 'В пути',
    COMPLETED: 'Завершён',
    CANCELLED: 'Отменён',
    INTERRUPTED: 'Рейс прерван'
};

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const icon = name => `<span data-icon="${name}" aria-hidden="true">${iconSvg(name)}</span>`;
export const chip = code => `<span class="route-chip" data-route="${escape(code)}">${escape(code)}</span>`;
export const clockTime = value => value ? value.slice(11, 16) : '—';
export const minuteTime = minute => `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export const dateText = value => value ? new Date(value.slice(0, 10) + 'T12:00:00').toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric'
}) : '—';
export const nextDate = value => {
    const date = new Date(value + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
};
export const errorMessage = (node, message = '') => { node.textContent = message; };
export const deltaText = delta => delta == null ? '—' : delta === 0 ? 'Вовремя' : `${delta > 0 ? '+' : '−'}${Math.abs(delta)} мин`;

function iconSvg(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] ?? ''}</svg>`;
}

document.querySelectorAll('header [data-icon]').forEach(node => { node.innerHTML = iconSvg(node.dataset.icon); });

export function statusBadge(status) {
    const color = status === 'AWAITING' ? 'waiting'
        : status === 'CANCELLED' || status === 'INTERRUPTED' ? 'danger' : status === 'PLANNED' ? 'neutral' : '';
    return `<span class="badge ${color}">${escape(statusLabels[status])}</span>`;
}

export function setPage(content) {
    root.innerHTML = content;
    root.removeAttribute('aria-busy');
}

export function pageHeading(title, text = '') {
    return `<div class="page-head"><h1>${escape(title)}</h1>${text ? `<p>${escape(text)}</p>` : ''}</div>`;
}

export async function api(path, options = {}) {
    const method = options.method || 'GET';
    const headers = new Headers(options.headers);
    if (method !== 'GET' && session.csrf) headers.set('X-CSRF-TOKEN', session.csrf);
    let body = options.body;
    if (body && !(body instanceof FormData) && !(body instanceof URLSearchParams)) {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(body);
    }
    const response = await fetch(path, { ...options, headers, body, cache: 'no-store' });
    if (response.ok && response.status === 204) return null;
    const payload = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
        const text = { 401: 'Войдите в систему или проверьте логин и пароль.', 403: 'Доступ ограничен. При необходимости войдите заново.' };
        const error = new Error(payload?.message || text[response.status] || 'Запрос не выполнен. Попробуйте ещё раз.');
        error.status = response.status;
        throw error;
    }
    return payload;
}

export function get(path, params) {
    return api(params ? `${path}?${new URLSearchParams(params)}` : path);
}

export async function loadSession() {
    Object.assign(session, await get('/api/session'));
    const label = session.username ? 'Мой кабинет' : 'Вход для сотрудников';
    document.querySelector('#staff-label').textContent = label;
    document.querySelector('#staff-label-mobile').textContent = session.username ? 'Кабинет' : 'Вход';
    document.querySelector('.staff-link').setAttribute('aria-label', label);
}

export async function withButton(button, action) {
    button.disabled = true;
    try {
        await action();
    } finally {
        button.disabled = false;
    }
}

export function localDateTime(value, plan) {
    if (!value) return '—';
    const text = clockTime(value);
    return value.slice(0, 10) !== plan.slice(0, 10) ? `${text} · ${dateText(value)}` : text;
}
