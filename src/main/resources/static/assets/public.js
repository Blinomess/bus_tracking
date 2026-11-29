import { chip, clockTime, dateText, errorMessage, escape, get, icon, minuteTime, nextDate, pageHeading, setPage, withButton } from './ui.js';
import { drawMap } from './route-map.js';

const homeState = {};
const normalize = text => text.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
export function showHome(initial) {
    let catalog = initial;
    let activeSearch = 0;
    const today = catalog.date;
    setPage(`
        <div class="frame home-grid">
            <div class="home-main">
                <header class="home-heading">
                    <p class="kicker">${icon('map')} Московская область</p>
                    <h1>Автобусы<br><span>Серпухова</span></h1>
                    <p class="home-lead">Городские маршруты и расписание по остановкам.</p>
                </header>
                <form id="journey-form" class="panel search-panel" aria-labelledby="planner-title">
                    <h2 id="planner-title">Найти поездку</h2>
                    <div class="search-fields">
                        <div class="search-stops">
                            <label class="field stop-input from-field">
                                <span class="input-stop-dot" aria-hidden="true"></span><span>Откуда</span>
                                <input id="from" list="stop-options" placeholder="Найти остановку" value="${escape(homeState.from)}" autocomplete="off" required>
                            </label>
                            <label class="field stop-input to-field">
                                <span class="input-stop-dot" aria-hidden="true"></span><span>Куда</span>
                                <input id="to" list="stop-options" placeholder="Найти остановку" value="${escape(homeState.to)}" autocomplete="off">
                            </label>
                            <button class="icon-button" id="swap" type="button" aria-label="Поменять остановки местами">${icon('swap')}</button>
                        </div>
                        <div class="search-timing">
                            <label class="field">Дата<input id="travel-date" type="date" value="${escape(homeState.date || today)}" required></label>
                            <label class="field">Время<input id="travel-time" type="time" value="${escape(homeState.time || catalog.time.slice(0, 5))}" required></label>
                            <button class="button primary search-submit" type="submit">${icon('search')} Найти</button>
                        </div>
                    </div>
                    <datalist id="stop-options"></datalist>
                    <p class="search-note">Оставьте «Куда» пустым, чтобы посмотреть отправления с остановки.</p>
                    <p class="error" id="search-error" role="alert"></p>
                </form>
                <section class="results-section" aria-labelledby="results-title">
                    <div class="section-head"><div><h2 id="results-title">Ближайшие отправления</h2><p id="results-subtitle"></p></div><span class="count-pill" id="result-count" hidden></span></div>
                    <div id="journeys" class="panel journeys" aria-live="polite"></div>
                    <div id="more" class="more-area"></div>
                </section>
            </div>
            <aside id="route-directory" class="route-board" aria-labelledby="directory-title">
                <div class="board-head">
                    <span class="board-icon">${icon('bus')}</span>
                    <h2 id="directory-title">Маршруты</h2>
                    <p id="directory-date"></p>
                </div>
                <div class="route-list" id="route-list"></div>
                <p class="board-note">Учебная выборка городских маршрутов</p>
            </aside>
        </div>`);

    const form = document.querySelector('#journey-form');
    const from = document.querySelector('#from');
    const to = document.querySelector('#to');
    const date = document.querySelector('#travel-date');
    const time = document.querySelector('#travel-time');
    const error = document.querySelector('#search-error');
    const subtitle = document.querySelector('#results-subtitle');
    const resultCount = document.querySelector('#result-count');
    const results = document.querySelector('#journeys');
    const more = document.querySelector('#more');
    const directory = document.querySelector('#route-list');
    const directoryDate = document.querySelector('#directory-date');
    const stopOptions = document.querySelector('#stop-options');

    function updateDirectory() {
        stopOptions.innerHTML = catalog.stops.map(stop => `<option value="${escape(stop.name)}"></option>`).join('');
        directoryDate.textContent = dateText(catalog.date);
        directory.innerHTML = catalog.routes.length ? catalog.routes.map(route => `
            <a class="route-link" href="#route/${escape(route.code)}">${chip(route.code)}
                <span class="route-title">${escape(route.name)}</span>${icon('map')}
            </a>`).join('') : '<p class="empty">На эту дату расписание не загружено.</p>';
    }

    async function updateCatalog() {
        if (catalog.date !== date.value && date.value) {
            catalog = await get('/api/public/catalog', { date: date.value });
            if (form.isConnected && catalog.date === date.value) updateDirectory();
        }
    }

    function showJourneys(journeys, direct) {
        let limit = 6;
        function display() {
            resultCount.hidden = journeys.length === 0;
            resultCount.textContent = String(journeys.length);
            results.innerHTML = journeys.length ? journeys.slice(0, limit).map(item => journeyCard(item, direct)).join('')
                : '<div class="empty"><p>На выбранное время в загруженном расписании рейсов нет. Попробуйте другую дату или время.</p></div>';
            more.innerHTML = journeys.length > limit ? '<button class="button secondary" type="button">Показать ещё</button>' : '';
            more.querySelector('button')?.addEventListener('click', () => { limit += 12; display(); });
        }
        display();
    }

    const chooseStop = value => catalog.stops.find(stop => normalize(stop.name) === normalize(value));

    async function submit() {
        const id = ++activeSearch;
        errorMessage(error);
        await updateCatalog();
        const fromStop = chooseStop(from.value);
        const toStop = chooseStop(to.value);
        if (!fromStop) throw new Error('Выберите остановку отправления из списка.');
        if (to.value.trim() && !toStop) throw new Error('Выберите остановку назначения из списка.');
        Object.assign(homeState, { from: from.value, to: to.value, date: date.value, time: time.value });
        const query = { date: date.value, time: time.value, from: fromStop.code };
        if (toStop) query.to = toStop.code;
        const journeys = await get('/api/public/search', query);
        if (id !== activeSearch || !form.isConnected) return;
        document.querySelector('#results-title').textContent = toStop ? 'Прямые рейсы' : 'Ближайшие отправления';
        subtitle.textContent = `${fromStop.name}${toStop ? ' — ' + toStop.name : ''} · ${dateText(date.value)}`;
        showJourneys(journeys, Boolean(toStop));
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        withButton(form.querySelector('[type=submit]'), async () => {
            try { await submit(); } catch (failure) { errorMessage(error, failure.message); }
        });
    });
    date.addEventListener('change', () => updateCatalog().catch(failure => errorMessage(error, failure.message)));
    document.querySelector('#swap').addEventListener('click', () => { [from.value, to.value] = [to.value, from.value]; });
    updateDirectory();

    if (homeState.from) {
        submit().catch(failure => errorMessage(error, failure.message));
    } else {
        const station = chooseStop('Станция Серпухов') || catalog.stops[0];
        if (!station) {
            showJourneys([], false);
            return;
        }
        subtitle.textContent = `${station.name} · ${dateText(today)}`;
        results.innerHTML = '<div class="empty"><p>Загружаем отправления…</p></div>';
        const load = async () => {
            let when = today;
            let journeys = await get('/api/public/search', { date: when, time: catalog.time.slice(0, 5), from: station.code });
            if (!journeys.length) {
                when = nextDate(when);
                journeys = await get('/api/public/search', { date: when, time: '00:00', from: station.code });
            }
            if (!form.isConnected || activeSearch > 0) return;
            subtitle.textContent = `${station.name} · ${dateText(when)}`;
            showJourneys(journeys, false);
        };
        load().catch(() => { if (form.isConnected && activeSearch === 0) showJourneys([], false); });
    }
}

