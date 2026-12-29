import './unlisted-nav.js';
const initializedPalettes = new WeakMap();
const paletteViews = new Set();
const storageKey = 'kvn-color-composition';
const allowedColors = new Set(['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#00ffff', '#ff00ff', '#ffff00']);
const chromaticColors = [...allowedColors].filter(color => color !== '#000000' && color !== '#ffffff');

function parseColorState(value) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 8) return null;
    const restored = new Map();
    for (const rectangle of value) {
        if (!Array.isArray(rectangle) || rectangle.length !== 5) return null;
        const [color, x, y, width, height] = rectangle;
        if (!allowedColors.has(color) || restored.has(color) || ![x, y, width, height].every(Number.isFinite)
            || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 100.001 || y + height > 100.001) return null;
        restored.set(color, [x, y, width, height]);
    }
    return restored;
}
function readColorState() {
    try {
        const url = new URL(location.href);
        if (url.hash.startsWith('#colors=')) {
            const payload = url.hash.slice(8);
            url.hash = '';
            history.replaceState(history.state, '', url);
            if (payload.length <= 4096) {
                const incoming = parseColorState(JSON.parse(decodeURIComponent(payload)));
                if (incoming) return incoming;
            }
        }
    } catch { /* Ignore malformed transfers; fall back to this tab's state. */ }
    try { return parseColorState(JSON.parse(sessionStorage.getItem(storageKey))); }
    catch { return null; }
}
let colorState = readColorState() || new Map([['#0000ff', randomGeometry()]]);
const serializedState = () => JSON.stringify([...colorState].map(([color, geometry]) => [color, ...geometry]));
function updateNavigationLinks() {
    if (!colorState.size) return;
    // Only links back to the portfolio can restore the composition.
    for (const link of document.querySelectorAll('.site-nav a, .site-identity a')) {
        try {
            const url = new URL(link.href, location.href);
            if (url.origin !== 'https://kvnchpl.com' || url.origin === location.origin) continue;
            url.hash = 'colors=' + encodeURIComponent(serializedState());
            link.href = url.href;
        } catch { /* An incomplete theme link should not affect the artwork. */ }
    }
}
function publishColorState() {
    for (const refresh of paletteViews) refresh();
    try { sessionStorage.setItem(storageKey, serializedState()); } catch { /* Optional per-tab persistence. */ }
    updateNavigationLinks();
}
function randomGeometry() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const scale = Math.min(width, height);
    const random = (min, max) => min + Math.random() * (max - min);
    const w = random(8, 30) * scale / width;
    const h = random(8, 30) * scale / height;
    return [random(0, 100 - w), random(18, 86 - h), w, h];
}
function toggleColor(color) {
    if (colorState.has(color) && colorState.size > 1) colorState.delete(color);
    else colorState.set(color, randomGeometry());
    publishColorState();
}

function randomizeColor(color) {
    const unused = chromaticColors.filter(next => next !== color && !colorState.has(next));
    const choices = unused.length ? unused : chromaticColors.filter(next => next !== color);
    const nextColor = choices[Math.floor(Math.random() * choices.length)];
    const geometry = randomGeometry();
    // Prefer an unused color. With a full palette, swap colors rather than
    // overwriting another rectangle or dropping one from the composition.
    colorState = new Map([...colorState].map(([key, existing]) =>
        key === color ? [nextColor, geometry] : key === nextColor ? [color, existing] : [key, existing]));
    publishColorState();
    return nextColor;
}

function moveColor(color, x, y) {
    const geometry = colorState.get(color);
    if (!geometry) return;
    const [, , width, height] = geometry;
    colorState.set(color, [Math.max(0, Math.min(100 - width, x)), Math.max(0, Math.min(100 - height, y)), width, height]);
    for (const refresh of paletteViews) refresh();
}

