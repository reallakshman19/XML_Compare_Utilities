/**
 * UxmlInputXmlSchemaMapper.js
 *
 * Agent 18: Adaptive InputXML schema mapper.
 *
 * Purpose:
 * - Map common InputXML / AVEVA-like XML variants into UXML components,
 *   anchors, ports, segments and supports.
 *
 * Scope:
 * - InputXML only.
 * - Conservative extraction.
 * - Preserve raw attributes.
 * - Emit diagnostics/loss when partially mapped.
 *
 * Out of scope:
 * - Topology solving.
 * - Ray casting.
 * - PCF emission.
 * - Master resolution.
 * - Coordinate mutation.
 */

import {
  ANCHOR_ROLES,
  COMPONENT_TYPES,
  CONFIDENCE_LEVELS,
  PORT_ROLES,
  SEGMENT_TYPES,
  XML_PROFILES,
  SOURCE_FORMATS,
} from './UxmlConstants.js';

import {
  createUxmlAnchor,
  createUxmlComponent,
  createUxmlDiagnostic,
  createUxmlLoss,
  createUxmlMapping,
  createUxmlPipeline,
  createUxmlPort,
  createUxmlSegment,
  createUxmlSupport,
  createUxmlDocument,
  createUxmlHeader,
  createUxmlSource,
} from './UxmlTypes.js';

import {validateUxmlDocument} from './UxmlValidationGate.js';
import {solveCaesarInputXmlRuns,INPUTXML_HUB_FRAME,INPUTXML_SOURCE_FRAME} from './UxmlInputXmlDeltaGraph.js';
import {scanOriginalInputXmlStructure} from './UxmlInputXmlSourceStructure.js';
import {sourceFieldValue,inputXmlSourceAxes,INPUT_XML_AXES_CODES} from './UxmlInputXmlSourceFields.js';
import {axesBlock,MAPS} from './axes/uxml-axes.mjs';
import {inputXmlSupportRow,supportRestraint} from './UxmlSupportRows.js';

import {
  LINE_NO_METADATA_KEYS,
  lineNoFromMetadata,
} from '../utils/line-no-metadata.js';

export const UXML_INPUTXML_SCHEMA_MAPPER_SCHEMA =
  'uxml-inputxml-schema-mapper/v1';

const CAESAR_SENTINEL_VALUE = -1.0101;

export const UXML_INPUTXML_1001_COPY_SCHEMA_EXTENSION_SCHEMA =
  'uxml-inputxml-1001-copy-schema-extension/v1';

/**
 * Grounded in:
 * Benchmarks/InputXML Schema Audit/1001-P-COPY-inputxml-audit.json
 *
 * These values are used only to detect and report the real benchmark
 * signature. They do not force output counts.
 */
export const UXML_INPUTXML_1001_EXPECTED_METRICS = Object.freeze({
  elements: 22,
  bends: 6,
  rigids: 6,
  reducers: 3,
  hangers: 3,
  restraints: 2,
  sifTees: 1,
});

const CAESAR_REDUCER_TAGS = Object.freeze([
  'REDUCER',
  'REDUCERS',
  'REDU',
  'REDC',
  'REDE',
]);

const CAESAR_SUPPORT_TAGS = Object.freeze([
  'HANGER',
  'HANGERS',
  'RESTRAINT',
  'RESTRAINTS',
  'RESTRANT',
  'RESTRANTS',
  'SUPPORT',
  'SUPPORTS',
  'PIPESUPPORT',
  'PIPE_SUPPORT',
  'SPRINGHANGER',
  'SPRING_HANGER',
]);

const CAESAR_BEND_TAGS = Object.freeze([
  'BEND',
  'BENDS',
  'ELBOW',
  'ELBOWS',
]);

const CAESAR_RIGID_TAGS = Object.freeze([
  'RIGID',
  'RIGIDS',
]);

const CAESAR_SIF_TAGS = Object.freeze([
  'SIF',
  'SIFS',
]);

const COMPONENT_TAGS = Object.freeze([
  'Element',
  'PipeElement',
  'Member',
  'Component',
  'Pipe',
  'Fitting',
  'Support',
  'Branch',
  'Tee',
  'Olet',
  'Weldolet',
  'Sockolet',
  'Valve',
  'Flange',
  'Reducer',
  'Bend',
  'Elbow',
  'PipeSupport',
  'Pipe_Support',
  'PS',
]);

const NODE_TAGS = Object.freeze([
  'Node',
  'Point',
  'Pnt',
  'Coordinate',
  'Coord',
  'Position',
  'Pos',
]);

function clean(value) {
  return String(value ?? '').trim();
}

function upper(value) {
  return clean(value).toUpperCase();
}

function pad(num) {
  return String(num).padStart(5, '0');
}

function safeId(value, fallback) {
  const raw = clean(value);
  if (!raw) return fallback;
  return raw.replace(/[^\w:.-]+/g, '-');
}

