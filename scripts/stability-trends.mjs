import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { stabilityHistory } from './stability-history.mjs';

const browsers = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
const suites = { e2e: 'E2E', visual: 'Visual' };
const fields = ['stable', 'flaky', 'failed', 'skipped', 'incomplete'];

// Historical artifacts are untrusted. Render only validated counts and fixed labels.
export function measurement(groups, suite, browser) {
  if (!Array.isArray(groups)) return null;
  const matches = groups.filter((g) => g?.suite === suite && g.browser === browser);
  if (matches.length !== 1) return null;
  const { counts, issues } = matches[0];
  if (
    !Array.isArray(issues) ||
    !fields.every((k) => Number.isSafeInteger(counts?.[k]) && counts[k] >= 0)
  )
    return null;
  const total = counts.stable + counts.flaky + counts.failed;
  const rate = total && !issues.length && !counts.incomplete ? (100 * counts.stable) / total : null;
  return { counts, rate };
}

function percent(rate) {
  return rate === null
    ? '—'
    : rate === 100
      ? '100%'
      : rate > 99.99
        ? '&gt;99.99%'
        : rate.toFixed(2) + '%';
}

function panel(runs, suite, browser, bottom, first) {
  const title = browsers[browser] + ' · ' + suites[suite];
  const values = runs.map((r) => measurement(r.groups, suite, browser));
  const latest = values.at(-1);
  const span = runs.length - 1 - first;
  const x = (i) => (span ? 54 + Math.round(((i - first) * 394) / span) : 250);
  const y = (rate) => 20 + Math.round((115 * (100 - rate)) / (100 - bottom));
  const marks = [];
  for (const tick of [bottom, (100 + bottom) / 2, 100]) {
    marks.push(
      `<path class="grid" d="M54 ${y(tick)}H448"/><text x="46" y="${y(tick) + 4}" text-anchor="end">${tick}%</text>`,
    );
  }
  let path = '';
  const dots = [];
  const rows = runs.map(({ number }, i) => {
    const value = values[i];
    const rate = value?.rate ?? null;
    const label = percent(rate);
    if (rate !== null) {
      path += (values[i - 1]?.rate != null ? 'L' : 'M') + x(i) + ' ' + y(rate);
      dots.push(
        `<circle cx="${x(i)}" cy="${y(rate)}" r="4" class="${rate === 100 ? 'ok' : 'issue'}"><title>#${number} · ${label} stable · ${value.counts.flaky} flaky · ${value.counts.failed} failed</title></circle>`,
      );
    } else if (i >= first) marks.push(`<path class="gap" d="M${x(i) - 3} 135h6"/>`);
    const cells = fields.map((key) => `<td>${value?.counts[key] ?? '—'}</td>`).join('');
    return `<tr><th scope="row">#${number}</th><td>${label}</td>${cells}</tr>`;
  });
  const steps = Math.min(4, span);
  for (let n = 0; n <= steps; n++) {
    const i = first + Math.round((n * span) / (steps || 1));
    marks.push(`<text x="${x(i)}" y="158" text-anchor="middle">#${runs[i].number}</text>`);
  }
  return `<section><header><h2>${title}</h2><strong>${percent(latest?.rate ?? null)}</strong></header>
  <p>${latest ? fields.map((key) => latest.counts[key] + ' ' + key).join(' · ') : 'Current data unavailable'}</p>
  <svg viewBox="0 0 480 170" role="img" aria-label="${title} stability by PR workflow run">
    ${marks.join('')}${path ? `<path class="trend" d="${path}"/>` : ''}${dots.join('')}
  </svg>
  <details><summary>Run details · ${dots.length} of ${runs.length} measured</summary>
  <div><table><thead><tr><th>Run</th><th>Rate</th><th>Stable</th><th>Flaky</th><th>Failed</th><th>Skipped</th><th>Incomplete</th></tr></thead>
  <tbody>${rows.reverse().join('')}</tbody></table></div></details></section>`;
}

export function stabilityHtml({ runs, unavailable }) {
  if (!runs.length || !runs.every((r) => Number.isSafeInteger(r.number)))
    throw new Error('Invalid run number');
  const pairs = Object.keys(browsers).flatMap((b) => Object.keys(suites).map((s) => [s, b]));
  const measurements = runs.map((r) => pairs.map(([s, b]) => measurement(r.groups, s, b)?.rate));
  const first = Math.max(
    0,
    measurements.findIndex((row) => row.some((rate) => rate != null)),
  );
  const rates = measurements.flat().map((rate) => rate ?? 100);
  const bottom = Math.min(98, Math.floor(Math.min(...rates) / 2) * 2);
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>GameWeld · Browser stability trends</title>
<style>
:root{color-scheme:light dark;--rule:light-dark(#dce3ed,#38445b);--accent:light-dark(#08695f,#5be0c3)}
body{max-width:1120px;margin:auto;padding:clamp(12px,3vw,34px);background:light-dark(#f4f7fb,#101622);color:light-dark(#17253d,#eef3fb);font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
h1,h2,p{margin:0}h1{font-size:clamp(23px,4vw,32px)}h2{font-size:17px}
p{margin-top:5px;color:light-dark(#52617a,#b9c6dc)}
small{color:var(--accent);font-weight:700;letter-spacing:.08em}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,450px),1fr));gap:16px;margin-top:24px;align-items:start}
section{min-width:0;padding:16px;background:light-dark(white,#192335);border:1px solid var(--rule);border-radius:14px;break-inside:avoid}
header{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
strong{font-size:21px}section p,summary,table{font-size:13px}
svg{display:block;width:100%;margin:12px 0;font:13px system-ui;fill:currentColor}
.grid{stroke:var(--rule)}.gap{stroke:currentColor;opacity:.5;stroke-width:2}
.trend{stroke:var(--accent);stroke-width:2;fill:none}.ok{fill:var(--accent)}.issue{fill:light-dark(#bc4208,#ffad61)}
details{border-top:1px solid var(--rule);padding-top:10px}summary{cursor:pointer;font-weight:600}
div{overflow-x:auto}table{width:100%;border-collapse:collapse;text-align:right}td,th{padding:5px;border-bottom:1px solid var(--rule)}
@media(max-width:480px){section{padding:10px}svg{font-size:16px}}
</style>
<small>GAMEWELD &nbsp; / &nbsp; PULL REQUESTS</small><h1>Browser stability trends</h1>
<p>${runs.length} PR workflow run${runs.length === 1 ? '' : 's'} · #${runs[0].number} → #${runs.at(-1).number} · Oldest first</p>
<p>Stable tests ÷ (stable + flaky + always failed). Each visual configuration counts separately.
Skipped tests are excluded. Gaps indicate missing, incomplete or unmeasurable runs.</p>
${unavailable ? '<p>History unavailable. Only the current run is shown.</p>' : ''}
${first ? `<p>Charts start at the first measurement (#${runs[first].number}). Tables include all ${runs.length} runs.</p>` : ''}
<main>${pairs.map(([s, b]) => panel(runs, s, b, bottom, first)).join('')}</main></html>\n`;
}

if (import.meta.main) {
  const [input, output] = process.argv.slice(2);
  const history = await stabilityHistory(process.env, JSON.parse(readFileSync(input, 'utf8')));
  writeFileSync(output, stabilityHtml(history));
  if (history.unavailable)
    console.log('::warning::Stability history unavailable. Showing the current run only.');
  const available = history.runs.filter((r) => Array.isArray(r.groups)).length;
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `\n### Stability trends\n\nReports available for ${available} of ${history.runs.length} PR runs. Missing data leaves a gap.\n\n`,
    );
}
