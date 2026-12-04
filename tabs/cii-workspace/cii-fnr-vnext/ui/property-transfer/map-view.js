/* CIIFR Compare & Transfer, U0 (concept note §10.2-10.3): files, map settings, the map table,
 * the Selected pair text, map download/load and the public demo pair. Read only: never writes CII bytes.
 * The map logic is loaded from the repo-root tabs/ folder (as CIIFR_GEO does), never from served engine copies. */
export function rootModuleUrl(path, moduleUrl = import.meta.url) {
  const served = new URL(moduleUrl).pathname.includes('/docs/tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/');
  return new URL((served ? '../../../../../../' : '../../../../../') + path, moduleUrl).href;
}
const HERE = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/';
const ROW_LIMIT = 500;
const FILTERS = { all: () => true, mapped: (r) => ['same place', 'moved', 'anchor'].includes(r.status) && r.decidedBy !== 'UNTICKED',
  attention: (r) => !['same place', 'anchor'].includes(r.status) || r.decidedBy !== 'AUTO' || r.distance > 0.01 };

export function mountCiifrMap(panel) {
  const area = panel?.querySelector?.('[data-cm]');
  if (!area) return { getState: () => ({ mounted: false }) };
  const $ = (s) => area.querySelector(s);
  const docs = { source: null, target: null }, reads = { source: 0, target: 0 };
  const files = { source: null, target: null };   // bytes, name and text of each read file, for the report (M2)
  const listeners = new Set();
  let lastMap = null;
  const state = { map: null, picks: new Map(), unticks: new Set(), anchors: [], selected: null, lib: null, busy: 0 };
  const status = (text) => { $('[data-cm-status]').textContent = text; };
  const lib = async () => {
    if (!state.lib) {
      const [map, synth] = await Promise.all([import(rootModuleUrl(HERE + 'map.js')), import(rootModuleUrl(HERE + 'synthetic-pair.js'))]);
      state.lib = { ...map, ...synth };
    }
    return state.lib;
  };
  const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((v) => v.toString(16).padStart(2, '0')).join('');
  // True ISO-8859-1 (one char per byte, as node's 'latin1'); TextDecoder('latin1') would be windows-1252.
  const latin1 = (bytes) => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return text;
  };

  async function setDoc(side, name, bytes, request) {
    const L = await lib();
    const text = latin1(bytes);
    const doc = L.readCiiForMap({ text, name, sha256: await sha256(bytes), side: side.toUpperCase() });
    if (request !== reads[side]) return false;   // a newer file (or the demo) was chosen meanwhile
    docs[side] = doc;
    files[side] = { bytes, name, text };
    $('[data-cm-file-status="' + side + '"]').textContent = name + ' · v' + doc.version + ' · ' + doc.nodes + ' nodes · ' +
      doc.elements + ' elements · ' + doc.graph.components.length + ' piece(s) · sha ' + doc.sha256.slice(0, 12) + '…';
    return true;
  }
  function resetChoices() { state.busy++; state.map = null; state.picks.clear(); state.unticks.clear(); state.selected = null; render(); }
  function settings() {
    const value = (k) => $('[data-cm-setting="' + k + '"]').value.trim();
    return { samePlaceMm: value('samePlaceMm'), movedMm: value('movedMm'), clearGapMm: value('clearGapMm') };
  }
  function showSettings(s) {
    for (const k of ['samePlaceMm', 'movedMm', 'clearGapMm']) $('[data-cm-setting="' + k + '"]').value = String(s[k]);
  }
  const poses = () => (state.anchors.length ? [{ anchors: state.anchors }] : []);

  async function runMap() {
    if (!docs.source || !docs.target) { status('Load SOURCE and TARGET first.'); return; }
    const run = ++state.busy;
    status('Mapping…');
    await new Promise((r) => setTimeout(r, 0));
    try {
      const L = await lib();
      const t0 = performance.now();
      const map = L.mapCiiPair(docs.source, docs.target, settings(), { poses: poses(), picks: state.picks, unticks: [...state.unticks] });
      if (run !== state.busy) return;
      state.map = map;
      const ms = Math.round(performance.now() - t0);
      const poseText = map.settings.poses.map((p, i) => 'Pose ' + (i + 1) + ' (SOURCE piece ' + p.sourcePiece + ' → TARGET piece ' +
        p.targetPiece + ', ' + p.anchors.length + ' anchor(s)): largest anchor residual ' +
        Math.max(...p.anchorResiduals.map((r) => r.distance)).toFixed(3) + ' mm' +
        (p.status === 'ANCHOR_RESIDUAL_CONFLICT' ? ' - WARNING: the anchors do not fit one rigid move (over 1 mm); check them' : '') + '. ').join('');
      status(poseText + (map.anchorRequest ? 'Fewer than half of the SOURCE nodes are at the same place: the frames differ. Add anchors ' +
        '(1 anchor shifts; 3 or more give the rigid fit), then Map again. ' : 'Map ready. ') +
        (map.rejected.length ? map.rejected.length + ' choice(s) not applied: ' + map.rejected.map((r) => r.source).join(', ') + '. ' : '') + 'Mapped in ' + ms + ' ms. Nothing was written.');
    } catch (error) {
      if (run === state.busy) { state.map = null; status('Map refused: ' + (error.message || String(error))); }
    }
    render();
  }

  function cell(tr, text) { const td = document.createElement('td'); td.textContent = text; tr.append(td); return td; }
  const fmt = (v) => (Number.isFinite(v) ? v.toFixed(2) : '');
  function render() {
    const map = state.map, body = $('[data-cm-rows]');
    if (map !== lastMap) { lastMap = map; for (const listener of listeners) listener(); }
    body.replaceChildren();
    $('[data-cm-download]').disabled = !map;
    if (!map) { $('[data-cm-counts]').textContent = 'No map yet.'; $('[data-cm-details]').textContent = 'Select a row of the map.'; return; }
    const c = map.counts;
    $('[data-cm-counts]').textContent = 'same place ' + c.samePlace + ' · moved ' + c.moved + ' · your pick ' + c.yourPick +
      ' · element only ' + c.elementOnly + ' · only in SOURCE ' + c.onlyInSource + ' · only in TARGET ' + c.onlyInTarget +
      ' · anchor ' + c.anchor + ' · unticked ' + c.unticked + '  |  elements: mapped ' + c.elements.mapped + ' · reversed ' +
      c.elements.reversed + ' · split ' + c.elements.split + ' · merged ' + c.elements.merged + ' · ambiguous ' +
      c.elements.ambiguous + ' · not mapped ' + c.elements.notMapped;
    const filter = FILTERS[$('[data-cm-filter]').value] || FILTERS.all;
    const find = $('[data-cm-find]').value.trim();
    const rows = map.nodes.filter((r) => filter(r) && (!find || r.source === find || r.target === find));
    for (const row of rows.slice(0, ROW_LIMIT)) {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.dataset.cmSource = row.source || '';
      tr.dataset.cmTarget = row.target || '';
      if (state.selected === row) tr.className = 'selected';
      const tick = cell(tr, '');
      if (row.source && row.target && row.status !== 'anchor') {
        const box = document.createElement('input');
        box.type = 'checkbox'; box.checked = row.decidedBy !== 'UNTICKED';
        box.setAttribute('aria-label', 'Use pair ' + row.source + ' to ' + row.target);
        box.dataset.cmTick = row.source;
        tick.append(box);
      } else if (row.status === 'your pick') tick.textContent = '○';
      cell(tr, row.source || '—');
      const target = cell(tr, row.target || (row.status === 'your pick' ? '?' : '—'));
      if (row.status === 'your pick' || (row.decidedBy === 'USER' && row.status !== 'anchor') ||
          (row.decidedBy === 'UNTICKED' && row.candidates.length)) {
        const select = document.createElement('select');
        select.dataset.cmPick = row.source;
        select.setAttribute('aria-label', 'Pick the TARGET node for SOURCE ' + row.source);
        select.append(new Option(row.target ? 'clear my pick' : 'pick…', ''),
          ...row.candidates.map((x) => new Option(x.target + ' (' + fmt(x.distance) + ' mm)', x.target)));
        select.value = row.target || '';
        target.replaceChildren(select);
      }
      cell(tr, row.status + (row.decidedBy === 'USER' && row.status !== 'anchor' ? ' (picked)' : ''));
      [0, 1, 2].forEach((i) => cell(tr, fmt(row.residual?.[i])));
      cell(tr, fmt(row.distance));
      cell(tr, row.candidates.filter((x) => x.target !== row.target).map((x) => x.target + ' (' + fmt(x.distance) + ')').join(' · ') ||
        (row.onTargetElement ? 'on ' + row.onTargetElement + ' @ ' + fmt(row.stationMm) + ' mm' : '—'));
      tr.addEventListener('click', (event) => { if (!event.target.closest('input,select')) select(row); });
      tr.addEventListener('keydown', (event) => { if (['Enter', ' '].includes(event.key) && event.target === tr) { event.preventDefault(); select(row); } });
      body.append(tr);
    }
    $('[data-cm-shown]').textContent = 'Showing ' + Math.min(rows.length, ROW_LIMIT) + ' of ' + rows.length + ' row(s)' +
      (rows.length > ROW_LIMIT ? '; use Filter or Find node to narrow.' : '.');
    $('[data-cm-details]').textContent = state.lib.selectedPairText(map, state.selected);
    renderAnchors();
  }
  function select(row) { state.selected = row; render(); }
  function renderAnchors() {
    const list = $('[data-cm-anchor-list]');
    list.replaceChildren(...state.anchors.map((a, i) => {
      const li = document.createElement('li'), button = document.createElement('button');
      li.append(document.createTextNode('SOURCE ' + a.source + ' → TARGET ' + a.target + ' '));
      button.type = 'button'; button.textContent = '×'; button.dataset.cmAnchorRemove = String(i);
      button.setAttribute('aria-label', 'Remove anchor ' + a.source + ' to ' + a.target);
      li.append(button);
      return li;
    }));
  }
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  for (const side of ['source', 'target']) {
    $('[data-cm-file="' + side + '"]').addEventListener('change', async (event) => {
      const request = ++reads[side], file = event.target.files?.[0];
      docs[side] = null; files[side] = null; resetChoices();
      $('[data-cm-file-status="' + side + '"]').textContent = file ? 'Reading ' + file.name + '…' : 'No file loaded.';
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (request !== reads[side]) return;
        if (!(await setDoc(side, file.name, bytes, request))) return;
        status(docs.source && docs.target ? 'Both files read. Choose the settings and press Map.' : 'Load the other file.');
      } catch (error) {
        if (request === reads[side]) { docs[side] = null; $('[data-cm-file-status="' + side + '"]').textContent = 'Refused: ' + (error.message || String(error)); }
      }
    });
  }
  area.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.cmRun !== undefined) await runMap();
    else if (button.dataset.cmDemo !== undefined) {
      status('Loading the public demo pair (EF-05 + 8 known edits)…');
      try {
        const L = await lib();
        const demo = await (await fetch(rootModuleUrl(HERE + 'demo-pair.json'))).json();
        const source = new Uint8Array(await (await fetch(rootModuleUrl(demo.source))).arrayBuffer());
        const { text } = L.makeSyntheticPair(latin1(source), demo.edits);
        const target = Uint8Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);
        const rs = ++reads.source, rt = ++reads.target;
        resetChoices();
        const a = await setDoc('source', demo.sourceName, source, rs);
        const b = a && await setDoc('target', demo.targetName, target, rt);
        if (a && b) await runMap();
      } catch (error) { status('Demo pair failed: ' + (error.message || String(error))); }
    } else if (button.dataset.cmDownload !== undefined && state.map) {
      download(state.map.source.name.replace(/\.[^.]*$/, '') + '__' + state.map.target.name.replace(/\.[^.]*$/, '') + '.nodemap.json',
        state.lib.nodeMapJsonText(state.map));
    } else if (button.dataset.cmAnchorAdd !== undefined) {
      const s = $('[data-cm-anchor="source"]').value.trim(), t = $('[data-cm-anchor="target"]').value.trim();
      if (!/^\d+$/.test(s) || !/^\d+$/.test(t)) { status('An anchor needs a SOURCE node number and a TARGET node number.'); return; }
      state.anchors.push({ source: s, target: t }); renderAnchors();
      status(state.anchors.length + ' anchor(s). Press Map to use them.');
    } else if (button.dataset.cmAnchorRemove !== undefined) {
      state.anchors.splice(Number(button.dataset.cmAnchorRemove), 1); renderAnchors();
    }
  });
  area.addEventListener('change', async (event) => {
    const el = event.target;
    if (el.dataset.cmTick) {
      if (el.checked) state.unticks.delete(el.dataset.cmTick); else state.unticks.add(el.dataset.cmTick);
      await runMap();
    } else if (el.dataset.cmPick !== undefined) {
      if (el.value) state.picks.set(el.dataset.cmPick, el.value);
      else { state.picks.delete(el.dataset.cmPick); state.unticks.delete(el.dataset.cmPick); }
      await runMap();
    } else if (el.dataset.cmFilter !== undefined) render();
    else if (el.dataset.cmLoad !== undefined) {
      const file = el.files?.[0];
      if (!file || !docs.source || !docs.target) { status('Load SOURCE and TARGET, then the map file.'); return; }
      try {
        const L = await lib();
        const run = ++state.busy;
        const { map, changed, settingsChanged } = L.loadNodeMap(await file.text(), docs.source, docs.target);
        if (run !== state.busy) return;
        state.map = map; state.picks.clear(); state.unticks.clear(); state.selected = null;
        for (const r of map.nodes) {
          if (r.decidedBy === 'USER' && r.status !== 'anchor') state.picks.set(r.source, r.target);
          if (r.decidedBy === 'UNTICKED') state.unticks.add(r.source);
        }
        state.anchors = (map.settings.poses[0]?.anchors || []).map((a) => ({ ...a }));
        showSettings(map.settings);
        status('Map file loaded with its saved settings' + (settingsChanged ? ' (changed)' : '') + '. ' +
          (changed.length || map.rejected.length ? (changed.length + map.rejected.length) + ' saved choice(s) not applied: ' +
            [...changed, ...map.rejected].map((c) => c.source).join(', ') + '.' : 'Every saved choice applied.'));
        render();
      } catch (error) { status('Map file refused: ' + (error.message || String(error))); }
      el.value = '';
    }
  });
  $('[data-cm-find]').addEventListener('input', () => { if (state.map) render(); });
  status('Load SOURCE and TARGET CII (v11 or v14), or the public demo pair. Nothing is written.');
  return { getState: () => ({ mounted: true, counts: state.map?.counts || null, anchors: state.anchors.length }),
    map: () => state.map,
    // The map with the two files it was made from, for the report (M2); null until both are read and mapped.
    pair: () => (state.map && docs.source && docs.target && files.source && files.target ? { map: state.map, mapLib: state.lib,
      source: { ...files.source, doc: docs.source }, target: { ...files.target, doc: docs.target } } : null),
    onMapChange: (listener) => { listeners.add(listener); } };
}
