// vis/motion.js: owned by the "motion" visual task.
// Marks <html class="mo-in"> for the first moments after load so vis/motion.css can fade/slide the page content in once;
// re-renders after that (settings toggles, filters…) don't replay the entrance. Nothing happens under prefers-reduced-motion.
(function () {
  'use strict';
  const de = document.documentElement;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // a page restored from the back/forward cache is already on screen: no entrance
  de.classList.add('mo-in');
  const off = () => setTimeout(() => de.classList.remove('mo-in'), 900);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', off, { once: true }); else off();
  window.addEventListener('pageshow', (e) => { if (e.persisted) de.classList.remove('mo-in'); });
})();
