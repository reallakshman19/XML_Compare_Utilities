#!/usr/bin/env node
/** UXML-S3 strict read-only CAESAR InputXML; byte SHA incl BOM/CRLF. */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {mapCaesarInputXmlToUxmlStrict} from '../uxml/UxmlInputXmlSchemaMapper.js';
import {validateUxmlDocument} from '../uxml/UxmlValidationGate.js';

try {
  if (process.argv.length !== 3)
    throw new Error('Usage: node tools/inputxml-to-uxml.mjs <source-input.xml>');
  const bytes = readFileSync(process.argv[2]);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const xml = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const doc = mapCaesarInputXmlToUxmlStrict(xml,{fileSha256:sha});
  // Without header.axes no other app may trust the coordinates: refuse, and say why.
  const unusable = doc.header.axes ? null : doc.diagnostics.find(item=>item.code.startsWith('INPUT_XML_AXES_'));
  if (unusable) throw new Error(unusable.code+': '+unusable.message);
  const report = validateUxmlDocument(doc);
  doc.validation.gate = {
    schema:report.schema,ready:report.ready,
    blockerCodes:report.blockers.map(item=>item.code),
    warningCodes:report.warnings.map(item=>item.code),
  };
  // Source admission is read-only: missing CAESAR bore or specialised
  // component anchors remain explicit UxmlValidationGate blockers, but are
  // not a reason to discard valid, SHA-bound delta topology evidence.
  // validation.ready=false forbids downstream engineering release/writers.
  // Geometry/frame/source-ref violations still throw in the strict mapper.
  process.stdout.write(JSON.stringify(doc,null,2)+'\n');
} catch (error) {
  process.stderr.write('UXML_S3_INPUTXML_ERROR: '+String(error?.message||error)+'\n');
  process.exitCode=1;
}
