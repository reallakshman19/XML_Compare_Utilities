/* CIIFR Compare & Transfer, step M2: runs the compare report off the page's main thread (note G7).
 * Message in: { id, map, source: { bytes, name }, target: { bytes, name } }.
 * Messages out: { id, progress } while it runs, then { id, report } or { id, error, code }. Read only. */
import { buildCompareReport } from './report.js';

self.onmessage = async (event) => {
  const { id, map, source, target } = event.data || {};
  try {
    const report = await buildCompareReport({ map, source, target },
      { progress: (stage) => self.postMessage({ id, progress: stage }) });
    self.postMessage({ id, report });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error), code: error?.code || null });
  }
};
