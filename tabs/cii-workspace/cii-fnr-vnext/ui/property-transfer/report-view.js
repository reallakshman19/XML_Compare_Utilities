/* CIIFR Compare & Transfer, U1 (concept note §10.4): the compare report screen. Read only: never writes CII bytes.
 * The report runs in a module Worker (note G7) loaded from the repo-root tabs/ folder; if the browser cannot start
 * it, the same module runs on the page. A Worker job that sends no message for WORKER_SILENCE_MS is given up and run on
 * the page too (M2b-1, N4), so the screen never stays at "Comparing…". */
import { rootModuleUrl } from './map-view.js';

const HERE = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/';
const ROW_LIMIT = 500;
export const WORKER_SILENCE_MS = 60000;
// A displacement or force record at a node the map does not pair is "not mapped" inside its own family (M2b-3, review
// S1): it is listed with the other not-compared rows, never with the differences, and named in the family count.
export const OUTCOME_FILTERS = {
  differences: (r) => r.family !== 'Not compared' && r.outcome !== 'held' && r.outcome !== 'not mapped',
  held: (r) => r.outcome === 'held',
  notCompared: (r) => r.family === 'Not compared' || r.outcome === 'not mapped',
  all: () => true,
};

/** The counts line: per family the differences, then held and not-mapped records in brackets (never "0" alone). A family
 * the files leave wholly uncompared says so; one compared in part shows its count and the part not compared (N4). */
export function familySummary(report) {
  // Every limit's state, once each (review round 1 of PR 337, N11: a second limit must not hide its state).
  // A reason may itself hold '; ', so the states are matched as words in capitals before a colon (BLOCKED, NOT MEASURED).
  const limit = (c) => {
    const states = [...c.notCompared.matchAll(/(?:^|; )([A-Z][A-Z ]*[A-Z])(?=:|$|; )/g)].map((m) => m[1]);
    return states.length ? [...new Set(states)].join(', ') : c.notCompared.split(':')[0];
  };
  return report.counts ? Object.entries(report.counts).map(([family, c]) => family === 'Not compared'
    ? family + ' ' + (c.notMapped + c.onlyInSource + c.onlyInTarget)
    : c.notCompared && !c.compared ? family + ' not compared (' + limit(c) + ')'
    : family + ' ' + (c.changed + c.onlyInSource + c.onlyInTarget) + (c.held ? ' (+' + c.held + ' held)' : '')
      + (c.notMapped ? ' (+' + c.notMapped + ' not mapped)' : '')
      + (c.notCompared ? ' (part not compared: ' + limit(c) + ')' : '')).join(' · ') : '';
}

