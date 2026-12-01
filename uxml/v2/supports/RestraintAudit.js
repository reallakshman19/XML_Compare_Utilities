// E5c (Owner 1 Dec 2026, "Yes, build A"): the restraint audit's records, as today's route writes them, on plain data.
// Today: 3D_Converters tabs/xml-cii-2019-standalone/xml-cii-active-restraint-journal.js (activeAuditNode,
// activeAuditSource, recordActiveRestraintWrite). The supports stage makes them only when asked (runSupportsStage
// restraintAudit: true); nothing here changes the XML. 3D_Converters puts them in its restraint audit journal, so the
// audit names the staged JSON item and rule behind each restraint the stage adds, as it does for today's route.
import { childText, childrenByName, elementsByName } from './PlainDom.js';

const FIELDS = ['Type', 'Stiffness', 'Gap', 'Friction', 'DirectionCosineX', 'DirectionCosineY', 'DirectionCosineZ'];
const copy = (value) => JSON.parse(JSON.stringify(value));

/** A new audit for one stage run: the staged JSON text (read on first use, as today) and the write events. */
export function createRestraintAudit(stagedJsonText) {
  return { stagedJsonText: String(stagedJsonText ?? ''), staged: undefined, events: [] };
}

/** The branches of `root` in document order, as today's getElementsByTagName('Branch') lists them. */
const branchesOf = (root) => [...(root.__el === 'Branch' ? [root] : []), ...elementsByName(root, 'Branch')];

/**
 * Today's activeAuditNode on plain data: the node's identity (branch, its place, number, name, reference, position) and
 * its restraints' seven written fields.
 */
export function auditNode(root, node) {
  const branches = branchesOf(root);
  const branch = branches.find((b) => childrenByName(b, 'Node').includes(node));
  return {
    target: {
      branch: branch ? childText(branch, 'Branchname') : '', branchOccurrenceIndex: branches.indexOf(branch),
      sourceNodeOrdinal: branch ? childrenByName(branch, 'Node').indexOf(node) : -1, nodeNumber: childText(node, 'NodeNumber'),
      nodeName: childText(node, 'NodeName'), componentRefNo: childText(node, 'ComponentRefNo'), position: childText(node, 'Position'),
    },
    restraints: childrenByName(node, 'Restraint').map((r) => Object.fromEntries(FIELDS.map((k) => [k, childText(r, k)]))),
  };
}

/** Today's activeAuditSource: the staged JSON item at a member's path (its NAME and attributes) and the rule's decision. */
export function auditSource(audit, member, decision) {
  const path = member?.path || member?.sourcePath || '';
  if (audit.staged === undefined) audit.staged = JSON.parse(audit.stagedJsonText || 'null');
  const tokens = String(path).match(/\$|\.[A-Za-z_][A-Za-z_0-9]*|\[\d+\]/g) || [];
  let original;
  if (tokens.join('') === path && tokens.shift() === '$') {
    original = tokens.reduce((object, key) => object?.[key[0] === '.' ? key.slice(1) : Number(key.slice(1, -1))], audit.staged);
  }
  return { path, name: original?.attributes?.NAME || original?.name || member?.name || '', fields: copy(original?.attributes || {}), decision };
}

/** Today's recordActiveRestraintWrite: one write event, with the node before and after the write. */
export function recordRestraintWrite(audit, before, root, node, details) {
  audit.events.push(copy({ ...details, before, after: auditNode(root, node) }));
}
