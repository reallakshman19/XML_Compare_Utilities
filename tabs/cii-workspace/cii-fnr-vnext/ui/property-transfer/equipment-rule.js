/* CIIFR Compare & Transfer, equipment write (concept note Rev 4.12, §7.2, §13.9): the one rule that lets the record writer
 * write equipment fields although no CAESAR record names them. Read only, pure.
 *
 * Measured on every CAESAR-written equipment record in reach (1001-P: 4, in XCU as a fixture; AML-78-SYS_007: 2, 3DC):
 * value 1 is the node; values 2-7 hold numbers that look like load limits (all six non-zero in 5 of the 6 records; 1001-P's
 * record at node 110 holds 0, 8000, 0, 0, 0, 0); values 8-12 are 0/1 flags; values 13-34 are 0; no value after the node
 * equals a node number of its file. So the values after the node are written as values, labelled by place ("Equipment row r
 * field f"), never as node numbers.
 *
 * Fail closed: if a record holds, after its node, a whole number that is a node number, the measured pattern does not hold
 * for that record and none of its fields is written (EQUIPMENT_VALUE_LOOKS_LIKE_NODE). A TARGET record is checked against
 * TARGET's nodes (a TARGET node reference is never overwritten); a SOURCE record against SOURCE's and TARGET's nodes (a SOURCE
 * number is never copied unmapped, and every file this writes passes the rule again; review round 1, N1). 0 is never a node;
 * a 1 is exempt only at values 8-12, where the 0/1 flags were measured (review round 1, N2). */
import { nodeVectorRecords } from './aux-records.js';

export const EQUIPMENT_NODE_LIKE = 'EQUIPMENT_VALUE_LOOKS_LIKE_NODE';

/** Values 8-12 (indexes 6-10 of the values after the node) hold the measured 0/1 flags. */
export const FLAG_INDEXES = Object.freeze([6, 7, 8, 9, 10]);
const nodeLike = (v, i, nodes) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && !(v === 1 && FLAG_INDEXES.includes(i))
  && nodes.has(String(v));

/**
 * The nodes (as text) whose equipment record holds a node-like value.
 * input: read (readAuxRecords(text, 'EQUIPMNT')), nodes (a Set or Map of node numbers as text: TARGET's for a TARGET read,
 *        SOURCE's and TARGET's together for a SOURCE read).
 * output: Set of node text. A read that is not READ gives an empty set (its family is BLOCKED anyway).
 */
export function nodeLikeEquipmentNodes(read, nodes) {
  const out = new Set();
  if (!read || read.state !== 'READ') return out;
  for (const [node, list] of nodeVectorRecords(read)) {
    for (const entry of list) {
      if (entry.values.some((v, i) => nodeLike(v, i, nodes))) out.add(node);
    }
  }
  return out;
}
