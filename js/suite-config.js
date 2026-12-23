/* Shared API endpoint configuration for the frontend-only (GitHub) deployment.
 * Change this single URL if you move your Cloudflare Worker to a custom domain. */
(function (root) {
  'use strict';
  root.SUITE_API_BASE = (root.SUITE_API_BASE || 'https://grod-suite-api.gamal-salama86.workers.dev').replace(/\/+$/, '');
})(typeof window !== 'undefined' ? window : globalThis);
