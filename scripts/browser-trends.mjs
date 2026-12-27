const levels = '▁▂▃▄▅▆▇█';

function sparkline(samples, metric) {
  const values = samples.filter(Boolean).map((sample) => sample[metric]);
  if (!values.length) return '—';
  const low = Math.min(...values);
  const high = Math.max(...values);
  const bars = samples.map((sample) => {
    if (!sample) return '·';
    if (high === low) return '▄';
    return levels[Math.round(((sample[metric] - low) * (levels.length - 1)) / (high - low))];
  });
  const range = high === low ? `${low}s` : `${low}–${high}s`;
  return `\`${bars.join('')}\` ${range}`;
}

export function trendSummary({ runs, suites }) {
  const lines = ['### Browser timing trends', ''];
  if (!runs.length) return [...lines, 'No main runs available for trends.', ''];
  lines.push(
    runs.length === 1
      ? `**1 main run** (\`#${runs[0]}\`).`
      : `**${runs.length} main runs** (\`#${runs[0]}\` → \`#${runs.at(-1)}\`), oldest first.`,
    'Each chart spans its own minimum to maximum. `·` marks a missing measurement.',
    '',
    '| Suite | Browser | Samples | Test step | Full job |',
    '| --- | --- | ---: | --- | --- |',
  );
  for (const { label, series } of suites) {
    for (const { name, samples } of series) {
      lines.push(
        `| ${label} | ${name} | ${samples.filter(Boolean).length} | ${sparkline(samples, 'test')} | ${sparkline(samples, 'elapsed')} |`,
      );
    }
  }
  return [...lines, ''];
}

// The downloadable report is self-contained. Only fixed labels and numeric timings
// and run numbers enter the markup, never job names, branch names or PR text.
function chart(runs, series, metric, title) {
  const values = series.flatMap(({ samples }) => samples.filter(Boolean).map((s) => s[metric]));
  if (!values.length) return `<figure><h3>${title}</h3><p>No measurements yet.</p></figure>`;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const unit = max - min >= 80 ? 10 : max - min >= 20 ? 5 : 1;
  const bottom = Math.floor(min / unit) * unit;
  const tick = Math.max(1, Math.ceil((max - bottom) / (4 * unit))) * unit;
  const left = 60;
  const right = 460;
  const x = (i) =>
    runs.length === 1
      ? (left + right) / 2
      : left + Math.round(((right - left) * i) / (runs.length - 1));
  const y = (value) => 184 - Math.round(((value - bottom) * 41) / tick);
  const svg = [
    `<figure><h3>${title}</h3><svg viewBox="0 0 500 222" role="img" aria-label="${title} in seconds by workflow run">`,
  ];
  for (let i = 0; i <= 4; i++) {
    const value = bottom + i * tick;
    svg.push(`<path class="grid" d="M${left} ${y(value)}H${right}"/>
      <text x="${left - 7}" y="${y(value) + 4}" text-anchor="end">${value}s</text>`);
  }
  const intervals = Math.min(runs.length - 1, 7);
  for (let i = 0; i <= intervals; i++) {
    const index = Math.round((i * (runs.length - 1)) / (intervals || 1));
    svg.push(`<text x="${x(index)}" y="210" text-anchor="middle">#${runs[index]}</text>`);
  }

  for (const { name, samples } of series) {
    let path = '';
    const markers = [];
    for (const [i, sample] of samples.entries()) {
      if (!sample) continue;
      // Start a new segment after a gap, including when there's just one point.
      path += `${samples[i - 1] ? 'L' : 'M'}${x(i)} ${y(sample[metric])}`;
      markers.push(`<g transform="translate(${x(i)} ${y(sample[metric])})">
        <title>#${runs[i]} · ${name} · ${sample[metric]}s</title>${markersByBrowser[name]}</g>`);
    }
    if (path) {
      svg.push(`<g class="${name}"><path class="line" d="${path}"/>${markers.join('')}</g>`);
    }
  }
  return svg.join('\n') + '</svg></figure>';
}

const markersByBrowser = {
  Chromium: '<circle r="4"/>',
  Firefox: '<path d="M0 -5L5 4H-5Z"/>',
  WebKit: '<rect x="-3.5" y="-3.5" width="7" height="7"/>',
};

