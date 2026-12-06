/* CIIFR Compare & Transfer, U2 (concept note §10.5): the transfer screen. It writes a NEW TARGET copy only; SOURCE and
 * TARGET are never changed. The user picks families, may untick rows, and presses Write; the transfer (transfer.js: plan,
 * write through the CII Workspace writers, automatic proof §7.4) runs in a module Worker, or on the page if the browser
 * cannot start one or the Worker stops answering. The proof lines, the downloads and the "Not transferred" list follow. */
import { rootModuleUrl } from './map-view.js';
import { WORKER_SILENCE_MS } from './report-view.js';

const HERE = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/';
const SIF_AUTHORITY = 'ENGINEER_ATTESTED_SAME_ACTIVE_PIPING_CODE';
const ROW_LIMIT = 500;
// Plain words for the reasons transfer.js gives (§7.5); an engine code is shown as it is.
export const REASON_TEXT = Object.freeze({
  UNTICKED: 'unticked', RESTRAINT_GROUP_UNTICKED: 'another row of this restraint was unticked (a restraint is written whole)',
  NO_WRITER_FAMILY: 'this family is compared, not written, in this step', GEOMETRY_NEVER_WRITTEN: 'geometry is never written',
  ONLY_IN_TARGET_M4: 'removing what is only in TARGET comes in step M4', STRUCTURAL_M4: 'adds or removes a record (step M4)',
  HELD_PAIRING: 'the pairing was held', NOT_MAPPED: 'no pair in the map', OWNER_REVERSED_NOT_TICKED: 'element stored reversed: tick it to write',
  NO_TRANSFER_OPERATION: 'the engine offers no write for this row',
  TARGET_NODENAME_NONBLANK: 'TARGET already has a name here: tick "overwrite TARGET node names" to write it',
});
export const reasonText = (code) => (code ? String(code).split(', ').map((c) => REASON_TEXT[c] || c).join('; ') : '');

