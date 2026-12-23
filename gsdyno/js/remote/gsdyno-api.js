/* GSDyno Remote API Client (frontend-only mode).
 *
 * Calls the private Cloudflare Worker (`POST /api/gsdyno/:action`) with the
 * active license key via `Authorization: Bearer <KEY>`. Zero proprietary
 * solver equations run in the browser.
 */
(function (root) {
  'use strict';

  const GSDyno = (root.GSDyno = root.GSDyno || {});

  class RemoteError extends Error {
    constructor(code, message, status) {
      super(message || code);
      this.code = code;
      this.status = status || 0;
    }
  }

  const getApiBase = () => String(root.SUITE_API_BASE || 'https://grod-suite-api.gamal-salama86.workers.dev').replace(/\/+$/, '');

  let pending = 0;
  function busy(d) {
    pending = Math.max(0, pending + d);
    if (root.document && root.document.body) {
      root.document.body.classList.toggle('is-busy', pending > 0);
    }
  }

  async function call(action, payload) {
    const lic = root.SuiteLicense;
    if (!lic) throw new RemoteError('license_missing', 'License module not loaded.', 0);
    await lic.ensureModule('gsdyno');

    busy(1);
    try {
      const res = await fetch(`${getApiBase()}/api/gsdyno/${encodeURIComponent(action)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...lic.getAuthHeaders(),
        },
        body: JSON.stringify(payload || {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        lic.openModal('gsdyno', data.message || 'License check failed.');
        throw new RemoteError(data.error || 'license_error', data.message || 'License required for GSDyno.', res.status);
      }
      if (!res.ok || !data.ok) {
        throw new RemoteError(data.error || 'server_error', data.message || 'Calculation failed.', res.status);
      }
      return data.result;
    } finally {
      busy(-1);
    }
  }

  GSDyno.Remote = {
    RemoteError,
    start: (cb) => {
      const run = () => {
        try {
          if (typeof cb === 'function') cb();
        } catch (e) {
          console.error(e);
        }
      };
      if (root.SuiteLicense) {
        root.SuiteLicense.ensureModule('gsdyno').then(run).catch(() => {});
      } else {
        run();
      }
    },
    signOut: () => root.SuiteLicense && root.SuiteLicense.signOut(),
    openLicense: (msg) => root.SuiteLicense && root.SuiteLicense.openModal('gsdyno', msg),
    activate: (key) => (root.SuiteLicense ? root.SuiteLicense.verify(key) : Promise.reject(new Error('No license manager'))),
    catalog: () => call('catalog', {}),
    diagnose: (well, opts) => call('diagnose', { well, ...(opts || {}) }),
    expertReport: (payload) => call('expertReport', payload),
    gearbox: (payload) => call('gearbox', payload),
    cwMove: (payload) => call('cwmove', payload),
    quickCbe: (payload) => call('quickcbe', payload),
  };
})(window);
