// Start visible animations in a randomized stagger; reduced motion uses posters.
const previews = [...document.querySelectorAll('img[data-preview-src]')];
if (previews.length) {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const visible = new Set();
    const started = new Set();
    const pending = new Set();
    let timer = null;
    const canAnimate = () => !motion.matches && !document.hidden;
    function cancelPending() {
        clearTimeout(timer);
        timer = null;
        pending.clear();
    }
    function startNext() {
        timer = null;
        if (!canAnimate()) return;
        const candidates = [...pending].filter(image => visible.has(image) && !started.has(image));
        if (!candidates.length) { pending.clear(); return; }
        const image = candidates[Math.floor(Math.random() * candidates.length)];
        pending.delete(image);
        started.add(image);
        image.src = image.dataset.previewSrc;
        if (image.dataset.previewSrcset) image.srcset = image.dataset.previewSrcset;
        // Chain delays from actual starts, so a busy tab cannot flush a batch at once.
        if (pending.size) timer = setTimeout(startNext, 120 + Math.random() * 240);
    }
    function queueVisible() {
        if (!canAnimate()) return;
        for (const image of visible) if (!started.has(image)) pending.add(image);
        if (pending.size && timer === null) timer = setTimeout(startNext, 100 + Math.random() * 350);
    }
    function render() {
        cancelPending();
        if (motion.matches) {
            started.clear();
            for (const image of previews) {
                image.removeAttribute('srcset');
                image.src = image.dataset.previewStill;
            }
        } else queueVisible();
    }
    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
            for (const {target: image, isIntersecting} of entries) {
                if (isIntersecting) visible.add(image);
                else { visible.delete(image); pending.delete(image); }
            }
            if (!pending.size) { clearTimeout(timer); timer = null; }
            queueVisible();
        });
        previews.forEach(image => observer.observe(image));
    } else {
        previews.forEach(image => visible.add(image));
    }
    motion.addEventListener('change', render);
    document.addEventListener('visibilitychange', () => document.hidden ? cancelPending() : queueVisible());
    window.addEventListener('pagehide', cancelPending);
    window.addEventListener('pageshow', queueVisible);
    render();
}
