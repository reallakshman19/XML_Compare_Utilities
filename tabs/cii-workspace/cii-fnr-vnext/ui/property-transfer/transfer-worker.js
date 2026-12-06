/* CIIFR Compare & Transfer, step M3a: runs the transfer (plan, write, proof) off the page's main thread.
 * Message in: { id, map, source: { bytes, name }, target: { bytes, name }, picks }.
 * Messages out: { id, progress } while it runs, then { id, result } (result.bytes transferred) or { id, error, code }.
 * SOURCE and TARGET bytes are never modified: the new TARGET is a new array. */
import { runTransfer } from './transfer.js';

self.onmessage = async (event) => {
  const { id, map, source, target, picks } = event.data || {};
  try {
    const result = await runTransfer({ map, source, target }, picks,
      { progress: (stage) => self.postMessage({ id, progress: stage }) });
    self.postMessage({ id, result }, result.bytes ? [result.bytes.buffer] : []);
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error), code: error?.code || null });
  }
};
