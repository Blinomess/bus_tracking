let mapRequest;

function cityMap() {
    mapRequest ??= fetch(new URL('./city-map.json', import.meta.url))
        .then(response => response.ok ? response.json() : null)
        .catch(() => null);
    return mapRequest;
}

function inMapArea([longitude, latitude]) {
    // Bounds of the four map extracts packaged with the app.
    return longitude >= 37.346 && longitude <= 37.488 && latitude >= 54.877 && latitude <= 54.956;
}

export function drawMap(container, stops, choose) {
    const canvas = container.querySelector('canvas');
    const pins = container.querySelector('.map-pins');
    const points = stops.map(stop => stop.latitude == null || stop.longitude == null ? null :
        [stop.longitude, stop.latitude]);
    const located = points.filter(Boolean);
    if (!located.length) {
        container.innerHTML = '<p class="empty">Координаты остановок для этого варианта ещё не загружены.</p>';
        return { dispose() {}, select() {} };
    }
    if (located.length < points.length) {
        const hint = document.createElement('span');
        hint.className = 'map-coverage';
        hint.textContent = `Координаты: ${located.length} из ${points.length}`;
        container.append(hint);
    }
    const gaps = [];
    let lastPoint;
    for (const [index, point] of points.entries()) {
        if (!point) continue;
        if (lastPoint && !points[index - 1]) gaps.push([lastPoint, point]);
        lastPoint = point;
    }

    const controls = document.createElement('div');
    controls.className = 'map-controls';
    controls.innerHTML = '<button type="button" aria-label="Приблизить">+</button><button type="button" aria-label="Отдалить">−</button>';
    container.append(controls);
    const centerX = (Math.min(...located.map(p => p[0])) + Math.max(...located.map(p => p[0]))) / 2;
    const centerY = (Math.min(...located.map(p => p[1])) + Math.max(...located.map(p => p[1]))) / 2;
    const longitudeFactor = Math.cos(centerY * Math.PI / 180);
    const rangeX = Math.max(.003, Math.max(...located.map(p => p[0])) - Math.min(...located.map(p => p[0]))) * longitudeFactor;
    const rangeY = Math.max(.002, Math.max(...located.map(p => p[1])) - Math.min(...located.map(p => p[1])));
    const markers = new Map();
    points.forEach((point, index) => {
        if (!point) return;
        const key = point.map(value => value.toFixed(6)).join(',');
        let marker = markers.get(key);
        if (!marker) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'map-pin';
            button.textContent = index + 1;
            button.setAttribute('aria-label', `Остановка ${index + 1}. ${stops[index].name}`);
            marker = { point, indices: [], button };
            pins.append(button);
            markers.set(key, marker);
            button.addEventListener('click', () => {
                const active = marker.indices.indexOf(selected);
                choose(marker.indices[(active + 1) % marker.indices.length]);
            });
        }
        marker.indices.push(index);
    });

    let selected = 0;
    let zoom = 1;
    let data;
    let closed = false;
    const ctx = canvas.getContext('2d');
    const [zoomIn, zoomOut] = controls.querySelectorAll('button');
    zoomIn.addEventListener('click', () => { zoom = Math.min(3, zoom * 1.4); paint(); });
    zoomOut.addEventListener('click', () => { zoom = Math.max(1, zoom / 1.4); paint(); });

    function select(index) {
        selected = index;
        for (const marker of markers.values()) {
            const active = marker.indices.includes(selected);
            marker.button.setAttribute('aria-pressed', String(active));
            const labelIndex = active ? selected : marker.indices[0];
            marker.button.textContent = labelIndex + 1;
            marker.button.title = stops[labelIndex].name;
        }
        paint();
    }

    function paint() {
        if (closed || !container.isConnected) return;
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (!width || !height || !ctx) return;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        const scale = Math.min((width - 68) / rangeX, (height - 72) / rangeY) * zoom;
        const center = zoom > 1 && points[selected] ? points[selected] : [centerX, centerY];
        const project = ([longitude, latitude]) => [
            width / 2 + (longitude - center[0]) * scale * longitudeFactor,
            height / 2 - (latitude - center[1]) * scale
        ];
        ctx.fillStyle = data ? '#eeede7' : '#edf0f6';
        ctx.fillRect(0, 0, width, height);
        if (data) paintCityMap(ctx, data, project, zoom);
        drawWays(ctx, [points], project, { stroke: '#ffffff', width: 7 });
        drawWays(ctx, [points], project, { stroke: '#354cf5', width: 4.1 });
        ctx.setLineDash([6, 6]);
        drawWays(ctx, gaps, project, { stroke: '#354cf5', width: 2.8 });
        ctx.setLineDash([]);

        const ordered = [...markers.values()];
        const active = ordered.findIndex(marker => marker.indices.includes(selected));
        if (active > 0) ordered.unshift(...ordered.splice(active, 1));
        const visible = [];
        for (const marker of ordered) {
            const [x, y] = project(marker.point);
            marker.button.style.left = x + 'px';
            marker.button.style.top = y + 'px';
            const outside = x < 13 || x > width - 13 || y < 13 || y > height - 13;
            const overlaps = visible.some(([px, py]) => Math.hypot(x - px, y - py) < 29);
            marker.button.hidden = outside || overlaps;
            if (!marker.button.hidden) visible.push([x, y]);
        }
        zoomIn.disabled = zoom >= 3;
        zoomOut.disabled = zoom <= 1;
    }

    const observer = new ResizeObserver(() => {
        if (container.isConnected) paint();
        else observer.disconnect();
    });
    observer.observe(container);
    if (located.every(inMapArea)) {
        cityMap().then(value => {
            if (!value || closed || !container.isConnected) return;
            data = value;
            const attribution = document.createElement('a');
            attribution.href = 'https://www.openstreetmap.org/copyright';
            attribution.target = '_blank';
            attribution.rel = 'noopener';
            attribution.textContent = 'OpenStreetMap';
            container.querySelector('.map-credit').replaceChildren('© ', attribution);
            paint();
        });
    }
    paint();
    return {
        dispose() { closed = true; observer.disconnect(); },
        select
    };
}

function paintCityMap(ctx, data, project, zoom) {
    drawWays(ctx, data.parks, project, { fill: '#d3e2ca' });
    drawWays(ctx, data.water, project, { fill: '#abd2e3' });
    drawWays(ctx, data.streams, project, { stroke: '#abd2e3', width: 2.5 * zoom });
    drawWays(ctx, data.minor, project, { stroke: '#fffefa', width: 1.6 * zoom });
    drawWays(ctx, data.rail, project, { stroke: '#a5adb7', width: 1.2 });
    drawWays(ctx, data.major, project, { stroke: '#d4c9b3', width: 4.2 * zoom });
    drawWays(ctx, data.major, project, { stroke: '#fff8e6', width: 2.7 * zoom });
}

function drawWays(ctx, paths, project, style) {
    if (!paths?.length) return;
    ctx.beginPath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const path of paths) {
        let started = false;
        for (const point of path) {
            if (!point) {
                started = false;
                continue;
            }
            const [x, y] = project(point);
            if (started) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
            started = true;
        }
        if (style.fill && started) ctx.closePath();
    }
    if (style.fill) {
        ctx.fillStyle = style.fill;
        ctx.fill();
    }
    if (style.stroke) {
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = style.width;
        ctx.stroke();
    }
}