/** options (for embedders and tests): { workerSilenceMs, createWorker(url) }. reportApi: mountCiifrReport's result. */
export function mountCiifrTransfer(panel, mapApi, reportApi, options = {}) {
  const silenceMs = options.workerSilenceMs ?? WORKER_SILENCE_MS;
  const createWorker = options.createWorker || ((url) => new Worker(url, { type: 'module' }));
  const area = panel?.querySelector?.('[data-ct]');
  if (!area || !mapApi?.pair || !reportApi?.onReport) return { getState: () => ({ mounted: false }) };
  const $ = (s) => area.querySelector(s);
  const state = { report: null, pair: null, keys: [], ticks: new Map(), result: null, run: 0, worker: null, job: null, lib: null };
  const status = (text) => { $('[data-ct-status]').textContent = text; };
  const lib = async () => (state.lib ||= await import(rootModuleUrl(HERE + 'report-text.js')));

  async function onReport(report, pair) {
    state.run += 1; cancelJob();
    state.report = report; state.pair = report ? pair : null; state.result = null; state.ticks = new Map();
    if (report) {
      const L = await lib();
      if (state.report !== report) return;
      state.keys = L.transferRowKeys(report);
      // Every changed / only-in-SOURCE row of a writable family starts ticked, except a reversed element (§7.2: own tick).
      report.rows.forEach((row, i) => { if (L.transferTickable(row)) state.ticks.set(state.keys[i], !/^reversed/.test(row.mapStatus || '')); });
    }
    status(report ? 'Pick the families to write, untick any row, then press Write. SOURCE and TARGET are never changed.'
      : 'Build the compare report first.');
    render();
  }

  function families() { return [...area.querySelectorAll('[data-ct-family]')].filter((b) => b.checked).map((b) => b.value); }
  function picks() {
    const picked = new Set(families()), untick = [], tickReversed = [];
    state.report.rows.forEach((row, i) => {
      const key = state.keys[i];
      if (!state.ticks.has(key) || !picked.has(row.family)) return;
      const reversed = /^reversed/.test(row.mapStatus || '');
      if (!state.ticks.get(key)) untick.push(key); else if (reversed) tickReversed.push(key);
    });
    const out = { families: [...picked], untick, tickReversed };
    if ($('[data-ct-names]').checked) out.allowNodeNameOverwrite = true;
    const sCode = $('[data-ct-sif-source]').value.trim(), tCode = $('[data-ct-sif-target]').value.trim();
    if ($('[data-ct-sif]').checked) out.sifEngineeringContext = { authority: SIF_AUTHORITY, sourceCode: sCode, targetCode: tCode };
    return out;
  }

  function ensureWorker() {
    if (state.worker) return state.worker;
    let worker;
    try { worker = createWorker(rootModuleUrl(HERE + 'transfer-worker.js')); } catch (error) { return null; }
    worker.onmessage = (event) => {
      const m = event.data || {}, job = state.job;
      if (!job || m.id !== job.id) return;
      if (m.progress) { watch(job); if (job.id === state.run) status('Writing… ' + m.progress + '.'); return; }
      clearTimeout(job.timer); state.job = null;
      if (m.error) job.reject(Object.assign(new Error(m.error), { code: m.code })); else job.resolve(m.result);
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
  function watch(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      if (state.job !== job) return;
      state.job = null; state.worker?.terminate(); state.worker = null;
      job.reject(Object.assign(new Error('CIIFR_TRANSFER_WORKER_SILENT'), { fallback: true, silent: true }));
    }, silenceMs);
  }
  function cancelJob() {
    const job = state.job;
    if (!job) return;
    state.job = null; clearTimeout(job.timer); state.worker?.terminate(); state.worker = null;
    job.reject(new Error('CIIFR_TRANSFER_SUPERSEDED'));
  }
  // The Worker gets copies of the bytes (structured clone): the page's SOURCE and TARGET arrays are never handed over.
  function inWorker(pair, choice, run) {
    cancelJob();
    const worker = ensureWorker();
    if (!worker) return Promise.reject(Object.assign(new Error('WORKER_UNAVAILABLE'), { fallback: true }));
    return new Promise((resolve, reject) => {
      state.job = { id: run, resolve, reject, timer: null };
      watch(state.job);
      worker.postMessage({ id: run, map: pair.map, picks: choice,
        source: { bytes: pair.source.bytes, name: pair.source.name }, target: { bytes: pair.target.bytes, name: pair.target.name } });
    });
  }

  async function runWrite() {
    const pair = state.pair, report = state.report;
    if (!pair || !report) { status('Build the compare report first.'); return; }
    if (mapApi.pair()?.map !== pair.map) { status('The map changed: press Compare again first.'); return; }
    const run = ++state.run, choice = picks();
    state.result = null; render();
    status('Writing… starting.');
    const t0 = performance.now();
    let result, where = 'in the background';
    try {
      try { result = await inWorker(pair, choice, run); }
      catch (error) {
        if (!error.fallback) throw error;
        if (run !== state.run) return;
        where = error.silent ? 'on the page (the background worker stopped answering)' : 'on the page (no background worker)';
        status('Writing… (on the page).');
        await new Promise((r) => setTimeout(r, 0));
        const { runTransfer } = await import(rootModuleUrl(HERE + 'transfer.js'));
        result = await runTransfer({ map: pair.map, source: { bytes: pair.source.bytes, name: pair.source.name },
          target: { bytes: pair.target.bytes, name: pair.target.name } }, choice,
        { progress: (stage) => { if (run === state.run) status('Writing… ' + stage + '.'); } });
      }
    } catch (error) {
      if (run === state.run) { status('Transfer refused: ' + (error.message || String(error))); render(); }
      return;
    }
    if (run !== state.run) return;
    state.result = result;
    const ms = Math.round(performance.now() - t0);
    status(result.written
      ? (result.proof.ok ? 'Written and proved' : 'Written, but the proof FAILED (do not use this file)') + ' (' + where + ', ' + ms + ' ms).'
      : 'Nothing written: no ticked row can be written (' + (result.blockers || []).join(', ') + ').');
    render();
  }

  function cell(tr, text) { const td = document.createElement('td'); td.textContent = text ?? ''; tr.append(td); return td; }
  function render() {
    const report = state.report, picked = new Set(families());
    for (const b of area.querySelectorAll('[data-ct-family]')) {
      const n = report ? report.rows.filter((r, i) => r.family === b.value && state.ticks.has(state.keys[i])).length : 0;
      b.closest('label').querySelector('[data-ct-n]').textContent = String(n);
    }
    $('[data-ct-write]').disabled = !report || Boolean(state.job);
    const body = $('[data-ct-rows]');
    body.replaceChildren();
    let ticked = 0, unticked = 0, listed = 0;
    if (report) {
      report.rows.forEach((row, i) => {
        const key = state.keys[i];
        if (!state.ticks.has(key)) { if (row.outcome !== 'same') listed += 1; return; }
        if (!picked.has(row.family)) return;
        if (state.ticks.get(key)) ticked += 1; else unticked += 1;
        if (ticked + unticked > ROW_LIMIT) return;
        const tr = document.createElement('tr'), td = document.createElement('td'), box = document.createElement('input');
        box.type = 'checkbox'; box.checked = state.ticks.get(key); box.dataset.ctTick = key;
        box.setAttribute('aria-label', 'write ' + row.property + ' ' + (row.sourceKey || row.targetKey));
        td.append(box); tr.append(td);
        for (const v of [row.sourceKey, row.targetKey, row.mapStatus, row.family, row.property, row.sourceValue, row.targetValue]) cell(tr, v);
        body.append(tr);
      });
    }
    $('[data-ct-counts]').textContent = report ? 'Rows: ' + ticked + ' ticked · ' + unticked + ' unticked · ' + listed
      + ' other difference(s), not transferable (listed after writing)' : 'No report yet.';
    renderResult();
  }
  function renderResult() {
    const r = state.result, box = $('[data-ct-result]');
    box.hidden = !r;
    for (const b of area.querySelectorAll('[data-ct-download]')) b.disabled = !r || (!r.written && b.dataset.ctDownload !== 'list');
    if (!r) return;
    const lines = [];
    if (r.written) {
      const changes = r.audit.changes.length, bytes = r.proof.checks.find((c) => c.id === 'bytes');
      lines.push((r.proof.ok ? '✔ ' : '✘ ') + 'Written ' + r.fileName + ' · ' + changes + ' field(s)');
      for (const c of r.proof.checks) lines.push((c.ok ? '✔ ' : '✘ ') + c.text);
      if (!bytes) lines.push('✘ byte check missing');
    } else lines.push('Nothing written.');
    $('[data-ct-proof]').textContent = lines.join('\n');
    const notRows = r.rows.filter((x) => x.state === 'NOT_TRANSFERRED');
    $('[data-ct-not-n]').textContent = String(notRows.length);
    const body = $('[data-ct-not]');
    body.replaceChildren();
    for (const x of notRows.slice(0, ROW_LIMIT)) {
      const tr = document.createElement('tr');
      for (const v of [x.sourceKey, x.targetKey, x.family, x.property, x.sourceValue, x.targetValue, reasonText(x.reason)]) cell(tr, v);
      body.append(tr);
    }
  }
  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const stem = () => state.result.fileName.replace(/\.cii$/i, '');
  const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function notTransferredCsv() {
    const cols = ['family', 'property', 'sourceKey', 'targetKey', 'sourceValue', 'targetValue', 'outcome', 'reason'];
    return [cols.join(','), ...state.result.rows.filter((x) => x.state === 'NOT_TRANSFERRED').map((x) => cols.map((c) => csvCell(x[c])).join(','))].join('\r\n') + '\r\n';
  }

  area.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.ctWrite !== undefined) await runWrite();
    else if (!state.result) return;
    else if (button.dataset.ctDownload === 'cii' && state.result.written) download(state.result.fileName, state.result.bytes, 'application/octet-stream');
    else if (button.dataset.ctDownload === 'audit' && state.result.written) download(stem() + '.audit.json', JSON.stringify(state.result.audit, null, 1) + '\n', 'application/json');
    else if (button.dataset.ctDownload === 'map' && state.pair) download(stem() + '.map.json', state.pair.mapLib.nodeMapJsonText(state.pair.map), 'application/json');
    else if (button.dataset.ctDownload === 'list') download((state.result.fileName ? stem() : 'transfer') + '.not-transferred.csv', notTransferredCsv(), 'text/csv');
  });
  area.addEventListener('change', (event) => {
    const t = event.target;
    if (t.dataset.ctTick !== undefined) { state.ticks.set(t.dataset.ctTick, t.checked); state.result = null; render(); }
    else if (t.matches('[data-ct-family],[data-ct-names],[data-ct-sif]')) { state.result = null; render(); }
  });
  reportApi.onReport(onReport);
  onReport(null);
  return { getState: () => ({ mounted: true, ticked: [...state.ticks.values()].filter(Boolean).length, result: state.result }),
    result: () => state.result };
}