function journeyCard(item, direct) {
    let badge = '';
    if (item.outcome === 'CANCELLED') badge = '<span class="badge danger">Рейс отменён</span>';
    else if (item.outcome === 'INTERRUPTED') badge = '<span class="badge danger">Рейс прерван</span>';
    else if (item.departureDelta > 0) badge = `<span class="badge waiting">Отправился с начальной остановки на ${item.departureDelta} мин позже</span>`;
    else if (item.departureDelta < 0) badge = `<span class="badge waiting">Отправился с начальной остановки на ${Math.abs(item.departureDelta)} мин раньше</span>`;
    const overnight = item.alight.slice(0, 10) !== item.board.slice(0, 10);
    const times = `<div class="trip-timing">
        <div class="trip-time"><time datetime="${escape(item.board)}">${clockTime(item.board)}</time>
            <span class="trip-time-label">${direct ? 'Посадка' : 'По расписанию'}</span></div>
        ${direct ? `<span class="time-divider" aria-hidden="true"></span>
            <div class="trip-time"><time datetime="${escape(item.alight)}">${clockTime(item.alight)}</time>
            <span class="trip-time-label">${overnight ? 'На следующий день' : 'Высадка'}</span></div>` : ''}
    </div>`;
    return `<article class="journey">
        ${chip(item.route)}<div><a class="trip-route" href="#route/${escape(item.route)}">${escape(direct ? item.destination : item.headsign)}</a>
        ${direct ? `<small>${escape(item.origin)}</small>` : ''}</div>${times}${badge}
    </article>`;
}

