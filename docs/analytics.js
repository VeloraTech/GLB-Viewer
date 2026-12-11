// Privacy-first analytics is disabled until the owner configures a GoatCounter site.
// Use only a site code supplied by the account owner. Empty means no analytics requests.
(() => {
  const siteCode = '';
  if (!siteCode) return;
  if (!/^[a-z0-9-]+$/i.test(siteCode)) return;

  const script = document.createElement('script');
  script.dataset.goatcounter = 'https://' + siteCode + '.goatcounter.com/count';
  script.async = true;
  script.src = 'https://gc.zgo.at/count.js';
  document.head.appendChild(script);
})();
