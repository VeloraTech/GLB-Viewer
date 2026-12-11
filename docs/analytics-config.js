/* Optional privacy-conscious analytics configuration.
 * Leave endpoint empty to disable analytics completely.
 * If enabled, use the exact GoatCounter count endpoint from your site settings.
 * Example: https://YOUR-SITE.goatcounter.com/count
 */
(() => {
  const endpoint = '';
  if (!endpoint) return;
  const script = document.createElement('script');
  script.async = true;
  script.dataset.goatcounter = endpoint;
  script.src = 'https://gc.zgo.at/count.js';
  script.onerror = () => console.warn('Optional analytics could not be loaded.');
  document.head.appendChild(script);
})();