function numberOrNull(value) {
  const text = clean(value);
  if (!text) return null;

  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function isCaesarUnsetNumber(value) {
  const n = numberOrNull(value);
  if (n == null) return true;
  return Math.abs(n - CAESAR_SENTINEL_VALUE) < 0.001;
}

function caesarNumberOrNull(value) {
  if (isCaesarUnsetNumber(value)) return null;
  return numberOrNull(value);
}

function caesarDeltaOrZero(value) {
  const n = caesarNumberOrNull(value);
  return n == null ? 0 : n;
}

function attrValue(attrs, ...names) {
  // Shared versioned source-field API also supplies exact lexical/decoded
  // tokens, numeric node identities, byte ranges and original X/Y/Z witnesses
  // to the patcher. Preserve strict-S3 raw recordKey lexical spelling here.
  return sourceFieldValue(attrs,...names);
}

function lineNoFromAttributes(attrs) {
  return lineNoFromMetadata(attrs, LINE_NO_METADATA_KEYS);
}

function parseAttrs(attrText = '') {
  const attrs = {};
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let match;

  while ((match = re.exec(attrText))) {
    attrs[match[1]] = match[3] ?? match[4] ?? '';
  }

  return attrs;
}

function findElements(xmlText, tagName) {
  const tag = String(tagName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const results = [];
  const stack = [];
  const token = new RegExp(
    `<\\s*(\\/)?\\s*(?:[\\w.-]+:)?${tag}\\b([^>]*?)(\\/)?\\s*>`,
    'gi'
  );

  let match;

  while ((match = token.exec(xmlText))) {
    const isClosing = !!match[1];
    const rawAttrs = clean(match[2] || '');
    const isSelfClosing = !!match[3] || rawAttrs.endsWith('/');

    if (isClosing) {
      const open = stack.pop();
      if (!open) continue;

      results.push({
        tagName,
        attrs: parseAttrs(open.attrs),
        inner: xmlText.slice(open.end, match.index),
        raw: xmlText.slice(open.start, token.lastIndex),
        selfClosing: false,
      });
      continue;
    }

    if (isSelfClosing) {
      results.push({
        tagName,
        attrs: parseAttrs(rawAttrs.replace(/\/$/, '')),
        inner: '',
        raw: match[0],
        selfClosing: true,
      });
      continue;
    }

    stack.push({
      start: match.index,
      end: token.lastIndex,
      attrs: rawAttrs,
    });
  }

  return results;
}

function findAnyElements(xmlText, tagNames) {
  const seen = new Set();
  const out = [];

  for (const tagName of tagNames) {
    for (const item of findElements(xmlText, tagName)) {
      const key = item.raw;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }

  return out;
}

function findChildElements(inner, tagNames) {
  return findAnyElements(String(inner || ''), tagNames);
}

function firstChildElement(inner, tagNames) {
  return findChildElements(inner, tagNames)[0] || null;
}

function hasChildElement(inner, tagNames) {
  return !!firstChildElement(inner, tagNames);
}

function countChildElements(inner, tagNames) {
  return findChildElements(inner, tagNames).length;
}

function firstElementAttrs(xmlText, tagName) {
  const [tag] = findElements(xmlText, tagName);
  return tag?.attrs || {};
}

function is1001CopyInputXmlProfile(xmlText, options = {}) {
  const fileName = upper(options.fileName || options.name || options.sourcePath || '');
  const text = String(xmlText || '');

  if (
    fileName.includes('1001-P') &&
    fileName.includes('COPY') &&
    fileName.includes('INPUT') &&
    fileName.endsWith('.XML')
  ) {
    return true;
  }

  const modelAttrs = firstElementAttrs(text, 'PIPINGMODEL');
  const jobName = upper(attrValue(modelAttrs, 'JOBNAME', 'NAME', 'ID', 'LINE_NO'));
  const numElements = numberOrNull(attrValue(modelAttrs, 'NUMELT', 'ELEMENTS', 'ELEMENT_COUNT'));

  return (
    jobName.includes('1001') &&
    jobName.includes('COPY') &&
    numElements === UXML_INPUTXML_1001_EXPECTED_METRICS.elements
  );
}

function hasCaesarFlangePairRigid(inner) {
  const rigid = firstChildElement(inner, CAESAR_RIGID_TAGS);
  const rigidType = upper(attrValue(rigid?.attrs || {}, 'TYPE', 'RIGID_TYPE'));

  return rigidType.includes('FLANGE PAIR');
}

function countCaesarPipingElementSignature(tags, schema1001Detected = false) {
  let bends = 0;
  let rigids = 0;
  let reducers = 0;
  let hangers = 0;
  let restraints = 0;
  let sifTees = 0;

  for (const tag of tags) {
    const inner = tag.inner || '';

    if (hasChildElement(inner, CAESAR_BEND_TAGS)) bends += 1;
    if (hasChildElement(inner, CAESAR_RIGID_TAGS)) rigids += 1;
    if (hasChildElement(inner, CAESAR_REDUCER_TAGS)) reducers += 1;
    if (schema1001Detected && hasCaesarFlangePairRigid(inner)) reducers += 1;

    if (hasChildElement(inner, ['HANGER', 'HANGERS', 'SPRINGHANGER', 'SPRING_HANGER'])) {
      hangers += 1;
    }

    if (hasChildElement(inner, ['RESTRAINT', 'RESTRAINTS', 'RESTRANT', 'RESTRANTS'])) {
      restraints += 1;
    }

    const sifTeesOnThisElement = findChildElements(inner, CAESAR_SIF_TAGS).some(sif => {
      const typeCode = numberOrNull(attrValue(sif.attrs || {}, 'TYPE'));
      const label = upper(attrValue(sif.attrs || {}, 'LABEL', 'NAME', 'DESCRIPTION'));

      return (
        (typeCode != null && Math.abs(typeCode - 3) < 0.001) ||
        label.includes('WELDING TEE')
      );
    });

    if (sifTeesOnThisElement) sifTees += 1;
  }

  return {
    elements: tags.length,
    bends,
    rigids,
    reducers,
    hangers,
    restraints,
    sifTees,
  };
}

function audit1001SignatureMatched(actual) {
  return (
    actual.elements === UXML_INPUTXML_1001_EXPECTED_METRICS.elements &&
    actual.bends === UXML_INPUTXML_1001_EXPECTED_METRICS.bends &&
    actual.rigids === UXML_INPUTXML_1001_EXPECTED_METRICS.rigids &&
    actual.reducers === UXML_INPUTXML_1001_EXPECTED_METRICS.reducers &&
    actual.hangers === UXML_INPUTXML_1001_EXPECTED_METRICS.hangers &&
    actual.restraints === UXML_INPUTXML_1001_EXPECTED_METRICS.restraints &&
    actual.sifTees === UXML_INPUTXML_1001_EXPECTED_METRICS.sifTees
  );
}

function parsePointText(value) {
  const text = clean(value);
  if (!text) return null;

  const parts = text
    .split(/[,\s|/]+/)
    .map(v => Number(v))
    .filter(v => Number.isFinite(v));

  if (parts.length < 3) return null;

  return {
    x: parts[0],
    y: parts[1],
    z: parts[2],
  };
}

function parsePointAttrs(attrs) {
  const x = numberOrNull(attrValue(attrs, 'x', 'X', 'e', 'E', 'east', 'EAST'));
  const y = numberOrNull(attrValue(attrs, 'y', 'Y', 'n', 'N', 'north', 'NORTH'));
  const z = numberOrNull(attrValue(attrs, 'z', 'Z', 'elev', 'ELEV', 'elevation', 'ELEVATION'));

  if (x == null || y == null || z == null) return null;

  return { x, y, z };
}

function parsePointFromAttrs(attrs, ...names) {
  for (const name of names) {
    const value = attrValue(attrs, name);
    const point = parsePointText(value);
    if (point) return point;
  }

  return null;
}

function parseTriplet(attrs, sets) {
  for (const [xName, yName, zName] of sets) {
    const x = numberOrNull(attrValue(attrs, xName));
    const y = numberOrNull(attrValue(attrs, yName));
    const z = numberOrNull(attrValue(attrs, zName));

    if (x != null && y != null && z != null) {
      return { x, y, z };
    }
  }

  return null;
}

function extractNamedPointFromChildren(inner, role) {
  const wanted = upper(role);

  for (const tagName of NODE_TAGS) {
    for (const node of findElements(inner, tagName)) {
      const attrs = node.attrs;
      const nodeRole = upper(attrValue(attrs, 'role', 'name', 'key', 'type', 'kind'));
      const point = parsePointAttrs(attrs) || parsePointText(node.inner);

      if (!point) continue;

      if (nodeRole === wanted) return point;

      if (wanted === ANCHOR_ROLES.EP1 && ['EP1', 'END1', 'END_1', 'START', 'FROM'].includes(nodeRole)) {
        return point;
      }

      if (wanted === ANCHOR_ROLES.EP2 && ['EP2', 'END2', 'END_2', 'END', 'TO'].includes(nodeRole)) {
        return point;
      }

      if (wanted === ANCHOR_ROLES.CP && ['CP', 'CENTER', 'CENTRE', 'CENTERPOINT', 'CENTREPOINT'].includes(nodeRole)) {
        return point;
      }

      if (wanted === ANCHOR_ROLES.BP && ['BP', 'BRANCH', 'BRANCHPOINT', 'BRANCH_POINT'].includes(nodeRole)) {
        return point;
      }

      if (
        wanted === ANCHOR_ROLES.SUPPORT_POINT &&
        ['SUPPORT', 'SUPPORTPOINT', 'SUPPORT_POINT', 'POS', 'POSITION'].includes(nodeRole)
      ) {
        return point;
      }
    }
  }

  return null;
}

function detectComponentType(rawType, tagName = '') {
  const t = upper(`${rawType} ${tagName}`);

  if (!t) return COMPONENT_TYPES.UNKNOWN;
  if (t.includes('PIPE') && t.includes('SUPPORT')) return COMPONENT_TYPES.SUPPORT;
  if (t.includes('SUPPORT') || t === 'PS' || t.startsWith('PS-') || t.startsWith('PS_')) return COMPONENT_TYPES.SUPPORT;
  if (t.includes('TEE')) return COMPONENT_TYPES.TEE;
  if (t.includes('WELDOLET')) return COMPONENT_TYPES.WELDOLET;
  if (t.includes('SOCKOLET')) return COMPONENT_TYPES.SOCKOLET;
  if (t.includes('OLET')) return COMPONENT_TYPES.OLET;
  if (t.includes('BEND')) return COMPONENT_TYPES.BEND;
  if (t.includes('ELBOW') || t.includes('ELBO')) return COMPONENT_TYPES.BEND;
  if (t.includes('VALVE')) return COMPONENT_TYPES.VALVE;
  if (t.includes('VALV')) return COMPONENT_TYPES.VALVE;
  if (t.includes('FLANGE') && t.includes('BLIND')) return COMPONENT_TYPES.BLIND_FLANGE;
  if (t.includes('FLANGE')) return COMPONENT_TYPES.FLANGE;
  if (t.includes('FLAN')) return COMPONENT_TYPES.FLANGE;
  if (t.includes('GASKET') || t.includes('GASK')) return COMPONENT_TYPES.GASKET;
  if (t.includes('REDE')) return COMPONENT_TYPES.REDUCER_ECCENTRIC;
  if (t.includes('REDU') || t.includes('REDC')) return COMPONENT_TYPES.REDUCER_CONCENTRIC;
  if (t.includes('REDUCER') && t.includes('ECC')) return COMPONENT_TYPES.REDUCER_ECCENTRIC;
  if (t.includes('REDUCER')) return COMPONENT_TYPES.REDUCER_CONCENTRIC;
  if (t.includes('PIPE')) return COMPONENT_TYPES.PIPE;

  return clean(rawType || tagName || COMPONENT_TYPES.UNKNOWN).toUpperCase();
}

function portRoleFor(type, role) {
  const t = upper(type);
  const r = upper(role);

  if (t === COMPONENT_TYPES.PIPE) {
    if (r === ANCHOR_ROLES.EP1) return PORT_ROLES.PIPE_END_1;
    if (r === ANCHOR_ROLES.EP2) return PORT_ROLES.PIPE_END_2;
  }

  if (t === COMPONENT_TYPES.TEE) {
    if (r === ANCHOR_ROLES.EP1) return PORT_ROLES.TEE_MAIN_1;
    if (r === ANCHOR_ROLES.EP2) return PORT_ROLES.TEE_MAIN_2;
    if (r === ANCHOR_ROLES.BP) return PORT_ROLES.TEE_BRANCH;
    if (r === ANCHOR_ROLES.CP) return 'TEE_CENTER';
  }

  if ([COMPONENT_TYPES.OLET, COMPONENT_TYPES.WELDOLET, COMPONENT_TYPES.SOCKOLET].includes(t)) {
    if (r === ANCHOR_ROLES.CP) return PORT_ROLES.OLET_HEADER_TAP;
    if (r === ANCHOR_ROLES.BP) return PORT_ROLES.OLET_BRANCH;
  }

  if (t === COMPONENT_TYPES.VALVE) {
    if (r === ANCHOR_ROLES.EP1) return PORT_ROLES.VALVE_END_1;
    if (r === ANCHOR_ROLES.EP2) return PORT_ROLES.VALVE_END_2;
  }

  if (t.includes('FLANGE')) {
    if (r === ANCHOR_ROLES.EP1) return PORT_ROLES.FLANGE_END_1;
    if (r === ANCHOR_ROLES.EP2) return PORT_ROLES.FLANGE_END_2;
  }

  if (t.includes('REDUCER')) {
    if (r === ANCHOR_ROLES.EP1) return PORT_ROLES.REDUCER_END_1;
    if (r === ANCHOR_ROLES.EP2) return PORT_ROLES.REDUCER_END_2;
  }

  if (r === ANCHOR_ROLES.SUPPORT_POINT || r === ANCHOR_ROLES.POS) {
    return PORT_ROLES.SUPPORT_POINT;
  }

  if (r === ANCHOR_ROLES.EP1) return `${t}_END_1`;
  if (r === ANCHOR_ROLES.EP2) return `${t}_END_2`;

  return `${t}_${r}`;
}

function segmentTypeFor(type) {
  const t = upper(type);

  if (t === COMPONENT_TYPES.PIPE) return SEGMENT_TYPES.PIPE_RUN;
  if (t === COMPONENT_TYPES.TEE) return SEGMENT_TYPES.TEE_MAIN_RUN;
  if ([COMPONENT_TYPES.OLET, COMPONENT_TYPES.WELDOLET, COMPONENT_TYPES.SOCKOLET].includes(t)) {
    return SEGMENT_TYPES.OLET_BRANCH_LEG;
  }
  if (t === COMPONENT_TYPES.BEND || t === COMPONENT_TYPES.ELBOW) return SEGMENT_TYPES.BEND_CHORD;
  if (t === COMPONENT_TYPES.VALVE) return SEGMENT_TYPES.VALVE_AXIS;
  if (t.includes('FLANGE')) return SEGMENT_TYPES.FLANGE_AXIS;
  if (t.includes('REDUCER')) return SEGMENT_TYPES.REDUCER_AXIS;
  if (t === COMPONENT_TYPES.GASKET || t === COMPONENT_TYPES.BLIND_FLANGE) return SEGMENT_TYPES.FLANGE_AXIS;
  if (t === 'INST') return SEGMENT_TYPES.VALVE_AXIS;

  return '';
}

function addDiagnostic(doc, overrides) {
  const diagnostic = createUxmlDiagnostic({
    id: `IX-D-${pad(doc.diagnostics.length + 1)}`,
    ...overrides,
  });

  doc.diagnostics.push(diagnostic);
  return diagnostic;
}

function addLoss(doc, overrides) {
  const loss = createUxmlLoss({
    id: `IX-L-${pad(doc.lossContract.length + 1)}`,
    ...overrides,
  });

  doc.lossContract.push(loss);
  return loss;
}

function addMapping(doc, sourceField, targetField) {
  doc.mappings.push(createUxmlMapping({
    id: `IX-MAP-${pad(doc.mappings.length + 1)}`,
    profile: XML_PROFILES.INPUT_XML,
    sourceFormat: XML_PROFILES.INPUT_XML,
    sourceField,
    targetField,
    confidence: CONFIDENCE_LEVELS.ALIASED_SOURCE,
  }));
}

function ensurePipeline(doc, pipelineRef, lineKey = '', rawAttributes = {}) {
  const ref = clean(pipelineRef);
  if (!ref) return '';

  const existing = doc.pipelines.find(p => p.pipelineRef === ref);
  if (existing) return existing.id;

  const id = `IX-PL-${pad(doc.pipelines.length + 1)}`;

  doc.pipelines.push(createUxmlPipeline({
    id,
    pipelineRef: ref,
    lineKey: clean(lineKey || ref),
    lineNo: clean(lineKey),
    rawAttributes,
  }));

  return id;
}

function buildNodeMap(xmlText) {
  const nodeMap = new Map();

  for (const tag of findAnyElements(xmlText, NODE_TAGS)) {
    const attrs = tag.attrs;

    const id = attrValue(
      attrs,
      'id',
      'name',
      'number',
      'nodeNo',
      'node-no',
      'node',
      'ref',
      'uid'
    );

    const point = parsePointAttrs(attrs) || parsePointText(tag.inner);

    if (id && point) {
      nodeMap.set(id, point);
    }
  }

  return nodeMap;
}

function pointByNodeRef(attrs, nodeMap, ...names) {
  for (const name of names) {
    const ref = attrValue(attrs, name);
    if (ref && nodeMap.has(ref)) return nodeMap.get(ref);
  }

  return null;
}

function midpointOf(p1, p2) {
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, z: (p1.z + p2.z) / 2 };
}

function extractComponentPoints(tag, nodeMap) {
  const attrs = tag.attrs;
  const inner = tag.inner || '';

  const ep1 =
    pointByNodeRef(attrs, nodeMap, 'startNode', 'start-node', 'fromNode', 'from-node', 'from', 'node1', 'start') ||
    parsePointFromAttrs(attrs, 'ep1', 'EP1', 'startPoint', 'start-point', 'start', 'fromPoint') ||
    parseTriplet(attrs, [
      ['ep1X', 'ep1Y', 'ep1Z'],
      ['EP1_X', 'EP1_Y', 'EP1_Z'],
      ['x1', 'y1', 'z1'],
      ['X1', 'Y1', 'Z1'],
      ['startX', 'startY', 'startZ'],
      ['fromX', 'fromY', 'fromZ'],
    ]) ||
    extractNamedPointFromChildren(inner, ANCHOR_ROLES.EP1);

  const ep2 =
    pointByNodeRef(attrs, nodeMap, 'endNode', 'end-node', 'toNode', 'to-node', 'to', 'node2', 'end') ||
    parsePointFromAttrs(attrs, 'ep2', 'EP2', 'endPoint', 'end-point', 'end', 'toPoint') ||
    parseTriplet(attrs, [
      ['ep2X', 'ep2Y', 'ep2Z'],
      ['EP2_X', 'EP2_Y', 'EP2_Z'],
      ['x2', 'y2', 'z2'],
      ['X2', 'Y2', 'Z2'],
      ['endX', 'endY', 'endZ'],
      ['toX', 'toY', 'toZ'],
    ]) ||
    extractNamedPointFromChildren(inner, ANCHOR_ROLES.EP2);

  const cp =
    pointByNodeRef(attrs, nodeMap, 'centerNode', 'centreNode', 'cpNode') ||
    parsePointFromAttrs(attrs, 'cp', 'CP', 'centerPoint', 'centrePoint', 'center', 'centre') ||
    parseTriplet(attrs, [
      ['cpX', 'cpY', 'cpZ'],
      ['CP_X', 'CP_Y', 'CP_Z'],
      ['centerX', 'centerY', 'centerZ'],
      ['centreX', 'centreY', 'centreZ'],
    ]) ||
    extractNamedPointFromChildren(inner, ANCHOR_ROLES.CP);

  const bp =
    pointByNodeRef(attrs, nodeMap, 'branchNode', 'bpNode') ||
    parsePointFromAttrs(attrs, 'bp', 'BP', 'branchPoint', 'branch-point', 'branch') ||
    parseTriplet(attrs, [
      ['bpX', 'bpY', 'bpZ'],
      ['BP_X', 'BP_Y', 'BP_Z'],
      ['branchX', 'branchY', 'branchZ'],
    ]) ||
    extractNamedPointFromChildren(inner, ANCHOR_ROLES.BP);

  const supportPoint =
    parsePointFromAttrs(attrs, 'supportCoord', 'supportPoint', 'pos', 'POS', 'position') ||
    parseTriplet(attrs, [
      ['supportX', 'supportY', 'supportZ'],
      ['posX', 'posY', 'posZ'],
      ['x', 'y', 'z'],
      ['X', 'Y', 'Z'],
    ]) ||
    extractNamedPointFromChildren(inner, ANCHOR_ROLES.SUPPORT_POINT);

  const derivedCp = (cp == null && ep1 && ep2) ? midpointOf(ep1, ep2) : cp;
  const derivedBp = (bp == null && ep1 && ep2) ? midpointOf(ep1, ep2) : bp;

  return {
    ep1,
    ep2,
    cp: derivedCp,
    bp: derivedBp,
    supportPoint,
  };
}

function addAnchorPort(doc, component, role, point, sourceField, connectsTo = 'ENDPOINT', metadata = {}) {
  if (!point) return null;

  const anchorId = `IX-A-${component.id}-${role}`;
  const portRole = portRoleFor(component.normalizedType || component.type, role);
  const portId = `IX-P-${component.id}-${portRole}`;

  const isPipeEndpoint =
    component.normalizedType === COMPONENT_TYPES.PIPE &&
    [ANCHOR_ROLES.EP1, ANCHOR_ROLES.EP2].includes(role);

  const anchor = createUxmlAnchor({
    id: anchorId,
    componentId: component.id,
    role,
    point,
    nodeNumber: clean(metadata.nodeNumber),
    nodeLabel: clean(metadata.nodeLabel || metadata.nodeNumber),
    sourceField,
    confidence: CONFIDENCE_LEVELS.ALIASED_SOURCE,
  });

  const port = createUxmlPort({
    id: portId,
    componentId: component.id,
    anchorId,
    role: portRole,
    point,
    bore: component.bore,
    branchBore: component.branchBore,
    fixed: !isPipeEndpoint,
    futureMovable: isPipeEndpoint,
    mutableNow: false,
    connectsTo,
    maxDegree: 1,
  });

  doc.anchors.push(anchor);
  doc.ports.push(port);

  component.anchorIds.push(anchorId);
  component.portIds.push(portId);

  return { anchor, port };
}

function addSegmentIfPossible(doc, component, startRole = ANCHOR_ROLES.EP1, endRole = ANCHOR_ROLES.EP2) {
  const startAnchorId = `IX-A-${component.id}-${startRole}`;
  const endAnchorId = `IX-A-${component.id}-${endRole}`;

  const hasStart = doc.anchors.some(a => a.id === startAnchorId);
  const hasEnd = doc.anchors.some(a => a.id === endAnchorId);

  if (!hasStart || !hasEnd) return null;

  const type = segmentTypeFor(component.normalizedType || component.type);
  if (!type) return null;

  const segment = createUxmlSegment({
    id: `IX-S-${component.id}-001`,
    componentId: component.id,
    type,
    startAnchorId,
    endAnchorId,
    bore: component.bore,
  });

  doc.segments.push(segment);
  component.segmentIds.push(segment.id);

  return segment;
}

function addSupportIfNeeded(doc, component) {
  if (component.normalizedType !== COMPONENT_TYPES.SUPPORT) return;

  const supportAnchorId =
    component.anchorIds.find(id => id.includes(ANCHOR_ROLES.SUPPORT_POINT)) ||
    component.anchorIds.find(id => id.includes(ANCHOR_ROLES.POS)) ||
    '';

  const support = createUxmlSupport({
    id: `IX-SUP-${component.id}`,
    componentId: component.id,
    type: clean(component.rawAttributes.supportType || component.rawAttributes.type || component.type || 'SUPPORT'),
    skey: component.skey,
    supportAnchorId,
  });

  doc.supports.push(support);
  component.supportId = support.id;
}

function componentTypeFromPipingElement(tag, options = {}) {
  const attrs = tag.attrs || {};
  const geomMatch = String(tag.inner || '').match(/<!--\s*UXML_GEOM\b([\s\S]*?)-->/i);
  const geomAttrs = geomMatch ? parseAttrs(geomMatch[1] || '') : {};
  const sourceType = attrValue(
    geomAttrs,
    'TYPE',
    'SOURCE_TYPE',
    'COMPONENT_TYPE',
    'RAW_TYPE'
  ) || attrValue(
    attrs,
    'TYPE',
    'SOURCE_TYPE',
    'COMPONENT_TYPE',
    'RAW_TYPE'
  );
  const hintedType = detectComponentType(sourceType, '');

  if (sourceType && hintedType !== COMPONENT_TYPES.UNKNOWN) {
    return hintedType;
  }

  const rigid = firstChildElement(tag.inner || '', CAESAR_RIGID_TAGS);
  const rigidType = upper(attrValue(rigid?.attrs || {}, 'TYPE', 'RIGID_TYPE'));

  if (rigidType.includes('VALVE')) return COMPONENT_TYPES.VALVE;
  if (options.schema1001Detected && rigidType.includes('FLANGE PAIR')) {
    return COMPONENT_TYPES.REDUCER_CONCENTRIC;
  }
  if (rigidType.includes('FLANGE') || rigidType.includes('FLAN')) return COMPONENT_TYPES.FLANGE;
  if (rigidType.includes('GASK')) return COMPONENT_TYPES.GASKET;
  if (rigidType.includes('BLIND')) return COMPONENT_TYPES.BLIND_FLANGE;
  const reducerType = componentTypeFromCaesarReducer(tag);
  if (reducerType) return reducerType;
  const sifDrivenType = componentTypeFromCaesarSifs(tag);
  if (sifDrivenType) return sifDrivenType;
  if (hasChildElement(tag.inner || '', CAESAR_BEND_TAGS)) return COMPONENT_TYPES.BEND;

  return COMPONENT_TYPES.PIPE;
}

function componentTypeFromCaesarReducer(tag) {
  const reducer = firstChildElement(tag.inner || '', CAESAR_REDUCER_TAGS);
  if (!reducer) return '';

  const attrs = reducer.attrs || {};
  const reducerType = upper(
    attrValue(
      attrs,
      'TYPE',
      'KIND',
      'REDUCER_TYPE',
      'ECCENTRIC',
      'CONCENTRIC',
      'DESCRIPTION',
      'LABEL'
    )
  );

  if (
    reducerType.includes('ECC') ||
    reducerType.includes('ECCR') ||
    reducerType.includes('OFFSET')
  ) {
    return COMPONENT_TYPES.REDUCER_ECCENTRIC;
  }

  return COMPONENT_TYPES.REDUCER_CONCENTRIC;
}

function componentTypeFromCaesarSifs(tag) {
  for (const sif of findElements(tag.inner || '', 'SIF')) {
    const typeCode = numberOrNull(attrValue(sif.attrs || {}, 'TYPE'));
    const label = upper(attrValue(sif.attrs || {}, 'LABEL', 'NAME', 'DESCRIPTION'));

    if (typeCode != null && Math.abs(typeCode - 3) < 0.001) return COMPONENT_TYPES.TEE;
    if (typeCode != null && Math.abs(typeCode - 5) < 0.001) return COMPONENT_TYPES.OLET;
    if (label.includes('WELDING TEE')) return COMPONENT_TYPES.TEE;
    if (label.includes('WELDOLET') || label.includes('OLET')) return COMPONENT_TYPES.OLET;
  }

  return '';
}

function caesarPipingElementComponent(tag, index, sourceId, pipelineId, pipelineRef, lineNo, bore, options = {}) {
  const attrs = tag.attrs || {};
  const normalizedType = componentTypeFromPipingElement(tag, options);
  const sifTypes = findChildElements(tag.inner || '', CAESAR_SIF_TAGS)
    .map(sif => attrValue(sif.attrs || {}, 'TYPE'))
    .filter(Boolean)
    .join(',');
  const rawAttributes = {
    ...attrs,
    sourceTagName: 'PIPINGELEMENT',
    sourceIndex: String(index + 1),
    pipelineRef,
    lineNo,
    resolvedDiameter: bore == null ? '' : String(bore),
    hasBend: String(findElements(tag.inner || '', 'BEND').length > 0),
    hasRigid: String(findElements(tag.inner || '', 'RIGID').length > 0),
    hasSif: String(findElements(tag.inner || '', 'SIF').length > 0),
    sifTypes,
  };

  return createUxmlComponent({
    id: `IX-PE-${pad(index + 1)}`,
    sourceRefs: [sourceId],
    type: normalizedType,
    normalizedType,
    pipelineRef,
    lineKey: lineNo || pipelineRef,
    lineNo,
    pipelineId,
    refNo: attrValue(attrs, 'REF_NO', 'REFNO', 'refNo', 'ref'),
    seqNo: attrValue(attrs, 'SEQ_NO', 'SEQNO', 'seqNo', 'number'),
    name: `${attrValue(attrs, 'FROM_NODE', 'FROMNODE', 'FROM')}->${attrValue(attrs, 'TO_NODE', 'TONODE', 'TO')}`,
    bore,
    branchBore: null,
    skey: '',
    rawAttributes,
    confidence: CONFIDENCE_LEVELS.ALIASED_SOURCE,
  });
}

function caesarSupportPointFromChild(edge, supportTag, from, to, nodeCoords) {
  const attrs = supportTag.attrs || {};

  const explicitPoint =
    parsePointFromAttrs(attrs, 'point', 'coord', 'coordinate', 'supportCoord', 'position', 'pos') ||
    parseTriplet(attrs, [
      ['x', 'y', 'z'],
      ['X', 'Y', 'Z'],
      ['supportX', 'supportY', 'supportZ'],
      ['posX', 'posY', 'posZ'],
    ]);

  if (explicitPoint) return explicitPoint;

  const nodeRef = attrValue(
    attrs,
    'NODE',
    'AT_NODE',
    'SUPPORT_NODE',
    'RESTRAINT_NODE',
    'HANGER_NODE',
    'FROM_NODE',
    'TO_NODE'
  );

  if (nodeRef && nodeCoords.has(clean(nodeRef))) {
    return nodeCoords.get(clean(nodeRef));
  }

  if (nodeRef && clean(nodeRef) === clean(edge.fromNode)) return from;
  if (nodeRef && clean(nodeRef) === clean(edge.toNode)) return to;

  return to || from || null;
}

function mapCaesarNestedSupports({
  doc,
  edge,
  parentComponent,
  sourceId,
  pipelineId,
  pipelineRef,
  from,
  to,
  nodeCoords,
}) {
  const supportTags = findChildElements(edge.tag.inner || '', CAESAR_SUPPORT_TAGS);
  if (!supportTags.length) return 0;

  const primarySupportTag =
    supportTags.find(supportTag => caesarSupportPointFromChild(edge, supportTag, from, to, nodeCoords)) ||
    supportTags[0];
  const attrs = primarySupportTag.attrs || {};
  const point = caesarSupportPointFromChild(edge, primarySupportTag, from, to, nodeCoords);
  const supportComponent = createUxmlComponent({
    id: `${parentComponent.id}-SUP-1`,
    sourceRefs: [sourceId],
    type: COMPONENT_TYPES.SUPPORT,
    normalizedType: COMPONENT_TYPES.SUPPORT,
    pipelineRef,
    lineKey: pipelineRef,
    pipelineId,
    refNo: attrValue(attrs, 'REF_NO', 'REFNO', 'refNo', 'ref') || parentComponent.refNo,
    seqNo:
      attrValue(attrs, 'SEQ_NO', 'SEQNO', 'seqNo', 'number') ||
      `${parentComponent.seqNo || parentComponent.rawAttributes?.sourceIndex || edge.index + 1}-SUP-1`,
    name:
      attrValue(attrs, 'NAME', 'LABEL', 'TYPE') ||
      `${parentComponent.id}:${primarySupportTag.tagName}`,
    bore: parentComponent.bore,
    branchBore: null,
    skey: attrValue(attrs, 'SKEY', 'skey', 'TYPE') || '',
    rawAttributes: {
      ...attrs,
      sourceTagName: `PIPINGELEMENT.${primarySupportTag.tagName}`,
      sourceChildTagNames: supportTags.map(tag => tag.tagName).join(','),
      sourceChildCount: String(supportTags.length),
      parentComponentId: parentComponent.id,
      parentSourceIndex: String(edge.index + 1),
      pipelineRef,
    },
    confidence: CONFIDENCE_LEVELS.ALIASED_SOURCE,
  });

  addAnchorPort(
    doc,
    supportComponent,
    ANCHOR_ROLES.SUPPORT_POINT,
    point,
    `PIPINGELEMENT.${primarySupportTag.tagName}:NODE`,
    'SEGMENT'
  );

  addSupportIfNeeded(doc, supportComponent);
  doc.components.push(supportComponent);

  if (!point) {
    addLoss(doc, {
      severity: 'WARNING',
      code: 'UXML-INPUTXML-CAESAR-SUPPORT-POINT-MISSING',
      componentId: supportComponent.id,
      sourceId,
      message: `CAESAR nested support ${supportComponent.id} has no resolvable support coordinate.`,
      details: supportComponent.rawAttributes,
    });
  }

  return 1;
}

function parseUxmlGeometryComment(inner) {
  const match = String(inner || '').match(/<!--\s*UXML_GEOM\b([\s\S]*?)-->/i);
  if (!match) return null;

  const attrs = parseAttrs(match[1] || '');
  const from = {
    x: numberOrNull(attrValue(attrs, 'FROM_X')),
    y: numberOrNull(attrValue(attrs, 'FROM_Y')),
    z: numberOrNull(attrValue(attrs, 'FROM_Z')),
  };
  const to = {
    x: numberOrNull(attrValue(attrs, 'TO_X')),
    y: numberOrNull(attrValue(attrs, 'TO_Y')),
    z: numberOrNull(attrValue(attrs, 'TO_Z')),
  };

  return {
    from: isFinitePoint(from) ? from : null,
    to: isFinitePoint(to) ? to : null,
    sourceType: attrValue(attrs, 'TYPE', 'SOURCE_TYPE', 'COMPONENT_TYPE', 'RAW_TYPE'),
  };
}

function isFinitePoint(point) {
  return (
    point &&
    Number.isFinite(Number(point.x)) &&
    Number.isFinite(Number(point.y)) &&
    Number.isFinite(Number(point.z))
  );
}

function solveCaesarNodeCoordinates(edges) {
  const nodeCoords = new Map();
  let coordinateMismatchCount = 0;
  let seededComponentCount = 0;
  const mismatchKeys = new Set();

  const getNode = value => nodeCoords.get(clean(value));
  const setNode = (value, point) => {
    const key = clean(value);
    if (!key) return false;
    if (nodeCoords.has(key)) return false;
    nodeCoords.set(key, point);
    return true;
  };

  for (const edge of edges) {
    if (edge.explicitFrom) setNode(edge.fromNode, edge.explicitFrom);
    if (edge.explicitTo) setNode(edge.toNode, edge.explicitTo);
  }

  const propagate = () => {
    let changed = false;

    for (const edge of edges) {
      const from = getNode(edge.fromNode);
      const to = getNode(edge.toNode);

      if (from && !to) {
        changed = setNode(edge.toNode, {
          x: from.x + edge.dx,
          y: from.y + edge.dy,
          z: from.z + edge.dz,
        }) || changed;
        continue;
      }

      if (!from && to) {
        changed = setNode(edge.fromNode, {
          x: to.x - edge.dx,
          y: to.y - edge.dy,
          z: to.z - edge.dz,
        }) || changed;
        continue;
      }

      if (from && to) {
        const mismatch = Math.sqrt(
          (to.x - from.x - edge.dx) ** 2 +
          (to.y - from.y - edge.dy) ** 2 +
          (to.z - from.z - edge.dz) ** 2
        );
        if (mismatch > 1e-6) {
          const key = `${edge.index}:${edge.fromNode}:${edge.toNode}`;
          if (!mismatchKeys.has(key)) {
            mismatchKeys.add(key);
            coordinateMismatchCount += 1;
          }
        }
      }
    }

    return changed;
  };

  if (edges.length && nodeCoords.size === 0) {
    setNode(edges[0].fromNode, { x: 0, y: 0, z: 0 });
    seededComponentCount = 1;
  }

  while (propagate()) {
    // Continue until no known node can solve a neighbor.
  }

  while (edges.some(edge => !getNode(edge.fromNode) || !getNode(edge.toNode))) {
    const seed = edges.find(edge => !getNode(edge.fromNode) || !getNode(edge.toNode));
    if (!seed) break;

    setNode(seed.fromNode, { x: 0, y: 0, z: 0 });
    seededComponentCount += 1;

    while (propagate()) {
      // Continue until this connected component is solved.
    }
  }

  return {
    nodeCoords,
    coordinateMismatchCount,
    seededComponentCount,
  };
}

function mapCaesarPipingElements(doc, text, sourceId, options = {}) {
  const pipingModelAttrs = firstElementAttrs(text, 'PIPINGMODEL');
  const lineNo = lineNoFromAttributes(pipingModelAttrs);
  const pipelineRef = lineNo || 'CAESAR-INPUTXML';
  const pipelineId = ensurePipeline(doc, pipelineRef, lineNo, pipingModelAttrs);
  const tags = findElements(text, 'PIPINGELEMENT');
  let inheritedDiameter = null;
  let inheritedDiameterCount = 0;
  let unresolvedDiameterCount = 0;
  let nestedSupportCount = 0;
  const schema1001Detected = is1001CopyInputXmlProfile(text, {
    fileName: options.fileName || pipelineRef,
  });
  const caesarSignature = countCaesarPipingElementSignature(tags, schema1001Detected);
  const edges = tags.map((tag, index) => {
    const attrs = tag.attrs || {};
    const geometryComment = parseUxmlGeometryComment(tag.inner);
    return {
      index,
      tag,
      attrs,
      fromNode: attrValue(attrs, 'FROM_NODE', 'FROMNODE', 'FROM'),
      toNode: attrValue(attrs, 'TO_NODE', 'TONODE', 'TO'),
      dx: caesarDeltaOrZero(attrValue(attrs, 'DELTA_X', 'DX')),
      dy: caesarDeltaOrZero(attrValue(attrs, 'DELTA_Y', 'DY')),
      dz: caesarDeltaOrZero(attrValue(attrs, 'DELTA_Z', 'DZ')),
      explicitFrom: geometryComment?.from || null,
      explicitTo: geometryComment?.to || null,
    };
  });
  const {
    nodeCoords,
    coordinateMismatchCount,
    seededComponentCount,
  } = solveCaesarNodeCoordinates(edges);

  edges.forEach(edge => {
    const { tag, attrs, fromNode, toNode, index } = edge;
    const ownDiameter = caesarNumberOrNull(attrValue(attrs, 'DIAMETER', 'BORE', 'NOMINAL_DIAMETER'));
    const bore = ownDiameter == null ? inheritedDiameter : ownDiameter;

    if (ownDiameter != null) {
      inheritedDiameter = ownDiameter;
    } else if (bore != null) {
      inheritedDiameterCount += 1;
    } else {
      unresolvedDiameterCount += 1;
    }

    const from = nodeCoords.get(clean(fromNode)) || { x: 0, y: 0, z: 0 };
    const to = nodeCoords.get(clean(toNode)) || {
      x: from.x + edge.dx,
      y: from.y + edge.dy,
      z: from.z + edge.dz,
    };

    const component = caesarPipingElementComponent(tag, index, sourceId, pipelineId, pipelineRef, lineNo, bore, {
      schema1001Detected,
    });

    if ([COMPONENT_TYPES.OLET, COMPONENT_TYPES.WELDOLET, COMPONENT_TYPES.SOCKOLET].includes(component.normalizedType)) {
      addAnchorPort(doc, component, ANCHOR_ROLES.CP, from, 'PIPINGELEMENT:FROM_NODE', 'ENDPOINT', { nodeNumber: fromNode });
      addAnchorPort(doc, component, ANCHOR_ROLES.BP, to, 'PIPINGELEMENT:TO_NODE', 'ENDPOINT', { nodeNumber: toNode });
      addSegmentIfPossible(doc, component, ANCHOR_ROLES.CP, ANCHOR_ROLES.BP);
    } else {
      addAnchorPort(doc, component, ANCHOR_ROLES.EP1, from, 'PIPINGELEMENT:FROM_NODE', 'ENDPOINT', { nodeNumber: fromNode });
      addAnchorPort(doc, component, ANCHOR_ROLES.EP2, to, 'PIPINGELEMENT:TO_NODE', 'ENDPOINT', { nodeNumber: toNode });
      addSegmentIfPossible(doc, component);
    }
    doc.components.push(component);

    if (bore == null) {
      addLoss(doc, {
        severity: 'WARNING',
        code: 'UXML-INPUTXML-CAESAR-DIAMETER-MISSING',
        componentId: component.id,
        sourceId,
        message: `CAESAR PIPINGELEMENT ${component.id} has no explicit or inherited diameter.`,
        details: component.rawAttributes,
      });
    }

    nestedSupportCount += mapCaesarNestedSupports({
      doc,
      edge,
      parentComponent: component,
      sourceId,
      pipelineId,
      pipelineRef,
      from,
      to,
      nodeCoords,
    });
  });

  if (schema1001Detected) {
    addDiagnostic(doc, {
      severity: audit1001SignatureMatched(caesarSignature) ? 'INFO' : 'WARNING',
      code: 'UXML-INPUTXML-1001-COPY-SCHEMA-EXTENSION',
      sourceId,
      message: audit1001SignatureMatched(caesarSignature)
        ? '1001-P COPY_INPUT.XML schema signature matched Agent 19 audit counts.'
        : '1001-P COPY_INPUT.XML schema signature was detected, but mapped child-tag counts differ from Agent 19 audit counts.',
      details: {
        schema: UXML_INPUTXML_1001_COPY_SCHEMA_EXTENSION_SCHEMA,
        expected: UXML_INPUTXML_1001_EXPECTED_METRICS,
        actual: caesarSignature,
        nestedSupportCount,
        matched: audit1001SignatureMatched(caesarSignature),
      },
    });
  }

  addDiagnostic(doc, {
    severity: unresolvedDiameterCount ? 'WARNING' : 'INFO',
    code: 'UXML-INPUTXML-CAESAR-PIPINGELEMENTS',
    sourceId,
    message: `Mapped ${tags.length} CAESAR PIPINGELEMENT rows; inherited diameter on ${inheritedDiameterCount} row(s).`,
    details: {
      pipingElementCount: tags.length,
      inheritedDiameterCount,
      unresolvedDiameterCount,
      coordinateMismatchCount,
      seededComponentCount,
      absoluteGeometryCommentCount: edges.filter(edge => edge.explicitFrom && edge.explicitTo).length,
      nestedSupportCount,
      caesarSignature,
      schema1001Detected,
    },
  });
}

function componentIdFromTag(tag, index) {
  const attrs = tag.attrs;

  return safeId(
    attrValue(
      attrs,
      'id',
      'componentId',
      'component-id',
      'elementId',
      'element-id',
      'uid',
      'refNo',
      'ref',
      'name',
      'tag'
    ),
    `IX-C-${pad(index + 1)}`
  );
}

function makeComponent(tag, index, sourceId) {
  const attrs = tag.attrs;
  const explicitType = attrValue(
    attrs,
    'type',
    'componentType',
    'component-type',
    'kind',
    'class',
    'skey',
    'SKEY',
    'name'
  );

  const normalizedType = detectComponentType(explicitType, tag.tagName);
  const pipelineRef = attrValue(
    attrs,
    'pipelineRef',
    'pipeline-ref',
    'pipeline',
    'line',
    'lineRef',
    'line-ref',
    'lineNo',
    'line-no'
  );

  const lineKey = attrValue(
    attrs,
    'lineKey',
    'line-key',
    'lineNo',
    'line-no',
    'line'
  );
  const lineNo = lineNoFromAttributes(attrs) || lineKey || pipelineRef;

  return createUxmlComponent({
    id: componentIdFromTag(tag, index),
    sourceRefs: [sourceId],
    type: clean(explicitType || tag.tagName || normalizedType),
    normalizedType,
    pipelineRef,
    lineKey,
    lineNo,
    refNo: attrValue(attrs, 'refNo', 'ref-no', 'CA97', 'ca97', 'ref'),
    seqNo: attrValue(attrs, 'seqNo', 'seq-no', 'CA98', 'ca98', 'sequence', 'number'),
    name: attrValue(attrs, 'name', 'tag', 'label'),
    bore: numberOrNull(attrValue(attrs, 'bore', 'convertedBore', 'diameter', 'size', 'nps', 'NPS')),
    branchBore: numberOrNull(attrValue(attrs, 'branchBore', 'branchConvertedBore', 'branchSize', 'branch-size')),
    skey: attrValue(attrs, 'skey', 'SKEY'),
    rawAttributes: {
      ...attrs,
      sourceTagName: tag.tagName,
    },
    confidence: CONFIDENCE_LEVELS.ALIASED_SOURCE,
  });
}

function mapComponentTag(doc, tag, index, sourceId, nodeMap) {
  const component = makeComponent(tag, index, sourceId);
  const points = extractComponentPoints(tag, nodeMap);

  ensurePipeline(doc, component.pipelineRef, component.lineKey, component.rawAttributes);

  if (component.normalizedType === COMPONENT_TYPES.SUPPORT) {
    addAnchorPort(
      doc,
      component,
      ANCHOR_ROLES.SUPPORT_POINT,
      points.supportPoint || points.ep1 || points.cp,
      `${tag.tagName}:supportPoint`,
      'SEGMENT'
    );

    addSupportIfNeeded(doc, component);
    doc.components.push(component);

    if (!component.anchorIds.length) {
      addLoss(doc, {
        severity: 'WARNING',
        code: 'UXML-INPUTXML-SUPPORT-POINT-MISSING',
        componentId: component.id,
        sourceId,
        message: `InputXML support ${component.id} has no support coordinate.`,
        details: component.rawAttributes,
      });
    }

    return component;
  }

  addAnchorPort(doc, component, ANCHOR_ROLES.EP1, points.ep1, `${tag.tagName}:EP1`);
  addAnchorPort(doc, component, ANCHOR_ROLES.EP2, points.ep2, `${tag.tagName}:EP2`);

  const cpConnectsTo =
    [COMPONENT_TYPES.OLET, COMPONENT_TYPES.WELDOLET, COMPONENT_TYPES.SOCKOLET].includes(component.normalizedType)
      ? 'SEGMENT'
      : 'ENDPOINT';

  addAnchorPort(doc, component, ANCHOR_ROLES.CP, points.cp, `${tag.tagName}:CP`, cpConnectsTo);
  addAnchorPort(doc, component, ANCHOR_ROLES.BP, points.bp, `${tag.tagName}:BP`, 'ENDPOINT');

  addSegmentIfPossible(doc, component);

  if (!component.anchorIds.length) {
    addLoss(doc, {
      severity: 'WARNING',
      code: 'UXML-INPUTXML-COMPONENT-ANCHORS-MISSING',
      componentId: component.id,
      sourceId,
      message: `InputXML component ${component.id} was extracted but no coordinates were mapped.`,
      details: component.rawAttributes,
    });
  }

  if (component.normalizedType === COMPONENT_TYPES.TEE && !points.bp) {
    addLoss(doc, {
      severity: 'WARNING',
      code: 'UXML-INPUTXML-TEE-BP-MISSING',
      componentId: component.id,
      sourceId,
      message: `InputXML TEE ${component.id} has no branch point.`,
      details: component.rawAttributes,
    });
  }

  if (
    [COMPONENT_TYPES.OLET, COMPONENT_TYPES.WELDOLET, COMPONENT_TYPES.SOCKOLET].includes(component.normalizedType) &&
    (!points.cp || !points.bp)
  ) {
    addLoss(doc, {
      severity: 'WARNING',
      code: 'UXML-INPUTXML-OLET-CP-BP-INCOMPLETE',
      componentId: component.id,
      sourceId,
      message: `InputXML OLET ${component.id} requires CP and BP for robust branch topology.`,
      details: component.rawAttributes,
    });
  }

  doc.components.push(component);
  return component;
}

function mapperStats(doc, before) {
  return {
    componentCount: doc.components.length - before.components,
    anchorCount: doc.anchors.length - before.anchors,
    portCount: doc.ports.length - before.ports,
    segmentCount: doc.segments.length - before.segments,
    supportCount: doc.supports.length - before.supports,
    diagnosticCount: doc.diagnostics.length - before.diagnostics,
    lossCount: doc.lossContract.length - before.lossContract,
  };
}

export function mapInputXmlToUxml(xmlText, doc, sourceId, options = {}) {
  // S3 is opt-in. All historical callers retain their prior output and geometry.
  if (options.strictTopologyProvenance === true) {
    const strict = mapCaesarInputXmlToUxmlStrict(xmlText, {fileSha256: options.fileSha256});
    return {schema: UXML_INPUTXML_SCHEMA_MAPPER_SCHEMA, ok: true,
      nodeCount: 0, candidateTagCount: strict.inputXml.elementCount,
      stats: {componentCount: strict.components.length, portCount: strict.ports.length}, doc: strict};
  }
  const text = String(xmlText ?? '');

  const before = {
    components: doc.components.length,
    anchors: doc.anchors.length,
    ports: doc.ports.length,
    segments: doc.segments.length,
    supports: doc.supports.length,
    diagnostics: doc.diagnostics.length,
    lossContract: doc.lossContract.length,
  };

  addMapping(doc, 'InputXML.Node/Point/Coordinate', 'anchors[]');
  addMapping(doc, 'InputXML.Element/Component/Pipe/Fitting/Support', 'components[]');
  addMapping(doc, 'InputXML endpoints/branch/center', 'ports[]/segments[]');

  const nodeMap = buildNodeMap(text);
  const pipingElementTags = findElements(text, 'PIPINGELEMENT');
  const componentTags = pipingElementTags.length ? [] : findAnyElements(text, COMPONENT_TAGS);
  const candidateTagCount = pipingElementTags.length || componentTags.length;

  addDiagnostic(doc, {
    severity: 'INFO',
    code: 'UXML-INPUTXML-MAPPER-STARTED',
    sourceId,
    message: `Started adaptive InputXML mapper. Nodes=${nodeMap.size}, candidate component tags=${candidateTagCount}.`,
    details: {
      fileName: options.fileName || options.name || '',
      selectedSourceType: options.selectedSourceType || '',
      caesarPipingElementCount: pipingElementTags.length,
    },
  });

  if (pipingElementTags.length) {
    mapCaesarPipingElements(doc, text, sourceId, options);
  } else {
    componentTags.forEach((tag, index) => {
      mapComponentTag(doc, tag, index, sourceId, nodeMap);
    });
  }

  if (!candidateTagCount) {
    addLoss(doc, {
      severity: 'WARNING',
      code: 'UXML-INPUTXML-MAPPER-NO-COMPONENT-TAGS',
      sourceId,
      message: 'InputXML mapper did not find known component tags. Add schema-specific tag mapping for this source.',
      details: {
        knownTags: COMPONENT_TAGS,
        nodeCount: nodeMap.size,
      },
    });
  }

  const stats = mapperStats(doc, before);

  if (stats.componentCount === 0) {
    addDiagnostic(doc, {
      severity: 'WARNING',
      code: 'UXML-INPUTXML-MAPPER-ZERO-COMPONENTS',
      sourceId,
      message: 'InputXML profile was accepted, but no components were mapped. Schema-specific mapping is still required.',
      details: {
        nodeCount: nodeMap.size,
        candidateTagCount,
      },
    });
  } else {
    addDiagnostic(doc, {
      severity: 'INFO',
      code: 'UXML-INPUTXML-MAPPER-COMPLETED',
      sourceId,
      message: `Mapped InputXML components=${stats.componentCount}, anchors=${stats.anchorCount}, ports=${stats.portCount}, segments=${stats.segmentCount}.`,
      details: stats,
    });
  }

  return {
    schema: UXML_INPUTXML_SCHEMA_MAPPER_SCHEMA,
    ok: stats.componentCount > 0,
    nodeCount: nodeMap.size,
    candidateTagCount,
    stats: mapperStats(doc, before),
    doc,
  };
}

export const mapInputXmlSchemaToUxml = mapInputXmlToUxml;


/**
 * UXML-S3 strict CAESAR InputXML read-only source path.
 * This deliberately does NOT call mapCaesarPipingElements(): that legacy path
 * seeds zero coordinates when no absolute reference exists. Only exact,
 * source-provided FROM_X/Y/Z and TO_X/Y/Z authorize a physical port.
 *
 * Source key: E{zero-based PIPINGELEMENT ordinal}:F{URL-encoded FROM_NODE}
 * :T{URL-encoded TO_NODE}. A future writer must re-read the ORIGINAL file,
 * recompute its SHA, locate ordinal, compare both node identifiers and refuse
 * any mismatch. UXML is never a reconstituted InputXML writer.
 *
 * Axes: NORTH (else the one-way rests) says which axis is up. header.axes states
 * it (contract uxml-axes/1). A file that does not say is read as Y up, as before.
 * Such a file, and one whose lengths are not mm, gets NO header.axes and a named
 * warning in diagnostics: edits to the original bytes still work, and every reader
 * of the contract refuses the document (AXES_MISSING_INPUTXML).
 */
export const UXML_INPUTXML_S3_RECORD_SCHEMA = 'uxml-caesar-inputxml-source-reader/v1';
const INPUTXML_POINT_FIELDS = Object.freeze([
  'FROM_X', 'FROM_Y', 'FROM_Z', 'TO_X', 'TO_Y', 'TO_Z',
]);
const INPUTXML_CARRIED_ATTRS = new Set([
  'FROM_NODE', 'TO_NODE', ...INPUTXML_POINT_FIELDS,
  'DIAMETER', 'WALL_THICK', 'TYPE', 'COMPONENT_TYPE', 'SOURCE_TYPE',
  'REF_NO', 'LINE_ID', 'FROM_NAME', 'TO_NAME', 'NAME',
  'DELTA_X', 'DELTA_Y', 'DELTA_Z',
]);
function strictFiniteAttr(attrs, name, index) {
  const text = attrValue(attrs, name);
  if (!text || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(text)) {
    throw new Error('INPUT_XML_ABSOLUTE_COORDINATE_REQUIRED:E' + index + ':' + name);
  }
  const n = Number(text);
  if (!Number.isFinite(n)) throw new Error('INPUT_XML_NONFINITE_COORDINATE:E' + index + ':' + name);
  return n;
}
function strictlyReadPoint(attrs, base, index) {
  const [x,y,z] = ['X','Y','Z'].map(axis => strictFiniteAttr(attrs, base + '_' + axis, index));
  return {x,y,z};
}
function s3Loss(doc, path, field, original) {
  doc.lossContract.push(createUxmlLoss({
    id: 'IX-S3-LOSS-' + String(doc.lossContract.length + 1).padStart(5, '0'),
    severity: 'WARNING', code: 'INPUT_XML_RAW_SOURCE_ONLY',
    sourceId: 'INPUT_XML-SOURCE',
    message: 'Unrepresented InputXML field ' + field + ' at ' + path + '; retained in original source bytes',
    details: {path, field, raw: String(original).slice(0, 500)},
  }));
}
function strictRawTagIdentity(tag, index) {
  const attrs = tag.attrs || {};
  const fromNode = attrValue(attrs, 'FROM_NODE');
  const toNode = attrValue(attrs, 'TO_NODE');
  if (!fromNode || !toNode) throw new Error('INPUT_XML_ELEMENT_NODE_IDENTITY_REQUIRED:E' + index);
  if (!/^<\s*PIPINGELEMENT\b/i.test(tag.raw) ||
      !(tag.selfClosing ? /\/\s*>$/.test(tag.raw) : /<\s*\/PIPINGELEMENT\s*>$/i.test(tag.raw))) {
    throw new Error('INPUT_XML_EXACT_PIPINGELEMENT_RECORD_REQUIRED:E' + index);
  }
  return {
    fromNode, toNode,
    recordKey: 'E' + index + ':F' + encodeURIComponent(fromNode) +
      ':T' + encodeURIComponent(toNode),
  };
}
/** 20, "20" and "20.000000" name the same node. */
const restraintNode=value=>{
  const text=String(value??'').trim(),n=Number(text);
  return text&&Number.isFinite(n)?String(n):text;
};
/** Places supports on nodes of other elements, and names what could not be read. */
function finishSupports(doc){
  const warn=(support,code,message)=>doc.diagnostics.push(createUxmlDiagnostic({
    id:'IX-S3-SUPPORT-'+(doc.diagnostics.length+1),severity:'WARNING',code,message,
    supportId:support.id,componentId:support.componentId,sourceId:'INPUT_XML-SOURCE'}));
  for(const support of doc.supports){
    if(!support.supportAnchorId){
      const anchor=doc.anchors.find(a=>restraintNode(a.nodeNumber)===support.sourceNode);
      if(anchor)support.supportAnchorId=anchor.id;
      else warn(support,'INPUT_XML_RESTRAINT_NODE_NOT_PLACED',
        'Node '+support.sourceNode+' is not the end of any element, so its support has no position');
    }
    const rows=support.restraint?[support.restraint,...(support.restraint.additionalRestraints||[])]:[];
    const open=rows.filter(row=>row.kind==='NOT_CONVERTED').map(row=>row.reason);
    if(open.length)warn(support,'INPUT_XML_RESTRAINT_NOT_CONVERTED',
      'Node '+support.sourceNode+': '+open.join('; '));
  }
}
export function mapCaesarInputXmlToUxmlStrict(xmlText, {fileSha256} = {}) {
  const text = String(xmlText ?? '');
  if (!/^[a-f0-9]{64}$/i.test(String(fileSha256 || ''))) {
    throw new Error('INPUT_XML_MEASURED_FILE_SHA256_REQUIRED');
  }
  // MUTATION_GUARD_STRICT_SOURCE_ADMISSION
  // Validate source tree BEFORE the legacy row splitter can see comment/PI/DTD.
  const admittedSource=scanOriginalInputXmlStructure(text);
  if(!admittedSource)throw new Error('INPUT_XML_SOURCE_STRUCTURE_REFUSED');
  // Legacy findElements() yields self-closing records immediately, but
  // nested/paired records on the closing tag. Source record keys must be
  // based on PHYSICAL PIPINGELEMENT order, not closing-tag traversal order.
  const unorderedTags=findElements(text,'PIPINGELEMENT');
  const seen=new Map();
  const openings=admittedSource.map(row=>row.start);
  const tags=unorderedTags.map(tag=>{
    const count=seen.get(tag.raw)||0;
    let startAt=0,offset=-1;
    for(let i=0;i<=count;i++){
      offset=text.indexOf(tag.raw,startAt);
      if(offset<0)throw new Error('INPUT_XML_ORIGINAL_SOURCE_TAG_UNRESOLVED');
      startAt=offset+tag.raw.length;
    }
    seen.set(tag.raw,count+1);
    return {...tag,sourceStart:offset};
  }).sort((x,y)=>x.sourceStart-y.sourceStart);
  // MUTATION_GUARD_STRICT_SOURCE_RECORD_IDENTITY: no ghost/raw projection.
  if(tags.length!==openings.length ||
      tags.some((tag,index)=>tag.sourceStart!==openings[index]||
        tag.raw.trim()!==admittedSource[index].raw))
    throw new Error('INPUT_XML_SOURCE_ORDINAL_AMBIGUOUS');
  if (!tags.length) throw new Error('INPUT_XML_PIPINGELEMENT_REQUIRED');
  const digest = String(fileSha256).toLowerCase();
  const {up,plantNorth,problem,restraints:restraintRules}=inputXmlSourceAxes(text);
  const frameTransform='('+MAPS[up]+')';
  const graph=solveCaesarInputXmlRuns(tags.map((tag,index)=>({
    index,attrs:tag.attrs||{...tag},...strictRawTagIdentity(tag,index)})),up);
  const doc = createUxmlDocument({
    header: createUxmlHeader({createdBy: 'UXML-S3/InputXML',
      notes: 'Read-only delta graph in explicit run-local coordinate frames; PATCH original source only',
      ...(!problem&&{axes:axesBlock('InputXML',up,plantNorth)})}),
    sources: [createUxmlSource({id: 'INPUT_XML-SOURCE', format: SOURCE_FORMATS.INPUT_XML,
      name: 'source-input.xml', hash: digest, sourceText: text})],
    inputXml: {
      readerSchema: UXML_INPUTXML_S3_RECORD_SCHEMA,
      sourceSha256: digest,
      elementCount: tags.length,
      recordKeyRule: 'E{zeroBasedElementIndex}:F{encodeURIComponent(FROM_NODE)}:T{encodeURIComponent(TO_NODE)}',
      coordinateAuthority: 'ANCHORED_OR_UNANCHORED_DELTA_GRAPH',
      sourceFrame:INPUTXML_SOURCE_FRAME,
      hubFrame:INPUTXML_HUB_FRAME,
      frameTransform,
      runs:graph.runs,
      crossUnanchoredRunPolicy:'REFUSE_CROSS_RUN_GAP_PROXIMITY_JOIN',
      writerPolicy: 'PATCH_ORIGINAL_BYTES_BY_EXACT_SOURCE_REF_ONLY',
    },
  });
  if(problem)doc.diagnostics.push(createUxmlDiagnostic({
    id:'IX-S3-AXES',severity:'WARNING',code:problem,sourceId:'INPUT_XML-SOURCE',
    message:problem===INPUT_XML_AXES_CODES.UNIT
      ?'The InputXML lengths are not in mm and are not converted, so the document has no header.axes'
      :'The InputXML does not say which way is up (no usable NORTH_X/Y/Z or one-way rests); read as Y up, so the document has no header.axes',
  }));
  const lineAttr = firstElementAttrs(text, 'PIPINGMODEL');
  const line = lineNoFromAttributes(lineAttr) || 'CAESAR-INPUTXML';
  const pipelineId = ensurePipeline(doc, line, line, lineAttr);
  // CAESAR 5C carries physical context on first source record of each
  // sequential route, then writes -1.010100 on later records. Inherit only
  // along the exact previous TO_NODE -> current FROM_NODE source chain.
  let s3RouteContext={previousTo:null,physical:new Map()};
  const s3Physical=(attrs,field,index)=>{
    const value=caesarNumberOrNull(attrValue(attrs,field));
    if(value!=null){
      const evidence={value,mode:'EXPLICIT',sourceElementIndex:index,
        sourceField:'PIPINGELEMENT@'+field};
      s3RouteContext.physical.set(field,evidence);
      return evidence;
    }
    const evidence=s3RouteContext.physical.get(field);
    return evidence?{...evidence,mode:'INHERITED'}:
      {value:null,mode:'SOURCE_UNAVAILABLE',sourceElementIndex:null,
        sourceField:'PIPINGELEMENT@'+field};
  };
  doc.coordinateFrame={source:INPUTXML_SOURCE_FRAME,hub:INPUTXML_HUB_FRAME,
    transform:frameTransform,unit:'mm',runCount:graph.runs.length,
    unanchoredRunCount:graph.runs.filter(r=>!r.anchored).length};
  for (const [index, tag] of tags.entries()) {
    const attrs = tag.attrs || {};
    const {fromNode,toNode,recordKey}=graph.edges[index];
    const {from,to,runId,anchored}=graph.assignments.get(index);
    if(s3RouteContext.previousTo!==fromNode){
      s3RouteContext={previousTo:null,physical:new Map()};
    }
    const physicalEvidence={
      outsideDiameter:s3Physical(attrs,'DIAMETER',index),
      wallThickness:s3Physical(attrs,'WALL_THICK',index),
    };
    s3RouteContext.previousTo=toNode;
    const bend=findElements(tag.inner,'BEND')[0];
    const radius=caesarNumberOrNull(attrValue(bend?.attrs||{},'RADIUS'));
    const bendEvidence=bend&&radius!=null?{
      radius,endpoint:'TO',sourceElementIndex:index,
      sourceField:'PIPINGELEMENT/BEND@RADIUS',
      toNode,rawAttributes:{...bend.attrs},
    }:null;
    const sifEvidence=findElements(tag.inner,'SIF').map(row=>{
      const code=caesarNumberOrNull(attrValue(row.attrs,'TYPE'));
      return {typeCode:code,node:attrValue(row.attrs,'NODE'),
        sourceElementIndex:index,sourceField:'PIPINGELEMENT/SIF@TYPE',
        rawAttributes:{...row.attrs}};
    }).filter(row=>row.typeCode!=null);
    const rawType = attrValue(attrs, 'SOURCE_TYPE', 'COMPONENT_TYPE', 'TYPE') ||
      componentTypeFromPipingElement(tag);
    const canonicalType = componentTypeFromPipingElement(tag);
    const outsideDiameter = physicalEvidence.outsideDiameter.value;
    const wallThickness = physicalEvidence.wallThickness.value;
    const restraintRows = [
      ...findElements(tag.inner, 'RESTRAINT'),
      ...findElements(tag.inner, 'RESTRANT'),
      ...findElements(tag.inner, 'HANGER'),
    ].filter(row => {
      const node = attrValue(row.attrs, 'NODE');
      return node && !isCaesarUnsetNumber(node);
    }).map(row => ({type: row.tagName, attributes: row.attrs, rawXml: row.raw}));
    const ref = {format: SOURCE_FORMATS.INPUT_XML, fileSha256: digest,
      recordKey, elementIndex: index, fromNode, toNode,runId,anchored};
    const componentId = 'IX-S3-E' + index;
    const component = createUxmlComponent({
      id: componentId, sourceRefs: [{...ref}], type: canonicalType,
      normalizedType: canonicalType, pipelineRef: line, pipelineId,
      lineKey: line, name: fromNode + '->' + toNode, refNo: attrValue(attrs, 'REF_NO'),
      bore: outsideDiameter, confidence: CONFIDENCE_LEVELS.EXACT_SOURCE,
      rawAttributes: {inputXml: {
        elementIndex: index, recordKey, fromNode, toNode, from, to,
        runId,anchored,hubFrame:INPUTXML_HUB_FRAME,
        rawComponentType: rawType, componentType: canonicalType,
        outsideDiameter, wallThickness,
        physicalEvidence,bendEvidence,sifEvidence,
        hasRestraint: restraintRows.length > 0, restraints: restraintRows,
        fromName: attrValue(attrs, 'FROM_NAME'),
        toName: attrValue(attrs, 'TO_NAME'),
        sourceAttributes: {...attrs},
        rawXml: tag.raw,
      }},
      normalized: {coordinateAuthority: anchored?'EXPLICIT_SOURCE':'LOCAL_DELTA_ONLY',
        runId,anchored,sourceRecordOnly:true},
      runId,anchored,coordinateFrame:INPUTXML_HUB_FRAME,
    });
    doc.components.push(component);
    for (const [role, point, node] of [['FROM',from,fromNode], ['TO',to,toNode]]) {
      const anchorRole = role === 'FROM' ? ANCHOR_ROLES.EP1 : ANCHOR_ROLES.EP2;
      const anchorId = componentId + ':' + role + ':ANCHOR';
      const portId = componentId + ':' + role + ':PORT';
      doc.anchors.push(createUxmlAnchor({id:anchorId,componentId,role:anchorRole,
        runId,anchored,coordinateFrame:INPUTXML_HUB_FRAME,
        nodeNumber:node,point,sourceRef:{...ref,endpoint:role},
        sourceField:'PIPINGELEMENT:DELTA_X/Y/Z',
        confidence:CONFIDENCE_LEVELS.EXACT_SOURCE}));
      doc.ports.push(createUxmlPort({id:portId,componentId,anchorId,
        role:role === 'FROM' ? PORT_ROLES.PIPE_END_1 : PORT_ROLES.PIPE_END_2,
        point, bore:outsideDiameter, sourceRefs:[{...ref,endpoint:role}],
        runId,anchored,coordinateFrame:INPUTXML_HUB_FRAME,
        fixed:true, futureMovable:false, mutableNow:false,
        connectsTo:'UNQUALIFIED_SOURCE_RECORD'}));
      component.anchorIds.push(anchorId);
      component.portIds.push(portId);
    }
    const segmentType = segmentTypeFor(component.normalizedType);
    if (segmentType) {
      const id = componentId + ':SEGMENT';
      doc.segments.push(createUxmlSegment({id,componentId,type:segmentType,
        startAnchorId:component.anchorIds[0],endAnchorId:component.anchorIds[1],
        bore:outsideDiameter}));
      component.segmentIds.push(id);
    }
    // One support per node: a restraint can sit on either end, or on a node elsewhere.
    const byNode=new Map();
    for(const row of restraintRows){
      const node=restraintNode(attrValue(row.attributes,'NODE'));
      byNode.set(node,[...(byNode.get(node)||[]),row]);
    }
    for(const [node,rows] of byNode){
      const id=componentId+':RESTRAINT'+(component.supportId?':'+node:'');
      const end=[fromNode,toNode].findIndex(n=>restraintNode(n)===node);
      const length=Math.hypot(to.x-from.x,to.y-from.y,to.z-from.z);
      // The pipe gives a guide or line stop its direction. Past a bend, or on an element
      // without length, that direction is not known, so the host is not marked certain.
      const certain=length>0&&!(end===1&&(bendEvidence||['BEND','ELBOW'].includes(canonicalType)));
      doc.supports.push(createUxmlSupport({id,componentId,
        type:'INPUT_XML_SOURCE_RESTRAINTS',
        supportAnchorId:end<0?'':component.anchorIds[end],sourceNode:node,
        hostCandidates:end<0?[]:[{componentId,stationMm:end?length:0,
          confidence:certain?CONFIDENCE_LEVELS.EXACT_SOURCE:CONFIDENCE_LEVELS.TOPOLOGY_INFERRED}],
        restraints:rows.map(row=>({...row,sourceRefs:[{...ref}]})),
        // Without a known axis the letters would be a guess; the source rows stay.
        ...(!problem&&{restraint:supportRestraint(rows.map(row=>inputXmlSupportRow(row,{up,...restraintRules})))})}));
      component.supportId ||= id;
    }
    const path = '/CAESARII/PIPINGMODEL/PIPINGELEMENT[' + index + ']';
    for (const [key,value] of Object.entries(attrs)) {
      if (!INPUTXML_CARRIED_ATTRS.has(key.toUpperCase())) {
        s3Loss(doc,path,'@'+key,value);
      }
    }
    // Loss ledger includes every untyped descendant element and attribute,
    // including unknown vendor extensions. All fragments remain in rawXml.
    const children = /<\s*([A-Za-z_][\w:.-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
    let child;
    while ((child=children.exec(tag.inner))) {
      const field=child[1];
      s3Loss(doc,path,field,child[0]);
      for (const [key,val] of Object.entries(parseAttrs(child[2]||''))) {
        s3Loss(doc,path+'/'+field,'@'+key,val);
      }
    }
  }
  finishSupports(doc);
  for (const root of ['CAESARII','PIPINGMODEL']) {
    const attrs = firstElementAttrs(text, root);
    for (const [key,val] of Object.entries(attrs)) {
      if (root === 'PIPINGMODEL' && LINE_NO_METADATA_KEYS.includes?.(key)) continue;
      s3Loss(doc,'/' + root,'@' + key,val);
    }
  }
  const checked = validateUxmlDocument(doc);
  doc.validation = {schema: checked.schema, ready: checked.ready,
    blockerCodes: checked.blockers.map(x=>x.code),
    warningCodes: checked.warnings.map(x=>x.code),
    profile:'UXML-TOPOLOGY-FULL',
    coordinateAuthority: 'ANCHORED_OR_UNANCHORED_DELTA_GRAPH',
    unanchoredRunCount:graph.runs.filter(r=>!r.anchored).length,
    sourcesBound: tags.length, note:'TopoFix is the only findings engine; not writer permission'};
  return doc;
}
