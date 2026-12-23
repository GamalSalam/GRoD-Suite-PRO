/* Shared License Manager & Gate UI for GRoD Suite (frontend-only mode).
 *
 * - Keeps the active license key strictly in JS memory for the session
 *   (never written to localStorage or sessionStorage).
 * - Verifies license key, expiry date, and module access (`grod`, `gsdyno`, or both)
 *   against the Cloudflare Worker API (`POST /api/license/verify`).
 * - Builds modal DOM with safe element APIs (no innerHTML interpolation).
 */
(function (root) {
  'use strict';

  const getApiBase = () => String(root.SUITE_API_BASE || 'https://grod-suite-api.gamal-salama86.workers.dev').replace(/\/+$/, '');

  let activeKey = null;
  let activeInfo = null; // { label, modules, expiresAt, daysRemaining }
  let pendingWaiters = [];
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
      '.sl-pill{position:fixed;right:14px;bottom:14px;z-index:9990;display:inline-flex;align-items:center;gap:8px;background:#141e2a;color:#e9eff6;border:1px solid #27384d;border-radius:999px;padding:7px 13px;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
      '.sl-dot{width:8px;height:8px;border-radius:50%;background:#e8a33d}',
      '.sl-dot.ok{background:#35c26e}',
    ].join('');
    document.head.appendChild(style);
  }

  function updateBadge() {
    if (!document.body) return;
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
      document.body.appendChild(badgeEl);
    }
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
    input.type = 'password';
    input.className = 'sl-input';
    input.autocomplete = 'off';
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
        input.value = '';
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
      renderMeta();
      showMsg('ok', 'License cleared from this session.');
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

  async function verify(rawKey) {
    const key = normalizeKey(rawKey);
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
      throw new Error(data.message || 'Invalid or expired license key.');
    }
    activeKey = key;
    activeInfo = {
      label: data.label || '',
      modules: Array.isArray(data.modules) ? data.modules : [],
      expiresAt: data.expiresAt || '',
      daysRemaining: Number.isFinite(data.daysRemaining) ? data.daysRemaining : 0,
    };
    updateBadge();
    return activeInfo;
  }

  function signOut() {
    activeKey = null;
    activeInfo = null;
    updateBadge();
  }

  function openModal(requiredModule, message) {
    currentRequiredModule = requiredModule || null;
    const m = ensureModal();
    m._renderMeta();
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
    return Boolean(activeKey && activeInfo && (!mod || activeInfo.modules.includes(mod)));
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

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', updateBadge);
    } else {
      updateBadge();
    }
  }

  root.SuiteLicense = {
    verify,
    signOut,
    openModal,
    ensureModule,
    hasModule,
    getAuthHeaders,
    getKey: () => activeKey,
    getInfo: () => (activeInfo ? { ...activeInfo, modules: activeInfo.modules.slice() } : null),
  };
})(typeof window !== 'undefined' ? window : globalThis);
