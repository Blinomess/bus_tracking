let cityPromise;

function cityMap() {
    cityPromise ??= fetch('/assets/serpukhov-map.json').then(response => response.ok ? response.json() : null).catch(() => null);
    return cityPromise;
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
        hint.textContent = `На карте ${located.length} из ${points.length} остановок`;
        container.append(hint);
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
        if (zoom > 1) paint();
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
        ctx.fillStyle = '#edf0e8';
        ctx.fillRect(0, 0, width, height);
        if (data) {
            drawWays(ctx, data.parks, project, { fill: '#dce9d6' });
            drawWays(ctx, data.water, project, { fill: '#badce4' });
            drawWays(ctx, data.streams, project, { stroke: '#b2d7e1', width: 3 });
            drawWays(ctx, data.minor, project, { stroke: '#fffefa', width: 1.25 * zoom });
            drawWays(ctx, data.rail, project, { stroke: '#abb5ae', width: 1.2 });
            drawWays(ctx, data.major, project, { stroke: '#d1d5c9', width: 4.4 * zoom });
            drawWays(ctx, data.major, project, { stroke: '#fffbeb', width: 3.15 * zoom });
        }
        drawWays(ctx, [points], project, { stroke: '#ffffff', width: 5.2 });
        drawWays(ctx, [points], project, { stroke: '#137355', width: 2.8 });
        for (const marker of markers.values()) {
            const [x, y] = project(marker.point);
            marker.button.style.left = x + 'px';
            marker.button.style.top = y + 'px';
            marker.button.hidden = x < 8 || x > width - 8 || y < 8 || y > height - 8;
        }
        zoomIn.disabled = zoom >= 3;
        zoomOut.disabled = zoom <= 1;
    }

    const observer = new ResizeObserver(() => {
        if (container.isConnected) paint();
        else observer.disconnect();
    });
    observer.observe(container);
    cityMap().then(value => { data = value; paint(); });
    paint();
    return {
        dispose() { closed = true; observer.disconnect(); },
        select
    };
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
