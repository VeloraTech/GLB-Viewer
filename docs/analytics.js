// GoatCounter analytics for GLB Viewer.
// Only broad page and interaction events are sent; model/file data is never included.
(() => {
  const script = document.createElement('script');
  script.dataset.goatcounter = 'https://coachlogic.goatcounter.com/count';
  script.async = true;
  script.src = 'https://gc.zgo.at/count.js';
  document.head.appendChild(script);
})();
