/* CIIFR Compare & Transfer, equipment write (concept note Rev 4.12, §7.2, §13.9): the one rule that lets the record writer
 * write equipment fields although no CAESAR record names them. Read only, pure.
 *
 * Measured on every CAESAR-written equipment record in reach (1001-P: 4, in XCU as a fixture; AML-78-SYS_007: 2, 3DC):
 * value 1 is the node; values 2-7 hold six non-zero numbers (they look like load limits); values 8-12 are 0/1 flags; values
 * 13-34 are 0; no value after the node equals a node number of its file. So the values after the node are written as values,
 * labelled by place ("Equipment row r field f"), never as node numbers.
 *
 * Fail closed: if a record holds, after its node, a whole number above 1 that is a node number of its own file, the measured
 * pattern does not hold for that record and none of its fields is written (EQUIPMENT_VALUE_LOOKS_LIKE_NODE). The check runs
 * on both sides: a SOURCE number may not be copied unmapped, and a TARGET node reference may not be overwritten. */
import { nodeVectorRecords } from './aux-records.js';

export const EQUIPMENT_NODE_LIKE = 'EQUIPMENT_VALUE_LOOKS_LIKE_NODE';

/**
 * The nodes (as text) whose equipment record holds a node-like value.
 * input: read (readAuxRecords(text, 'EQUIPMNT')), nodes (a Set or Map of the file's node numbers as text).
 * output: Set of node text. A read that is not READ gives an empty set (its family is BLOCKED anyway).
 */
export function nodeLikeEquipmentNodes(read, nodes) {
  const out = new Set();
  if (!read || read.state !== 'READ') return out;
  for (const [node, list] of nodeVectorRecords(read)) {
    for (const entry of list) {
      if (entry.values.some((v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 1 && nodes.has(String(v)))) out.add(node);
    }
  }
  return out;
}
