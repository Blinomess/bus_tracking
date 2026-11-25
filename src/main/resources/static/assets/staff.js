import {
    api, chip, clockTime, dateText, deltaText, errorMessage, escape, get, icon, loadSession, localDateTime,
    pageHeading, session, setPage, statusBadge, statusLabels, withButton
} from './ui.js';

const roleName = { ADMIN: 'Администратор', DISPATCH: 'Диспетчер' };
const rolePage = { ADMIN: '#admin', DISPATCH: '#dispatch' };
const shiftState = {};
const exitButton = '<button type="button" class="button secondary slim" id="logout">Выйти</button>';

export function showLogin() {
    if (session.role) {
        location.replace(rolePage[session.role]);
        return;
    }
    setPage(`<div class="frame page-pad">
        <div class="panel auth-panel">
            ${pageHeading('Вход для сотрудников')}
            <form class="stack" id="login-form">
                <label class="field">Логин<input name="username" autocomplete="username" required></label>
                <label class="field">Пароль<input name="password" type="password" autocomplete="current-password" required></label>
                <button type="submit" class="button primary">Войти</button>
                <p class="error" role="alert"></p>
            </form>
        </div>
    </div>`);
    const form = document.querySelector('#login-form');
    form.addEventListener('submit', event => {
        event.preventDefault();
        const error = form.querySelector('.error');
        withButton(form.querySelector('button'), async () => {
            errorMessage(error);
            try {
                if (!session.csrf) await loadSession();
                await api('/login', { method: 'POST', body: new URLSearchParams(new FormData(form)) });
                await loadSession();
                location.hash = rolePage[session.role] || '#home';
            } catch (failure) {
                errorMessage(error, failure.message);
            }
        });
    });
}

function guard(role) {
    if (session.role === role) return true;
    if (!session.role) showLogin();
    else setPage(`<div class="frame page-pad">${pageHeading('Доступ ограничен')}
        <a class="button primary" href="${rolePage[session.role]}">Открыть мой кабинет</a></div>`);
    return false;
}

function setupLogout() {
    const button = document.querySelector('#logout');
    button.addEventListener('click', () => withButton(button, async () => {
        const error = document.querySelector('#staff-error');
        try {
            await api('/logout', { method: 'POST' });
            await loadSession();
            location.hash = '#home';
        } catch (failure) {
            errorMessage(error, failure.message);
        }
    }));
}

