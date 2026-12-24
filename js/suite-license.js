/* Shared License Manager & Gate UI for GRoD Suite (frontend-only mode).
 *
 * - Persists the validated license key and metadata in localStorage so users
 *   do not have to re-enter it on every page load or module switch.
 * - Verifies license key, expiry date, and module access (`grod`, `gsdyno`, or both)
 *   against the Cloudflare Worker API (`POST /api/license/verify`).
 * - Silently re-verifies any saved key in the background on startup and only
 *   clears it if the server explicitly rejects it as invalid or expired.
 * - Builds modal DOM with safe element APIs (no innerHTML interpolation).
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'grod_suite_license_v1';
  const getApiBase = () => String(root.SUITE_API_BASE || 'https://grod-suite-api.gamal-salama86.workers.dev').replace(/\/+$/, '');

  let activeKey = null;
  let activeInfo = null; // { label, modules, expiresAt, daysRemaining }
  let pendingWaiters = [];
  let listeners = [];
  let modalEl = null;
  let badgeEl = null;
  let currentRequiredModule = null;

  function normalizeKey(raw) {
    return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function formatModules(mods) {
    if (!Array.isArray(mods) || !mods.length) return 'None';
    return mods
      .map((m) => (m === 'grod' ? 'GRoD 2.0' : m === 'gsdyno' ? 'GSDyno' : m))
      .join(' + ');
  }

  function isExpiredClientSide(info) {
    if (!info || !info.expiresAt) return false;
    const raw = String(info.expiresAt).trim();
    const ts = /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? Date.parse(`${raw}T23:59:59.999Z`)
      : Date.parse(raw);
    return Number.isFinite(ts) && Date.now() > ts;
  }

  function saveToStorage(key, info) {
    try {
      if (typeof localStorage === 'undefined') return;
      if (key && info) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ key, info }));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch (_) {}
  }

  function loadFromStorage() {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.key !== 'string' || !parsed.info) return;
      const key = normalizeKey(parsed.key);
      if (!key) return;
      const info = {
        label: String(parsed.info.label || ''),
        modules: Array.isArray(parsed.info.modules) ? parsed.info.modules.slice() : [],
        expiresAt: String(parsed.info.expiresAt || ''),
        daysRemaining: Number.isFinite(parsed.info.daysRemaining) ? parsed.info.daysRemaining : 0,
      };
      if (isExpiredClientSide(info)) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      activeKey = key;
      activeInfo = info;
    } catch (_) {}
  }

  function notifyChange() {
    updateBadge();
    const snapshot = activeInfo ? { ...activeInfo, modules: activeInfo.modules.slice() } : null;
    listeners.slice().forEach((fn) => {
      try {
        fn(snapshot, activeKey);
      } catch (_) {}
    });
  }

  function injectStyles() {
    if (document.getElementById('suite-license-styles')) return;
    const style = document.createElement('style');
    style.id = 'suite-license-styles';
    style.textContent = [
      '.sl-backdrop{position:fixed;inset:0;z-index:99999;background:rgba(7,12,18,.78);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
      '.sl-card{width:100%;max-width:440px;background:#141e2a;color:#e9eff6;border:1px solid #27384d;border-radius:16px;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,.45)}',
      '.sl-title{margin:0 0 6px;font-size:20px;font-weight:800;letter-spacing:.2px}',
      '.sl-sub{margin:0 0 16px;font-size:13.5px;line-height:1.5;color:#8ca0b5}',
      '.sl-label{display:block;font-size:12px;font-weight:700;color:#b8c7d9;margin-bottom:6px}',
      '.sl-input{width:100%;box-sizing:border-box;background:#0b121b;color:#e9eff6;border:1px solid #30455e;border-radius:10px;padding:11px 12px;font-size:14px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.6px;outline:none}',
      '.sl-input:focus{border-color:#4fb3c9;box-shadow:0 0 0 3px rgba(79,179,201,.2)}',
      '.sl-row{display:flex;gap:8px;margin-top:14px}',
      '.sl-btn{flex:1;cursor:pointer;border:1px solid #30455e;border-radius:10px;padding:10px 14px;font-size:13.5px;font-weight:700;background:#1a2635;color:#e9eff6}',
      '.sl-btn-primary{background:#0e7490;border-color:#4fb3c9;color:#fff}',
      '.sl-btn-primary:hover{background:#155e75}',
      '.sl-btn:disabled{opacity:.6;cursor:not-allowed}',
      '.sl-msg{margin-top:12px;font-size:12.5px;line-height:1.45;padding:9px 11px;border-radius:9px;display:none}',
      '.sl-msg.err{display:block;background:rgba(242,109,109,.12);border:1px solid rgba(242,109,109,.4);color:#ffb4b4}',
      '.sl-msg.ok{display:block;background:rgba(53,194,110,.12);border:1px solid rgba(53,194,110,.4);color:#9bf0bc}',
      '.sl-meta{margin-top:12px;font-size:12px;color:#8ca0b5;padding:10px 12px;background:#0e1620;border:1px solid #223246;border-radius:10px;display:none}',
      '.sl-topbar{display:flex;justify-content:flex-end;align-items:center;padding:8px 18px 0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
      '.sl-pill{display:inline-flex;align-items:center;gap:7px;background:rgba(20,30,42,.92);color:#e9eff6;border:1px solid #2c4159;border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:700;line-height:1.2;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:border-color .15s ease,background .15s ease;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
      '.sl-pill:hover{border-color:#4fb3c9}',
      'html[data-theme="light"] .sl-pill{background:#f8fafc;color:#0f172a;border-color:#cbd5e1}',
      'html[data-theme="light"] .sl-pill:hover{border-color:#0284c7}',
      '.sl-dot{width:8px;height:8px;border-radius:50%;background:#e8a33d;flex:none}',
      '.sl-dot.ok{background:#35c26e}',
      '@media print{.sl-pill,.sl-topbar{display:none!important}}',
    ].join('');
    document.head.appendChild(style);
  }

  function updateBadge() {
    if (typeof document === 'undefined' || !document.body) return;
    // Skip floating pill on pages that provide a dedicated inline license card.
    if (document.getElementById('suiteLicenseCard')) {
      if (badgeEl) badgeEl.style.display = 'none';
      return;
    }
    if (!badgeEl) {
      injectStyles();
      badgeEl = document.createElement('button');
      badgeEl.type = 'button';
      badgeEl.className = 'sl-pill';
      const dot = document.createElement('span');
      dot.className = 'sl-dot';
      const txt = document.createElement('span');
      badgeEl.appendChild(dot);
      badgeEl.appendChild(txt);
      badgeEl.addEventListener('click', () => openModal(currentRequiredModule));
      const toolbar = document.querySelector('.toolbar-actions');
      if (toolbar) {
        toolbar.insertBefore(badgeEl, toolbar.firstChild);
      } else {
        const bar = document.createElement('div');
        bar.className = 'sl-topbar';
        bar.appendChild(badgeEl);
        document.body.insertBefore(bar, document.body.firstChild);
      }
    }
    badgeEl.style.display = 'inline-flex';
    const dot = badgeEl.firstChild;
    const txt = badgeEl.lastChild;
    if (activeInfo && activeKey) {
      dot.className = 'sl-dot ok';
      const exp = String(activeInfo.expiresAt || '').slice(0, 10);
      txt.textContent = `License: ${formatModules(activeInfo.modules)} · exp ${exp}`;
    } else {
      dot.className = 'sl-dot';
      txt.textContent = 'Enter License Key';
    }
  }

  function ensureModal() {
    if (modalEl) return modalEl;
    injectStyles();

    const backdrop = document.createElement('div');
    backdrop.className = 'sl-backdrop';
    backdrop.style.display = 'none';

    const card = document.createElement('div');
    card.className = 'sl-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'GRoD Suite License');

    const title = document.createElement('h2');
    title.className = 'sl-title';
    title.textContent = 'GRoD Suite License';

    const sub = document.createElement('p');
    sub.className = 'sl-sub';
    sub.textContent = 'Calculations run securely on the server. Enter your license key to unlock GRoD 2.0 and/or GSDyno.';

    const label = document.createElement('label');
    label.className = 'sl-label';
    label.htmlFor = 'slKeyInput';
    label.textContent = 'License Key';

    const input = document.createElement('input');
    input.id = 'slKeyInput';
    input.type = 'text';
    input.className = 'sl-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'characters');
    input.placeholder = 'GROD-XXXX-XXXX-XXXX-XXXX';

    const meta = document.createElement('div');
    meta.className = 'sl-meta';
    meta.id = 'slMetaBox';

    const msg = document.createElement('div');
    msg.className = 'sl-msg';
    msg.id = 'slMsgBox';

    const row = document.createElement('div');
    row.className = 'sl-row';

    const activateBtn = document.createElement('button');
    activateBtn.type = 'button';
    activateBtn.className = 'sl-btn sl-btn-primary';
    activateBtn.textContent = 'Verify & Unlock';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'sl-btn';
    clearBtn.textContent = 'Sign Out';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sl-btn';
    closeBtn.textContent = 'Close';

    const showMsg = (kind, text) => {
      msg.className = 'sl-msg ' + kind;
      msg.textContent = text;
    };

    const renderMeta = () => {
      if (activeInfo && activeKey) {
        meta.style.display = 'block';
        const parts = [];
        if (activeInfo.label) parts.push(`Account: ${activeInfo.label}`);
        parts.push(`Modules: ${formatModules(activeInfo.modules)}`);
        parts.push(`Expires: ${String(activeInfo.expiresAt || '').slice(0, 10)} (${activeInfo.daysRemaining}d left)`);
        meta.textContent = parts.join('  •  ');
        clearBtn.style.display = '';
      } else {
        meta.style.display = 'none';
        meta.textContent = '';
        clearBtn.style.display = 'none';
      }
    };

    const doVerify = async () => {
      const candidate = normalizeKey(input.value);
      if (!candidate) {
        showMsg('err', 'Please paste your license key.');
        return;
      }
      activateBtn.disabled = true;
      activateBtn.textContent = 'Verifying…';
      msg.className = 'sl-msg';
      try {
        const info = await verify(candidate);
        if (currentRequiredModule && !info.modules.includes(currentRequiredModule)) {
          showMsg('err', `Key is valid for ${formatModules(info.modules)}, but does not unlock ${currentRequiredModule.toUpperCase()}.`);
          renderMeta();
          return;
        }
        showMsg('ok', `Unlocked: ${formatModules(info.modules)} (expires ${String(info.expiresAt).slice(0, 10)}).`);
        renderMeta();
        setTimeout(() => {
          backdrop.style.display = 'none';
          const waiters = pendingWaiters.slice();
          pendingWaiters = [];
          waiters.forEach((w) => w.resolve(activeKey));
        }, 250);
      } catch (err) {
        showMsg('err', err && err.message ? err.message : 'Unable to verify license key.');
      } finally {
        activateBtn.disabled = false;
        activateBtn.textContent = 'Verify & Unlock';
      }
    };

    activateBtn.addEventListener('click', doVerify);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doVerify();
      }
    });
    clearBtn.addEventListener('click', () => {
      signOut();
      input.value = '';
      renderMeta();
      showMsg('ok', 'License cleared from this device.');
    });
    closeBtn.addEventListener('click', () => {
      backdrop.style.display = 'none';
      const waiters = pendingWaiters.slice();
      pendingWaiters = [];
      waiters.forEach((w) => w.reject(new Error('License entry cancelled.')));
    });

    row.appendChild(activateBtn);
    row.appendChild(clearBtn);
    row.appendChild(closeBtn);
    card.appendChild(title);
    card.appendChild(sub);
    card.appendChild(label);
    card.appendChild(input);
    card.appendChild(meta);
    card.appendChild(msg);
    card.appendChild(row);
    backdrop.appendChild(card);
    backdrop._renderMeta = renderMeta;
    backdrop._showMsg = showMsg;
    backdrop._input = input;
    backdrop._sub = sub;
    document.body.appendChild(backdrop);
    modalEl = backdrop;
    return backdrop;
  }

  async function verify(rawKey, opts) {
    const key = normalizeKey(rawKey);
    const silent = Boolean(opts && opts.silent);
    const res = await fetch(`${getApiBase()}/api/license/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({}),
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      throw new Error('Server returned an unexpected response.');
    }
    if (!res.ok || !data.valid) {
      if (silent && (res.status === 401 || res.status === 403 || data.valid === false)) {
        signOut();
      }
      throw new Error(data.message || 'Invalid or expired license key.');
    }
    activeKey = key;
    activeInfo = {
      label: data.label || '',
      modules: Array.isArray(data.modules) ? data.modules : [],
      expiresAt: data.expiresAt || '',
      daysRemaining: Number.isFinite(data.daysRemaining) ? data.daysRemaining : 0,
    };
    saveToStorage(activeKey, activeInfo);
    notifyChange();
    return activeInfo;
  }

  function signOut() {
    activeKey = null;
    activeInfo = null;
    saveToStorage(null, null);
    notifyChange();
  }

  function openModal(requiredModule, message) {
    currentRequiredModule = requiredModule || null;
    const m = ensureModal();
    m._renderMeta();
    if (activeKey && !m._input.value) {
      m._input.value = activeKey;
    }
    if (requiredModule) {
      m._sub.textContent = `Enter a valid license key with ${requiredModule === 'grod' ? 'GRoD 2.0' : 'GSDyno'} access to run calculations.`;
    } else {
      m._sub.textContent = 'Calculations run securely on the server. Enter your license key to unlock GRoD 2.0 and/or GSDyno.';
    }
    if (message) m._showMsg('err', message);
    m.style.display = 'flex';
    setTimeout(() => m._input.focus(), 50);
  }

  function hasModule(mod) {
    return Boolean(activeKey && activeInfo && !isExpiredClientSide(activeInfo) && (!mod || activeInfo.modules.includes(mod)));
  }

  function ensureModule(requiredModule, message) {
    if (hasModule(requiredModule)) return Promise.resolve(activeKey);
    return new Promise((resolve, reject) => {
      pendingWaiters.push({ resolve, reject });
      openModal(requiredModule, message);
    });
  }

  function getAuthHeaders() {
    return activeKey ? { Authorization: `Bearer ${activeKey}` } : {};
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((item) => item !== fn);
    };
  }

  // Restore any previously activated license immediately so modules don't prompt again.
  loadFromStorage();

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', updateBadge);
    } else {
      updateBadge();
    }
  }

  // Silently re-verify saved license in the background without blocking or popping modals.
  if (activeKey && typeof fetch === 'function') {
    verify(activeKey, { silent: true }).catch(() => {
      // Keep cached state on transient network/offline errors.
    });
  }

  root.SuiteLicense = {
    verify,
    signOut,
    openModal,
    ensureModule,
    hasModule,
    onChange,
    getAuthHeaders,
    getKey: () => activeKey,
    getInfo: () => (activeInfo ? { ...activeInfo, modules: activeInfo.modules.slice() } : null),
  };
})(typeof window !== 'undefined' ? window : globalThis);
