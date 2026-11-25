import { get, loadSession, root, setPage, escape } from './ui.js';
import { showHome, showRoute } from './public.js';
import { showLogin, showDispatch, showAdmin } from './staff.js';

let renderId = 0;

async function navigate() {
    const id = ++renderId;
    const [page, parameter] = (location.hash.slice(1) || 'home').split('/');
    if (page === 'content') return;
    const current = () => id === renderId;
    root.setAttribute('aria-busy', 'true');
    document.querySelectorAll('[data-nav]').forEach(link => {
        if (link.dataset.nav === (page === 'route' || page === 'routes' ? 'routes' : page)) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
    try {
        const catalog = await get('/api/public/catalog');
        if (!current()) return;
        if (page === 'route' && /^[A-Za-z0-9_-]+$/.test(parameter ?? '')) {
            await showRoute(catalog, parameter, current);
        } else if (page === 'staff') {
            showLogin();
        } else if (page === 'dispatch') {
            await showDispatch(catalog, current);
        } else if (page === 'admin') {
            await showAdmin(catalog, current);
        } else {
            showHome(catalog);
        }
        if (!current()) return;
        if (page === 'routes') {
            document.querySelector('#route-directory')?.scrollIntoView({ block: 'start' });
        } else {
            window.scrollTo(0, 0);
        }
    } catch (error) {
        if (current()) setPage(`<div class="frame page-pad"><p class="error" role="alert">${escape(error.message)}</p><a href="#home">На главную</a></div>`);
    }
}

window.addEventListener('hashchange', navigate);
try {
    await loadSession();
} catch {
    // Public search can load even if the initial session request fails.
}
await navigate();