function enableRectangleDragging(rectangle, layer, color) {
    let gesture = null;
    let suppressClick = false;
    rectangle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.isPrimary === false || gesture) return;
        suppressClick = false;
        gesture = {id: event.pointerId, x: event.clientX, y: event.clientY,
            geometry: [...colorState.get(color)], bounds: layer.getBoundingClientRect(), moved: false};
        rectangle.setPointerCapture(event.pointerId);
    });
    rectangle.addEventListener('pointermove', event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 5) return;
        gesture.moved = true;
        rectangle.classList.add('is-dragging');
        event.preventDefault();
        const [x, y] = gesture.geometry;
        if (gesture.bounds.width && gesture.bounds.height) {
            moveColor(color, x + dx / gesture.bounds.width * 100, y + dy / gesture.bounds.height * 100);
        }
    });
    const finish = event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const moved = gesture.moved;
        gesture = null;
        rectangle.classList.remove('is-dragging');
        if (moved) {
            suppressClick = true;
            publishColorState();
        }
        if (rectangle.hasPointerCapture(event.pointerId)) rectangle.releasePointerCapture(event.pointerId);
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) rectangle.addEventListener(event, finish);
    rectangle.addEventListener('keydown', event => {
        const direction = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
        if (!direction) return;
        const bounds = layer.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        event.preventDefault();
        const [x, y] = colorState.get(color), distance = event.shiftKey ? 40 : 8;
        moveColor(color, x + direction[0] * distance / bounds.width * 100, y + direction[1] * distance / bounds.height * 100);
        publishColorState();
    });
    return event => {
        if (event.detail > 0 && suppressClick) {
            suppressClick = false;
            event.preventDefault();
            return true;
        }
        return false;
    };
}

// Every view renders the same composition. Navigation never regenerates it.
export function initColorPalette(composition) {
    if (initializedPalettes.has(composition)) return initializedPalettes.get(composition);
    const swatches = [...composition.querySelectorAll('[data-color]')];
    const rectangleLayer = composition.querySelector('[data-color-artifacts]');
    if (!rectangleLayer || !swatches.length) return;
    rectangleLayer.removeAttribute('aria-hidden');
    rectangleLayer.setAttribute('role', 'group');
    rectangleLayer.setAttribute('aria-label', 'color rectangles');
    rectangleLayer.replaceChildren();
    const rectangles = new Map();
    function refresh() {
        for (const [color, rectangle] of rectangles) {
            if (!colorState.has(color)) { rectangle.remove(); rectangles.delete(color); }
        }
        for (const [color, geometry] of colorState) {
            let rectangle = rectangles.get(color);
            if (!rectangle) {
                rectangle = document.createElement('button');
                rectangle.type = 'button';
                rectangle.className = 'color-rectangle';
                // The teasing × deliberately randomizes the rectangle instead of closing it.
                const marker = document.createElement('span');
                marker.className = 'rectangle-close';
                marker.textContent = 'x';
                marker.setAttribute('aria-hidden', 'true');
                rectangle.append(marker);
                rectangle.setAttribute('aria-description', 'Drag to move, or use the arrow keys. Activate to randomize its color, size and position.');
                const dragged = enableRectangleDragging(rectangle, rectangleLayer, color);
                rectangle.addEventListener('click', event => {
                    if (dragged(event)) return;
                    if (event.detail > 0) rectangle.blur();
                    const nextColor = randomizeColor(color);
                    if (event.detail === 0) rectangles.get(nextColor)?.focus();
                });
                rectangles.set(color, rectangle);
                rectangleLayer.append(rectangle);
            }
            const [x, y, width, height] = geometry;
            Object.assign(rectangle.style, {background: color, left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${height}%`});
        }
        swatches.forEach(button => {
            const color = button.dataset.color;
            button.setAttribute('aria-pressed', String(colorState.has(color)));
            rectangles.get(color)?.setAttribute('aria-label', `randomize ${button.getAttribute('aria-label')} rectangle`);
        });
    }
    swatches.forEach(button => button.addEventListener('click', () => toggleColor(button.dataset.color)));
    initializedPalettes.set(composition, refresh);
    paletteViews.add(refresh);
    publishColorState();
    return refresh;
}

document.querySelectorAll('[data-color-composition]').forEach(initColorPalette);
window.addEventListener?.('pageshow', () => {
    colorState = readColorState() || colorState;
    publishColorState();
});
document.addEventListener?.('focusin', updateNavigationLinks);
document.addEventListener?.('pointerover', updateNavigationLinks);
