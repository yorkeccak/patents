import { loadPostHog } from './src/lib/posthog';

// Analytics starts once the page has loaded and the browser is idle.
function start() {
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(loadPostHog, { timeout: 3000 });
  } else {
    setTimeout(loadPostHog, 200);
  }
}

if (document.readyState === 'complete') start();
else window.addEventListener('load', start, { once: true });
