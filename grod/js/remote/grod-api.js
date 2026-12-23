/* GRoD 2.0 Remote API Client (replaces js/offline/local-engine.js in frontend-only mode).
 *
 * Calls the private Cloudflare Worker (`POST /api/grod/:fn`) with the active
 * license key via `Authorization: Bearer <KEY>`. Zero engineering equations run
 * in the browser.
 */
(function (GRoD) {
  'use strict';

  const RUN_CALLS = ['runFullGRoDAnalysis', 'runDiagnosticGRoDAnalysis', 'performGibbsDownholeDiagnostic'];
  const HELPERS = [
    'computeFourBarStrokeIn',
    'designEmpiricalTaperLengths',
    'buildRodStringByOption',
    'runApiUnitSearch',
    'computeRequiredSinkerBar',
    'designGSRoDSinkerBarIterative',
    'computeAutoDampingGSRoD',
    'lookupGSRoDRecommendedUnitSize',
    'calculateFluidProperties',
    'calculatePumpCapacityAndEfficiency',
    'calculateWellboreFluidPressures',
    'calculateIPR',
    'runApiRP11L',
  ];

  const getApiBase = () => String(window.SUITE_API_BASE || 'https://grod-suite-api.gamal-salama86.workers.dev').replace(/\/+$/, '');

  // Preserve NaN / Infinity and typed arrays across JSON round trip
  const enc = (_k, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $n: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v);
    return v;
  };
  const dec = (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, '$n') && Object.keys(v).length === 1
      ? Number(v.$n)
      : v;

  function getCustomCatalogSnapshot() {
    try {
      if (GRoD.CatalogAdmin && typeof GRoD.CatalogAdmin.loadStore === 'function') {
        return GRoD.CatalogAdmin.loadStore();
      }
    } catch (_) {}
    return null;
  }

  async function call(name, args) {
    const lic = window.SuiteLicense;
    if (!lic) throw new Error('License module not loaded.');
    await lic.ensureModule('grod');

    const payload = { args: args || [] };
    const customCatalog = getCustomCatalogSnapshot();
    if (customCatalog) payload.customCatalog = customCatalog;

    const res = await fetch(`${getApiBase()}/api/grod/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...lic.getAuthHeaders(),
      },
      body: JSON.stringify(payload, enc),
    });

    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text, dec);
    } catch {
      throw new Error('Unexpected response from calculation server.');
    }

    if (res.status === 401 || res.status === 403) {
      lic.openModal('grod', data.message || 'License check failed.');
      throw new Error(data.message || 'License required for GRoD 2.0.');
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.message || `Calculation failed (${res.status}).`);
    }
    return data.result;
  }

  const timers = {};
  const cache = new Map();
  function debounced(name, args, ms) {
    const key = name + JSON.stringify(args, enc);
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    return new Promise((resolve, reject) => {
      if (timers[name]) {
        clearTimeout(timers[name].t);
        timers[name].resolve(undefined);
      }
      timers[name] = {
        resolve,
        t: setTimeout(async () => {
          try {
            const v = await call(name, args);
            cache.set(key, v);
            if (cache.size > 50) cache.delete(cache.keys().next().value);
            resolve(v);
          } catch (e) {
            reject(e);
          }
        }, ms),
      };
    });
  }

  GRoD.api = {
    call,
    debounced,
    ensureRun: async () => {
      await window.SuiteLicense.ensureModule('grod');
      return 'remote';
    },
    invalidateRun: () => {
      cache.clear();
    },
  };

  for (const n of [...RUN_CALLS, ...HELPERS]) {
    GRoD[n] = (...args) => call(n, args);
  }
})(window.GRoD = window.GRoD || {});