/** options (for embedders and tests): { workerSilenceMs, createWorker(url) }. */
export function mountCiifrReport(panel, mapApi, options = {}) {
  const silenceMs = options.workerSilenceMs ?? WORKER_SILENCE_MS;
  const createWorker = options.createWorker || ((url) => new Worker(url, { type: 'module' }));
  const area = panel?.querySelector?.('[data-cr]');
  if (!area || !mapApi?.pair) return { getState: () => ({ mounted: false }) };
  const $ = (s) => area.querySelector(s);
  const state = { report: null, pair: null, selected: null, run: 0, lib: null, worker: null, job: null };
  // M3a: the transfer screen hears of every report (and of its end when the map changes).
  const reportListeners = new Set();
  const tell = (report, pair) => { for (const listener of reportListeners) listener(report, pair); };
  const status = (text) => { $('[data-cr-status]').textContent = text; };
  // The text helpers (CSV, JSON, raw CII rows) load on the page; the engine (report.js) only in the Worker or the fallback.
  const lib = async () => (state.lib ||= await import(rootModuleUrl(HERE + 'report-text.js')));
  const engine = async () => import(rootModuleUrl(HERE + 'report.js'));

  function stale() {
    state.run += 1; state.report = null; state.pair = null; state.selected = null;
    cancelJob(); // a job of the old map must not run on (or fall back to) the page after the map changed
    const ready = Boolean(mapApi.pair()?.map);
    $('[data-cr-run]').disabled = !ready;
    if (ready) ensureWorker();
    status(ready ? 'Map ready. Press Compare to build the report.' : 'Map the two files first.');
    render();
    tell(null, null);
  }

  // One Worker, started as soon as a map is ready so its ~40 engine modules load while the user reads the map.
  function ensureWorker() {
    if (state.worker) return state.worker;
    let worker;
    try { worker = createWorker(rootModuleUrl(HERE + 'report-worker.js')); }
    catch (error) { return null; }
    worker.onmessage = (event) => {
      const m = event.data || {}, job = state.job;
      if (!job || m.id !== job.id) return;
      if (m.progress) { watch(job); if (job.id === state.run) status('Comparing… ' + m.progress + '.'); return; }
      clearTimeout(job.timer); state.job = null;
      if (m.error) job.reject(Object.assign(new Error(m.error), { code: m.code })); else job.resolve(m.report);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      worker.terminate(); if (state.worker === worker) state.worker = null;
      const job = state.job; state.job = null;
      if (job) clearTimeout(job.timer);
      job?.reject(Object.assign(new Error('WORKER_FAILED'), { fallback: true }));
    };
    state.worker = worker;
    return worker;
  }
  // N4: a Worker that dies without an error event (or hangs) sends nothing more; after silenceMs the job runs on the page.
  function watch(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      if (state.job !== job) return;
      state.job = null; state.worker?.terminate(); state.worker = null;
      job.reject(Object.assign(new Error('CIIFR_REPORT_WORKER_SILENT'), { fallback: true, silent: true }));
    }, silenceMs);
  }
  // Stop the running Worker job (its result would be of an old run): timer cleared, Worker stopped, promise rejected.
  function cancelJob() {
    const job = state.job;
    if (!job) return;
    state.job = null; clearTimeout(job.timer); state.worker?.terminate(); state.worker = null;
    job.reject(new Error('CIIFR_REPORT_SUPERSEDED'));
  }
  function inWorker(pair, run) {
    cancelJob();
    const worker = ensureWorker();
    if (!worker) return Promise.reject(Object.assign(new Error('WORKER_UNAVAILABLE'), { fallback: true }));
    return new Promise((resolve, reject) => {
      state.job = { id: run, resolve, reject, timer: null };
      watch(state.job);
      worker.postMessage({ id: run, map: pair.map,
        source: { bytes: pair.source.bytes, name: pair.source.name }, target: { bytes: pair.target.bytes, name: pair.target.name } });
    });
  }

  async function runReport() {
    const pair = mapApi.pair();
    if (!pair?.map) { status('Map the two files first.'); return; }
    const run = ++state.run;
    state.report = null; state.selected = null; render();
    tell(null, null);
    status('Comparing… starting.');
    const t0 = performance.now();
    let report, where = 'in the background';
    try {
      try { report = await inWorker(pair, run); }
      catch (error) {
        if (!error.fallback) throw error;
        if (run !== state.run) return; // superseded meanwhile: the newer run (or the map change) owns the screen
        where = error.silent ? 'on the page (the background worker stopped answering)' : 'on the page (no background worker)';
        status('Comparing… (on the page).');
        await new Promise((r) => setTimeout(r, 0));
        report = await (await engine()).buildCompareReport({ map: pair.map, source: pair.source, target: pair.target },
          { progress: (stage) => { if (run === state.run) status('Comparing… ' + stage + '.'); } });
      }
      await lib(); // CSV/JSON writers and the details view; a failed load must not leave the screen at "Comparing…"
    } catch (error) {
      if (run === state.run) { status('Report refused: ' + (error.message || String(error))); render(); }
      return;
    }
    if (run !== state.run) return;
    state.report = report; state.pair = pair;
    const ms = Math.round(performance.now() - t0);
    const compared = report.comparedPropertyCount ?? report.engine.comparedPropertyCount;
    status('Report ready (' + where + ', ' + ms + ' ms). ' + (compared ?? 'An unknown number of') + ' properties compared. Nothing was written.');
    render();
    tell(report, pair);
  }

  function cell(tr, text) { const td = document.createElement('td'); td.textContent = text ?? ''; tr.append(td); return td; }
  function render() {
    const report = state.report, body = $('[data-cr-rows]');
    body.replaceChildren();
    for (const b of area.querySelectorAll('[data-cr-download]')) b.disabled = !report;
    if (!report) { $('[data-cr-counts]').textContent = 'No report yet.'; $('[data-cr-shown]').textContent = '';
      $('[data-cr-details]').textContent = 'Select a row of the report.'; return; }
    const fileLimits = (report.limitations || []).filter((l) => / not compared for these files /.test(l));
    $('[data-cr-counts]').textContent = familySummary(report) + (fileLimits.length ? ' — ' + fileLimits.join(' ') : '');
    const family = $('[data-cr-family]').value, outcome = OUTCOME_FILTERS[$('[data-cr-outcome]').value] || OUTCOME_FILTERS.all;
    const find = $('[data-cr-find]').value.trim();
    const hasNode = (key) => new RegExp('(^|\\D)' + find + '(\\D|$)').test(String(key || ''));
    const rows = report.rows.filter((r) => (!family || r.family === family) && outcome(r) &&
      (!/^\d+$/.test(find) || hasNode(r.sourceKey) || hasNode(r.targetKey)));
    for (const row of rows.slice(0, ROW_LIMIT)) {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      if (state.selected === row) tr.className = 'selected';
      for (const v of [row.sourceKey, row.targetKey, row.mapStatus, row.family, row.property, row.sourceValue, row.targetValue, row.delta,
        row.outcome + (row.partial ? ' (partial)' : '')]) cell(tr, v);
      tr.addEventListener('click', () => select(row));
      tr.addEventListener('keydown', (event) => { if (['Enter', ' '].includes(event.key) && event.target === tr) { event.preventDefault(); select(row); } });
      body.append(tr);
    }
    $('[data-cr-shown]').textContent = 'Showing ' + Math.min(rows.length, ROW_LIMIT) + ' of ' + rows.length + ' row(s)' +
      (rows.length > ROW_LIMIT ? '; use Family, Show or Find node to narrow.' : '.') + ' "same" values are counted, not listed.';
    $('[data-cr-details]').textContent = details(state.selected);
  }
  function details(row) {
    if (!row) return 'Select a row of the report.';
    const L = state.lib, pair = state.pair, map = pair.map;
    const lines = [row.family + ' · ' + row.property + ' · ' + row.outcome,
      'SOURCE ' + (row.sourceKey || '—') + ' = ' + (row.sourceValue || '—'), 'TARGET ' + (row.targetKey || '—') + ' = ' + (row.targetValue || '—')];
    if (row.delta) lines.push('Δ ' + row.delta);
    if (row.partial) lines.push('Partial: the engine compares this property only in part (e.g. a raw code whose meaning is not mapped).');
    if (row.sourceWitness || row.targetWitness) lines.push('Witness: ' + [row.sourceWitness, row.targetWitness].filter(Boolean).join(' · '));
    const ends = (key) => (key || '').split(/->| rigid/).map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
    const nodes = row.sourceNode ? [['source', row.sourceNode]] : row.targetNode && !row.sourceKey ? [['target', row.targetNode]]
      : row.sourceKey ? ends(row.sourceKey).map((n) => ['source', n]) : ends(row.targetKey).map((n) => ['target', n]);
    for (const [side, n] of nodes) {
      const mapRow = map.nodes.find((r) => String(r[side]) === String(n));
      if (mapRow) lines.push('', pair.mapLib.selectedPairText(map, mapRow));
    }
    if (row.sourceElement || row.targetElement) {
      const block = (side, number) => (number ? L.elementRecordLines(pair[side].text, number).slice(0, 6) : []);
      const s = block('source', row.sourceElement), t = block('target', row.targetElement);
      if (s.length) lines.push('', 'SOURCE element ' + row.sourceElement + ', CII rows 1-6:', ...s);
      if (t.length) lines.push('', 'TARGET element ' + row.targetElement + ', CII rows 1-6:', ...t);
    }
    return lines.join('\n');
  }
  function select(row) { state.selected = row; render(); }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const baseName = () => state.report.map.source.name.replace(/\.[^.]*$/, '') + '__' + state.report.map.target.name.replace(/\.[^.]*$/, '');

  area.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.crRun !== undefined) await runReport();
    else if (button.dataset.crDownload === 'csv' && state.report) download(baseName() + '.report.csv', state.lib.reportCsvText(state.report), 'text/csv');
    else if (button.dataset.crDownload === 'json' && state.report) download(baseName() + '.report.json', state.lib.reportJsonText(state.report), 'application/json');
  });
  area.addEventListener('change', (event) => { if (event.target.matches('[data-cr-family],[data-cr-outcome]')) render(); });
  $('[data-cr-find]').addEventListener('input', () => { if (state.report) render(); });
  mapApi.onMapChange?.(stale);
  stale();
  return { getState: () => ({ mounted: true, rows: state.report?.rows.length ?? null, counts: state.report?.counts || null }),
    report: () => state.report, onReport: (listener) => { reportListeners.add(listener); } };
}