function dataTable(runs, series) {
  const headers = series.map(({ name }) => `<th>${name}</th>`).join('');
  const rows = runs.map((number, i) => {
    const cells = series.map(({ samples }) => {
      const sample = samples[i];
      return `<td>${sample ? `${sample.test}s / ${sample.elapsed}s` : '—'}</td>`;
    });
    return `<tr><th scope="row">#${number}</th>${cells.join('')}</tr>`;
  });
  return `<details><summary>All times in seconds (test step / full job)</summary>
    <table><thead><tr><th>Run</th>${headers}</tr></thead><tbody>${rows.join('')}</tbody></table></details>`;
}

export function trendHtml({ runs, suites }) {
  // Keep the same axis across suites, even when some started collecting data later.
  const first = Math.max(
    0,
    runs.findIndex((_, i) => suites.some(({ series }) => series.some((s) => s.samples[i]))),
  );
  const plottedRuns = runs.slice(first);
  const legend = Object.entries(markersByBrowser).map(
    ([name, marker]) =>
      `<span class="${name}"><svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">${marker}</svg>${name}</span>`,
  );
  const sections = suites.map(({ label, series }) => {
    const plotted = series.map(({ name, samples }) => ({ name, samples: samples.slice(first) }));
    return `<section><header><h2>${label}</h2><div>${legend.join(' ')}</div></header>
      <div class="charts">${chart(plottedRuns, plotted, 'test', 'Test step')}${chart(plottedRuns, plotted, 'elapsed', 'Full job')}</div>
      ${dataTable(runs, series)}</section>`;
  });
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>GameWeld · Browser timing trends</title>
<style>
  :root { color-scheme: light dark; --rule: light-dark(#dce2ea,#37404c); --panel: light-dark(white,#19212c); }
  body { max-width: 1120px; margin: auto; padding: 1.5rem; font: 15px/1.5 system-ui,sans-serif; color: light-dark(#182338,#edf3fc); background: light-dark(#f5f7fb,#10151d); }
  h1,h2,h3,p,figure { margin: 0; }
  h1 { font-size: 1.65rem; }
  h3 { font-size: 1rem; }
  p { margin-top: .4rem; }
  section { background: var(--panel); border: 1px solid var(--rule); border-radius: 12px; margin-top: 1.25rem; padding: 1rem; break-inside: avoid; }
  header,.charts { display: flex; gap: 1rem; justify-content: space-between; flex-wrap: wrap; align-items: center; margin-bottom: 1rem; }
  figure { flex: 1 1 410px; min-width: 0; }
  span { font-weight: 600; margin-right: .4rem; font-size: .85rem; }
  span svg { vertical-align: middle; margin-right: .2rem; }
  svg { fill: currentColor; font: 13px system-ui,sans-serif; }
  .grid { stroke: var(--rule); }
  .line { fill: none; stroke: currentColor; stroke-width: 2; }
  figure svg g g { stroke: var(--panel); }
  .Chromium { color: light-dark(#185ac5,#7dbaff); }
  .Firefox { color: light-dark(#b7480b,#ffab69); }
  .WebKit { color: light-dark(#00796a,#56dbc2); }
  details { border-top: 1px solid var(--rule); padding-top: .75rem; overflow-x: auto; }
  summary { cursor: pointer; }
  table { width: 100%; text-align: right; font-variant-numeric: tabular-nums; border-collapse: collapse; }
  td,th { padding: .35rem; border-bottom: 1px solid var(--rule); white-space: nowrap; }
  @media (max-width: 560px) {
    body,section { padding: .65rem; }
    figure svg { font-size: 15px; }
  }
</style>
<h1>Browser timing trends</h1>
<p>GameWeld · ${runs.length === 1 ? `1 main run · #${runs[0]}` : `${runs.length} main runs · #${runs[0]} → #${runs.at(-1)} · Oldest first`}</p>
<p>Time in seconds by run number. Gaps indicate missing or unsuccessful measurements.
Full jobs include setup and cleanup. Earlier visual steps also included the Docker build.</p>
${first > 0 ? `<p>Charts start at the first measurement (#${runs[first]}). Tables include all ${runs.length} runs.</p>` : ''}
${sections.join('\n')}
</html>\n`;
}