export async function showRoute(catalog, code, isCurrent) {
    const initial = homeState.date || catalog.date;
    let page = await get(`/api/public/routes/${code}`, { date: initial });
    if (!isCurrent()) return;
    setPage(`<div class="frame page-pad">
        <a class="back-link" href="#routes">К списку маршрутов</a>
        <div class="page-head"><div class="route-heading">${chip(code)}<h1>${escape(page.route.name)}</h1></div></div>
        <div class="filters route-tools">
            <label class="field">Дата расписания<input id="route-date" type="date" value="${initial}"></label>
            <div class="field"><label for="route-direction">Вариант маршрута</label><select id="route-direction"></select></div>
        </div>
        <p class="error" id="route-error" role="alert"></p><div id="route-body"></div>
        <p class="source-note" id="route-source"></p>
    </div>`);
    const routeDate = document.querySelector('#route-date');
    const directions = document.querySelector('#route-direction');
    const body = document.querySelector('#route-body');
    const error = document.querySelector('#route-error');
    const source = document.querySelector('#route-source');
    let disposeMap = () => {};

    function populateVariants() {
        directions.innerHTML = page.variants.map((variant, index) =>
            `<option value="${index}">${escape(variant.headsign)}</option>`).join('');
        directions.disabled = page.variants.length < 2;
        source.textContent = '';
        try {
            const url = new URL(page.route.source);
            if (url.protocol === 'http:' || url.protocol === 'https:') {
                const link = document.createElement('a');
                link.href = url.href;
                link.target = '_blank';
                link.rel = 'noopener';
                link.textContent = 'Источник расписания';
                source.append(link);
            }
        } catch {
            source.textContent = page.route.source;
        }
        displayVariant();
    }

    function displayVariant() {
        disposeMap();
        const variant = page.variants[Number(directions.value)];
        if (!variant) {
            body.innerHTML = '<div class="panel empty"><p>На выбранную дату у этого маршрута рейсов нет.</p></div>';
            return;
        }
        body.innerHTML = `<div class="route-grid">
            <section class="panel section-panel"><h2>Остановки</h2><ol class="route-stops">${variant.stops.map((stop, index) =>
                `<li><button type="button" class="stop-button" data-stop="${index}" aria-pressed="false"><span class="stop-dot"></span>${escape(stop.name)}</button></li>`).join('')}</ol></section>
            <section class="panel route-side" aria-label="Карта и расписание остановки">
                <div class="map" aria-label="Карта остановок"><canvas aria-hidden="true"></canvas><div class="map-pins"></div>
                    <span class="map-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span></div>
                <div class="map-times"></div>
            </section></div>`;
        const buttons = [...body.querySelectorAll('[data-stop]')];
        const map = body.querySelector('.map');
        const panel = body.querySelector('.map-times');
        let selectPin = () => {};
        function choose(index) {
            buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
            const label = index === variant.stops.length - 1 ? 'Прибытия по расписанию' : 'Отправления по расписанию';
            panel.innerHTML = `<h3>${escape(variant.stops[index].name)}</h3><span class="subtle">${label}</span>
                <div class="time-list">${variant.times.map(row => row[index]).sort((a, b) => a - b).map(minute =>
                    `<span>${minuteTime(minute)}${minute >= 1440 ? ' +1 день' : ''}</span>`).join('')}</div>`;
            selectPin(index);
        }
        ({ dispose: disposeMap, select: selectPin } = drawMap(map, variant.stops, choose));
        buttons.forEach((button, index) => button.addEventListener('click', () => choose(index)));
        choose(0);
    }

    directions.addEventListener('change', displayVariant);
    routeDate.addEventListener('change', async () => {
        if (!routeDate.value) return;
        const date = routeDate.value;
        errorMessage(error);
        try {
            const next = await get(`/api/public/routes/${code}`, { date });
            if (!isCurrent() || date !== routeDate.value) return;
            page = next;
            populateVariants();
        } catch (failure) {
            if (!isCurrent() || date !== routeDate.value) return;
            disposeMap();
            body.innerHTML = '';
            directions.innerHTML = '';
            directions.disabled = true;
            errorMessage(error, failure.message);
        }
    });
    populateVariants();
}
