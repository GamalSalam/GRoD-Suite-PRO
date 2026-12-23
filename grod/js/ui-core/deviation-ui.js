/* Non-proprietary UI survey input helpers (extracted for frontend-only build).
 * All 3D trajectory, dogleg, drag, side-load, and buckling equations run on the Cloudflare Worker. */
(function (GRoD) {
  'use strict';

function parseSurveyText(text) {
  const lines = String(text || '').trim().split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/[,\t;\s]+/);
    if (cols.length < 2) continue;
    const md = parseFloat(cols[0]);
    const inc = parseFloat(cols[1]);
    const az = cols.length >= 3 ? parseFloat(cols[2]) : 0;
    if (Number.isFinite(md) && Number.isFinite(inc)) {
      rows.push({ md, inc, az: Number.isFinite(az) ? az : 0 });
    }
  }
  rows.sort((a, b) => a.md - b.md);
  return rows;
}

/**
 * Synthetic 3D Build-and-Hold / Drop-off Wellbore Designer.
 */
function generateBuildAndHoldSurvey({
  totalMD = 6000,
  mdInterval = 100,
  kop = 1000,
  initInc = 0,
  buildRate = 2.0, // deg / 100 ft
  maxInc = 25.0,
  holdLength = 2000,
  dropRate = 0.0, // deg / 100 ft
  leadDir = 45.0,
  walkRate = 0.0, // deg / 100 ft
} = {}) {
  const step = Math.max(10, mdInterval);
  const pts = [];
  let inc = initInc;
  let az = leadDir;
  for (let md = 0; md <= totalMD + 1e-6; md += step) {
    const curMD = Math.min(md, totalMD);
    if (curMD <= kop) {
      inc = initInc;
    } else {
      const distPastKop = curMD - kop;
      const buildDist = buildRate > 0 ? ((maxInc - initInc) / buildRate) * 100 : 0;
      if (distPastKop <= buildDist) {
        inc = initInc + (buildRate * distPastKop) / 100;
      } else if (distPastKop <= buildDist + holdLength || dropRate <= 0) {
        inc = maxInc;
      } else {
        const dropDist = distPastKop - buildDist - holdLength;
        inc = Math.max(0, maxInc - (dropRate * dropDist) / 100);
      }
      az = leadDir + (walkRate * distPastKop) / 100;
    }
    pts.push({ md: Math.round(curMD * 100) / 100, inc: Math.round(inc * 1000) / 1000, az: Math.round(az * 1000) / 1000 });
    if (curMD >= totalMD) break;
  }
  return pts;
}

  Object.assign(GRoD, { parseSurveyText, generateBuildAndHoldSurvey });
})(window.GRoD = window.GRoD || {});