export async function showDispatch(catalog, current) {
    if (!guard('DISPATCH')) return;
    setPage(`<div class="frame page-pad">
        <div class="section-head">${pageHeading('Журнал рейсов', `Диспетчер · ${session.username}`)}${exitButton}</div>
        <p class="error" role="alert" id="staff-error"></p>
        <div class="filters shift-controls">
            <label class="field">Дата смены<input type="date" id="shift-date" value="${shiftState.date || catalog.date}"></label>
            <div class="field"><label for="shift-route">Маршрут</label><select id="shift-route"><option value="">Все маршруты</option></select></div>
            <div class="field"><label for="shift-status">Состояние</label><select id="shift-status"><option value="">Все состояния</option>${Object.entries(statusLabels).map(([code, label]) =>
                `<option value="${code}" ${code === shiftState.status ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
            <button class="button secondary" type="button" id="refresh-shift">Обновить</button>
        </div>
        <div id="journal-summary"></div>
        <p class="notice" role="status" id="journal-notice"></p>
        <div id="journal-display"></div>
        <dialog id="event-dialog" aria-labelledby="event-title"></dialog>
    </div>`);
    setupLogout();
    const date = document.querySelector('#shift-date');
    const route = document.querySelector('#shift-route');
    const status = document.querySelector('#shift-status');
    const error = document.querySelector('#staff-error');
    const notice = document.querySelector('#journal-notice');
    const summary = document.querySelector('#journal-summary');
    const display = document.querySelector('#journal-display');
    const dialog = document.querySelector('#event-dialog');
    const refresh = document.querySelector('#refresh-shift');
    let rows = [];
    let refreshId = 0;
    let limit = 30;

    function displayJournal() {
        const visible = rows.filter(row => !status.value || row.status === status.value);
        const list = visible.slice(0, limit);
        if (!list.length) {
            display.innerHTML = '<div class="panel empty"><p>Рейсов по выбранным параметрам нет.</p></div>';
            return;
        }
        display.innerHTML = `<div class="panel journal-shell"><table class="journal-table">
            <thead><tr><th>Рейс</th><th>Отправление</th><th>Прибытие</th><th>Состояние</th><th>Действия</th></tr></thead>
            <tbody>${list.map((row, i) => journalTableRow(row, i)).join('')}</tbody></table></div>
            <div class="journal-cards">${list.map((row, i) => journalCard(row, i)).join('')}</div>
            <p class="source-note">Показано ${list.length} из ${visible.length}</p>
            ${limit < visible.length ? '<button class="button secondary more-area" id="journal-more" type="button">Показать ещё</button>' : ''}`;
        display.querySelectorAll('[data-event]').forEach(button => button.addEventListener('click', () =>
            openEvent(dialog, list[Number(button.dataset.event)], date.value, async () => {
                errorMessage(notice, 'Отметка сохранена.');
                await reload(false);
            })));
        display.querySelector('#journal-more')?.addEventListener('click', () => { limit += 30; displayJournal(); });
    }

    async function reload(updateRoutes = true) {
        if (!date.value) return;
        const request = ++refreshId;
        const selected = date.value;
        errorMessage(error);
        try {
            if (updateRoutes) {
                const data = selected === catalog.date ? catalog : await get('/api/public/catalog', { date: selected });
                if (!current() || request !== refreshId) return;
                const wanted = route.value || shiftState.route;
                route.innerHTML = '<option value="">Все маршруты</option>' + data.routes.map(item =>
                    `<option value="${escape(item.code)}">${escape(item.code)} · ${escape(item.name)}</option>`).join('');
                route.value = data.routes.some(item => item.code === wanted) ? wanted : '';
            }
            const params = { date: selected };
            if (route.value) params.route = route.value;
            const journal = await get('/api/dispatch/journal', params);
            if (!current() || request !== refreshId) return;
            Object.assign(shiftState, { date: selected, route: route.value, status: status.value });
            rows = journal.trips;
            summary.innerHTML = summaryCards(journal);
            displayJournal();
        } catch (failure) {
            if (current() && request === refreshId) errorMessage(error, failure.message);
        }
    }

    date.addEventListener('change', () => { limit = 30; errorMessage(notice); reload(); });
    route.addEventListener('change', () => { limit = 30; errorMessage(notice); reload(false); });
    status.addEventListener('change', () => { limit = 30; shiftState.status = status.value; displayJournal(); });
    refresh.addEventListener('click', () => withButton(refresh, () => reload(false)));
    await reload();
}

function summaryCards(journal) {
    if (!journal.version) return '<p class="source-note">Для этой даты расписание отсутствует.</p>';
    const s = journal.summary;
    const cards = [
        [journal.trips.length, 'Рейсов по плану'], [s.completed, 'Завершено'],
        [s.inProgress, 'В пути'], [s.awaiting, 'Ожидают отметки'],
        [s.cancelled, 'Отменено'], [s.interrupted, 'Прервано'],
        [s.departedLate, 'Вышли с опозданием'], [s.arrivedLate, 'Прибыли с опозданием']
    ];
    return `<div class="summary-cards">${cards.map(([count, label]) =>
        `<div class="panel"><strong>${count}</strong><span>${label}</span></div>`).join('')}</div>
        <p class="subtle">Отправления раньше плана — ${s.departedEarly}, вовремя — ${s.departedOnTime}.
        Прибытия раньше плана — ${s.arrivedEarly}, вовремя — ${s.arrivedOnTime}.</p>`;
}

function timing(plan, actual, delta, day) {
    return `<strong>${escape(localDateTime(plan, day + 'T00:00'))}</strong>
        <small>Факт ${escape(localDateTime(actual, day + 'T00:00'))}${delta != null ? ' · ' + deltaText(delta) : ''}</small>`;
}

function journalTableRow(row, index) {
    const day = row.plannedDeparture.slice(0, 10);
    return `<tr><td><div class="route-cell">${chip(row.route)}<div><strong>${escape(row.headsign)}</strong><small>${escape(row.origin)} · ${escape(row.destination)}</small></div></div></td>
        <td>${timing(row.plannedDeparture, row.departure, row.departureDelta, day)}</td>
        <td>${timing(row.plannedArrival, row.arrival, row.arrivalDelta, day)}</td>
        <td>${statusBadge(row.status)}</td>
        <td><button class="button secondary slim" type="button" data-event="${index}">Открыть</button></td></tr>`;
}

function journalCard(row, index) {
    const day = row.plannedDeparture.slice(0, 10);
    return `<article class="panel journal-card"><div class="journal-card-top">${chip(row.route)}<h3>${escape(row.headsign)}</h3></div>
        ${statusBadge(row.status)}
        <div class="card-pair"><div><small>Отправление</small>${timing(row.plannedDeparture, row.departure, row.departureDelta, day)}</div>
        <div><small>Прибытие</small>${timing(row.plannedArrival, row.arrival, row.arrivalDelta, day)}</div></div>
        <button class="button secondary slim" type="button" data-event="${index}">Открыть рейс</button></article>`;
}

function openEvent(dialog, row, date, onSaved) {
    const path = `/api/dispatch/${row.version}/${date}/${encodeURIComponent(row.trip)}`;
    dialog.innerHTML = `<form class="stack">
        <div class="dialog-heading"><div><h2 id="event-title">Рейс № ${escape(row.route)} · ${clockTime(row.plannedDeparture)}</h2>
            <p class="subtle">${escape(row.origin)} — ${escape(row.destination)}</p></div>
            <button type="button" class="icon-button" aria-label="Закрыть">${icon('close')}</button></div>
        <div class="field"><label for="event-outcome">Результат рейса</label><select id="event-outcome" name="outcome">
            <option value="">Обычный рейс</option><option value="CANCELLED">Отменён</option><option value="INTERRUPTED">Прерван</option>
        </select></div>
        <div class="dialog-times">
            <label class="field">Факт отправления<input type="datetime-local" name="departure" value="${escape(row.departure?.slice(0, 16))}"></label>
            <label class="field">Факт прибытия<input type="datetime-local" name="arrival" value="${escape(row.arrival?.slice(0, 16))}"></label>
        </div>
        <label class="field" id="event-reason">Причина<textarea name="reason" maxlength="500">${escape(row.reason)}</textarea></label>
        ${row.revision ? '<label class="field">Комментарий к исправлению<textarea name="comment" maxlength="500" placeholder="Обязателен при изменении внесённой отметки"></textarea></label>' : ''}
        <p class="error" role="alert"></p>
        <button class="button primary" type="submit">Сохранить отметку</button>
        ${row.revision ? '<details><summary>История изменений</summary><ul class="compact-list" id="audit-list"></ul></details>' : ''}
    </form>`;
    const form = dialog.querySelector('form');
    const outcome = form.elements.outcome;
    outcome.value = ['CANCELLED', 'INTERRUPTED'].includes(row.status) ? row.status : '';
    const reason = form.elements.reason;
    const departure = form.elements.departure;
    const arrival = form.elements.arrival;

    function toggleFields() {
        departure.disabled = outcome.value === 'CANCELLED';
        arrival.disabled = Boolean(outcome.value);
        reason.required = Boolean(outcome.value);
        document.querySelector('#event-reason').hidden = !reason.required;
    }

    toggleFields();
    outcome.addEventListener('change', toggleFields);
    dialog.querySelector('[aria-label="Закрыть"]').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', event => {
        event.preventDefault();
        const error = form.querySelector('.error');
        withButton(form.querySelector('[type=submit]'), async () => {
            errorMessage(error);
            try {
                await api(path, { method: 'PUT', body: {
                    revision: row.revision, outcome: outcome.value || null,
                    departure: departure.disabled ? null : departure.value || null,
                    arrival: arrival.disabled ? null : arrival.value || null,
                    reason: outcome.value ? reason.value : null, comment: form.elements.comment?.value || null
                } });
                dialog.close();
                await onSaved();
            } catch (failure) {
                errorMessage(error, failure.message);
            }
        });
    });
    const audit = dialog.querySelector('#audit-list');
    audit?.parentElement.addEventListener('toggle', async () => {
        if (!audit.parentElement.open || audit.childElementCount) return;
        try {
            const entries = await get(path + '/history');
            audit.innerHTML = entries.map(entry => `<li><strong>${escape(entry.actor)}</strong>
                <span class="subtle"> · ${escape(new Date(entry.time).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }))}</span>
                <p>${escape(entry.outcome ? statusLabels[entry.outcome] : `Отправление ${clockTime(entry.departure)}, прибытие ${clockTime(entry.arrival)}`)}</p>
                ${entry.reason ? `<p>Причина: ${escape(entry.reason)}</p>` : ''}${entry.comment ? `<p>${escape(entry.comment)}</p>` : ''}</li>`).join('');
        } catch (failure) {
            audit.innerHTML = `<li>${escape(failure.message)}</li>`;
        }
    });
    dialog.showModal();
}

export async function showAdmin(catalog, current) {
    if (!guard('ADMIN')) return;
    setPage(`<div class="frame page-pad">
        <div class="section-head">${pageHeading('Управление сервисом', `Администратор · ${session.username}`)}${exitButton}</div>
        <p class="error" id="staff-error" role="alert"></p>
        <div class="admin-grid">
            <section class="panel section-panel stack">
                <h2>Расписания</h2>
                <form id="import-form" class="stack">
                    <label class="field">Действует с<input type="date" name="effectiveFrom" value="${catalog.date}" min="${catalog.date}" required></label>
                    <label class="field">Файл расписания<input type="file" name="file" accept=".json,application/json" required></label>
                    <div class="actions"><button type="submit" class="button primary">Загрузить</button>
                    <a class="button secondary" href="/api/admin/template" download>Пример JSON</a></div>
                    <p class="notice" role="status"></p><p class="error" role="alert"></p>
                </form>
                <h3>Загруженные версии</h3><ul class="compact-list" id="versions"></ul>
            </section>
            <section class="panel section-panel stack">
                <h2>Сотрудники</h2>
                <form id="staff-form" class="stack">
                    <label class="field">Новый логин<input name="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9_&#92;-]{3,32}" autocomplete="off"></label>
                    <label class="field">Начальный пароль<input name="password" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label>
                    <div class="field"><label for="staff-role">Роль</label><select id="staff-role" name="role"><option value="DISPATCH">Диспетчер</option><option value="ADMIN">Администратор</option></select></div>
                    <button type="submit" class="button primary">Добавить сотрудника</button>
                    <p class="notice" role="status"></p><p class="error" role="alert"></p>
                </form>
                <ul class="compact-list" id="staff-list"></ul>
            </section>
        </div>
    </div>`);
    setupLogout();
    const versions = document.querySelector('#versions');
    const staff = document.querySelector('#staff-list');
    const importForm = document.querySelector('#import-form');
    const staffForm = document.querySelector('#staff-form');

    async function refreshVersions() {
        const data = await get('/api/admin/versions');
        if (!current()) return;
        versions.innerHTML = data.map(version => `<li><strong>${escape(version.label)}</strong>
            <p>С ${dateText(version.effectiveFrom)} · ${escape(version.importedBy === 'initial-load' ? 'Начальная загрузка' : version.importedBy)}</p>
            <p>${escape(version.source)}</p></li>`).join('');
    }

    async function refreshStaff() {
        const data = await get('/api/admin/staff');
        if (!current()) return;
        staff.innerHTML = data.map((user, index) => `<li class="item-row">
            <div><strong>${escape(user.username)}</strong><p>${roleName[user.role]} · ${user.enabled ? 'Активен' : 'Отключён'}</p></div>
            ${user.username === session.username ? '' : `<button type="button" class="button secondary slim" data-access="${index}">${user.enabled ? 'Отключить' : 'Включить'}</button>`}
        </li>`).join('');
        staff.querySelectorAll('[data-access]').forEach(button => button.addEventListener('click', () =>
            withButton(button, async () => {
                const user = data[Number(button.dataset.access)];
                try {
                    await api('/api/admin/staff/' + encodeURIComponent(user.username), {
                        method: 'PUT', body: { enabled: !user.enabled }
                    });
                    await refreshStaff();
                } catch (failure) {
                    errorMessage(staffForm.querySelector('.error'), failure.message);
                }
            })));
    }

    function onSubmit(form, action) {
        form.addEventListener('submit', event => {
            event.preventDefault();
            const notice = form.querySelector('.notice');
            const error = form.querySelector('.error');
            withButton(form.querySelector('[type=submit]'), async () => {
                errorMessage(notice);
                errorMessage(error);
                try {
                    errorMessage(notice, await action(new FormData(form)));
                } catch (failure) {
                    errorMessage(error, failure.message);
                }
            });
        });
    }

    onSubmit(importForm, async data => {
        await api('/api/admin/versions', { method: 'POST', body: data });
        importForm.elements.file.value = '';
        await refreshVersions();
        return 'Новая версия расписания сохранена.';
    });
    onSubmit(staffForm, async data => {
        await api('/api/admin/staff', { method: 'POST', body: Object.fromEntries(data) });
        staffForm.reset();
        await refreshStaff();
        return 'Учётная запись создана.';
    });
    await Promise.all([refreshVersions(), refreshStaff()]);
}
