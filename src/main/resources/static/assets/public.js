import { chip, clockTime, dateText, errorMessage, escape, get, icon, minuteTime, nextDate, pageHeading, setPage, withButton } from './ui.js';
import { drawMap } from './route-map.js';

const homeState = {};
const normalize = text => text.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
const heroArt = `<svg viewBox="0 0 560 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M0 269h116q20 0 36-16l99-99q16-16 36-16h94q16 0 30-14l91-91h58" stroke="#8ab9a4" stroke-width="2"/>
        <path d="M123 330v-54q0-13 12-25l94-94q13-13 30-13h70q22 0 22-22V71q0-20 20-20h189" stroke="#83b5a2" stroke-width="3" opacity=".65"/>
        <path d="M7 232h178q22 0 36-14l93-93q16-16 34-16h63q20 0 32 12l36 36q12 12 29 12h52" stroke="currentColor" stroke-width="5"/>
        <path d="M270 330v-55q0-19 14-33l29-29q13-13 30-13h78q16 0 31 15l33 33q12 12 28 12h47" stroke="#7cc3a2" stroke-width="2" stroke-dasharray="5 8"/>
    </g>
    <g stroke="currentColor" fill="#123c30" stroke-width="4"><circle cx="179" cy="232" r="7"/><circle cx="264" cy="175" r="7"/><circle cx="352" cy="109" r="13"/><circle cx="444" cy="122" r="7"/><circle cx="515" cy="169" r="7"/></g>
    <circle cx="352" cy="109" r="28" stroke="#c9e88e" opacity=".45" stroke-dasharray="4 6" fill="none"/>
</svg>`;

export function showHome(initial) {
    let catalog = initial;
    let activeSearch = 0;
    const today = catalog.date;
    setPage(`
        <section class="hero">
            <div class="hero-art">${heroArt}</div>
            <div class="frame hero-inner">
                <div class="kicker">${icon('map')} Московская область</div>
                <h1>Городские автобусы<br><span>Серпухова</span></h1>
                <p>Найдите прямой рейс и узнайте время отправления.</p>
            </div>
        </section>
        <div class="frame search-shell">
            <form id="journey-form" class="panel search-panel" aria-label="Поиск поездки">
                <div class="search-fields">
                    <label class="field from-field">Откуда<input id="from" list="stop-options" placeholder="Остановка отправления" value="${escape(homeState.from)}" autocomplete="off" required></label>
                    <button class="icon-button" id="swap" type="button" aria-label="Поменять остановки местами">${icon('swap')}</button>
                    <label class="field to-field">Куда<input id="to" list="stop-options" placeholder="Остановка назначения" value="${escape(homeState.to)}" autocomplete="off"></label>
                    <label class="field date-field">Дата<input id="travel-date" type="date" value="${escape(homeState.date || today)}" required></label>
                    <label class="field time-field">Время<input id="travel-time" type="time" value="${escape(homeState.time || catalog.time.slice(0, 5))}" required></label>
                    <button class="button primary search-submit" type="submit">${icon('search')} Найти</button>
                </div>
                <datalist id="stop-options"></datalist>
                <p class="search-note">Оставьте «Куда» пустым, чтобы посмотреть отправления с остановки.</p>
                <p class="error" id="search-error" role="alert"></p>
            </form>
        </div>
        <div class="frame home-grid">
            <section aria-labelledby="results-title">
                <div class="section-head"><div><h2 id="results-title">Ближайшие отправления</h2><p id="results-subtitle"></p></div><span class="count-pill" id="result-count" hidden></span></div>
                <div id="journeys" class="journeys" aria-live="polite"></div>
                <div id="more" class="more-area"></div>
            </section>
            <section id="route-directory" aria-labelledby="directory-title">
                <div class="section-head"><div><h2 id="directory-title">Маршруты</h2><p id="directory-date"></p></div></div>
                <div class="panel route-list" id="route-list"></div>
                <p class="source-note">Учебная выборка городских маршрутов.</p>
            </section>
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
                : '<div class="panel empty"><p>На выбранное время в загруженном расписании рейсов нет. Попробуйте другую дату или время.</p></div>';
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
        results.innerHTML = '<div class="panel empty"><p>Загружаем отправления…</p></div>';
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
    const nextDay = item.alight.slice(0, 10) !== item.board.slice(0, 10) ? '<small>прибытие на следующий день</small>' : '';
    const times = direct ? `${clockTime(item.board)} — ${clockTime(item.alight)}${nextDay}` : clockTime(item.board);
    return `<article class="panel journey">
        ${chip(item.route)}<div><a class="trip-route" href="#route/${escape(item.route)}">${escape(direct ? item.destination : item.headsign)}</a>
        <small>${escape(direct ? item.origin : 'Отправление по расписанию')}</small></div><div class="times">${times}</div>${badge}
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
