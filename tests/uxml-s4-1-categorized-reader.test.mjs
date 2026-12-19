/** S4.1 synthetic/public test contract; no private model data. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {mkdtempSync,mkdirSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {inputXmlToCategorizedInputXml as categorize} from '../xml-compare/CategorizedInputXmlConverter.js';
import {mapCategorizedInputXmlToUxml as read, UXML_CATEGORIZED_INPUTXML_REFUSALS as R}
  from '../uxml/UxmlCategorizedInputXmlSchemaMapper.js';
import {_testCategorizedSourceStructure} from '../uxml/UxmlCategorizedInputXmlSchemaMapper.js';
import {validateUxmlDocument} from '../uxml/UxmlValidationGate.js';
import {mapCaesarInputXmlToUxmlStrict} from '../uxml/UxmlInputXmlSchemaMapper.js';

const sha=x=>createHash('sha256').update(Buffer.from(x,'utf8')).digest('hex');
const elem=(from,to,line,delta=10,other='')=>
  '<PIPINGELEMENT FROM_NODE="'+from+'" TO_NODE="'+to+'" LINE_ID="'+line+
  '" DELTA_X="'+delta+'" DELTA_Y="-1.010100" DELTA_Z="-1.010100" '+
  'MATERIAL_NAME="STEEL" DIAMETER="100" WALL_THICK="6">'+other+'</PIPINGELEMENT>';
const input=(...elements)=>'<CAESARII XML_TYPE="Input"><PIPINGMODEL JOBNAME="SYNTH">'+elements.join('')+'</PIPINGMODEL></CAESARII>';
const fixture=()=>input(elem('10','20','A'),elem('20','30','B',11));
const run=(original,categorized=categorize(original),opts={})=>read(categorized,{
  originalInputXml:original,fileSha256:sha(original),...opts});
const refused=(result,code)=>{
  assert.equal(result.ok,false);
  assert.equal(result.code,code);
  assert.equal(result.uxml,null,'NO UXML on refusal');
  assert.equal(result.exportAllowed,false);
};
test('S4.1 SOURCE_BOUND unique physical refs, shared gate and no Apply authority',async()=>{
  const original=fixture(),res=await run(original);
  assert.equal(res.ok,true);
  assert.equal(res.status,'SOURCE_BOUND_READ_ONLY');
  assert.equal(res.sourceEquivalent,true);
  assert.equal(res.exportAllowed,false);
  assert.equal(res.uxml.schemaVersion,'uxml-topology-v1');
  assert.equal(res.uxml.sources[0].hash,sha(original));
  assert.deepEqual(res.uxml.components.map(c=>c.sourceRefs[0].recordKey),
    ['E0:F10:T20','E1:F20:T30']);
  for(const c of res.uxml.components){
    assert.equal(c.sourceRefs[0].format,'INPUT_XML');
    assert.equal(c.sourceRefs[0].fileSha256,sha(original));
    assert.equal(c.normalized.geometryAuthority,'NOT_INFERRED');
  }
  assert.equal(res.uxml.validation.qualifiedForApply,false);
  assert.deepEqual(res.gate,validateUxmlDocument(res.uxml),
    'shared UxmlValidationGate ran and is reproducible');
});
test('S4.1 physical ordinal survives regrouping by LINE_ID A/B/A',async()=>{
  const original=input(elem('10','20','A'),elem('20','30','B'),elem('30','40','A'));
  const cat=categorize(original);
  const res=await run(original,cat);
  assert.equal(res.ok,true);
  assert.deepEqual(res.uxml.components.map(c=>c.sourceRefs[0].recordKey),
    ['E0:F10:T20','E2:F30:T40','E1:F20:T30']);
});
test('S4.1 REFUSE wrong SHA before UXML construction',async()=>{
  refused(await run(fixture(),undefined,{fileSha256:'0'.repeat(64)}),R.SOURCE_HASH_MISMATCH);
});
test('S4.1 REFUSE missing measured SHA when original is supplied',async()=>{
  const src=fixture();
  refused(await read(categorize(src),{originalInputXml:src}),R.SOURCE_HASH_REQUIRED);
});
test('S4.1 REFUSE no source match when OriginalElement snapshot is edited',async()=>{
  const src=fixture(),cat=categorize(src).replace('DELTA_X="10"','DELTA_X="999"');
  refused(await run(src,cat),R.RECORD_NO_MATCH);
});
test('S4.1 REFUSE ambiguous byte-identical source records (never guess ordinal)',async()=>{
  const duplicate=elem('10','20','A');
  const src=input(duplicate,duplicate);
  refused(await run(src),R.RECORD_AMBIGUOUS);
});
test('S4.1 REFUSE repeated claim of one source record',async()=>{
  const src=input(elem('10','20','A')),cat=categorize(src);
  const block=cat.match(/<Element\b[\s\S]*?<\/Element>/)[0];
  const repeated=cat.replace(block,block+'\n'+block);
  refused(await run(src,repeated),R.RECORD_CLAIMED_TWICE);
});
test('S4.1 REFUSE unclaimed original record (incomplete categorized input)',async()=>{
  const src=fixture(),cat=categorize(src);
  const removed=cat.replace(/<Element\b[\s\S]*?<\/Element>/,'');
  refused(await run(src,removed),R.RECORD_UNCLAIMED);
});
test('S4.1 REFUSE missing record identity in Categorized element',async()=>{
  const src=fixture(),cat=categorize(src).replace('elementKey="10-&gt;20"','elementKey=""');
  refused(await run(src,cat),R.RECORD_KEY_MISSING);
});
test('S4.1 REFUSE unreviewed derived material change',async()=>{
  const src=fixture(),cat=categorize(src).replace('<MaterialName source="existing-field">STEEL</MaterialName>',
    '<MaterialName source="existing-field">UNREVIEWED</MaterialName>');
  refused(await run(src,cat),R.DERIVED_DIFF);
});
test('S4.1 explicit derived review marker does not become a committed edit',async()=>{
  const src=fixture(),cat=categorize(src).replace('<MaterialName source="existing-field">STEEL</MaterialName>',
    '<MaterialName source="existing-field">REVIEW_ONLY</MaterialName>'+
    '<ReviewMarker kind="DERIVED_DIFFERENCE" disposition="REVIEW_ONLY"/>');
  const res=await run(src,cat);
  assert.equal(res.ok,true);
  assert.equal(res.status,'REVIEW_REQUIRED');
  assert.equal(res.sourceEquivalent,false);
  assert.equal(res.exportAllowed,false);
  assert(res.uxml.components.some(c=>c.rawAttributes.categorized.derivedReviewOnly));
  assert(res.uxml.components[0].rawAttributes.inputXml.rawXml.includes('MATERIAL_NAME="STEEL"'));
});
test('S4.1 REFUSE modified line-level derived projection',async()=>{
  const src=fixture(),cat=categorize(src).replace('<Branchname>A</Branchname>',
    '<Branchname>INVENTED</Branchname>');
  refused(await run(src,cat),R.DERIVED_DIFF);
});
test('S4.1 REFUSE duplicated cross-branch RESTRAINT external evidence',async()=>{
  const restraint='<RESTRAINT NODE="20" TYPE="8" TAG="R1"/>';
  const src=input(elem('10','20','A',10,restraint),elem('20','30','B',11,restraint));
  refused(await run(src),R.EXTERNAL_DUPLICATE);
});
test('S4.1 REFUSE duplicated DISPLACEMENTS and FORCESMOMENTS stanzas',async()=>{
  for(const block of [
    '<DISPLACEMENTS NODE_NUM="20" DX="10"/>',
    '<FORCESMOMENTS NODE_NUM="20" FX="5"/>']){
    const src=input(elem('10','20','A',10,block),elem('20','30','B',11,block));
    refused(await run(src),R.EXTERNAL_DUPLICATE);
  }
});
test('S4.1 REFUSE unknown original header/section lost outside element snapshots',async()=>{
  const src=fixture().replace('<PIPINGMODEL','<OTHER_SECTION UNKNOWN="Y"/><PIPINGMODEL');
  refused(await run(src),R.UNKNOWN_SECTION);
});
test('S4.1 REFUSE malformed or unsupported Categorized schema',async()=>{
  refused(await read('<NotCategorized/>'),R.INVALID_CATEGORY);
  refused(await read(categorize(fixture()).replace('categorized-inputxml/v3','categorized-inputxml/v2')),
    R.INVALID_CATEGORY);
});
test('S4.1 no original is evidence-only NOT_SOURCE_EQUIVALENT and gate is not bypassed',async()=>{
  const res=await read(categorize(fixture()));
  assert.equal(res.ok,true);
  assert.equal(res.status,'NOT_SOURCE_EQUIVALENT');
  assert.equal(res.sourceEquivalent,false);
  assert.equal(res.exportAllowed,false);
  assert.equal(res.uxml.components.length,0,'no counterfeit sourceRefs');
  assert.equal(res.evidence.length,2);
  assert.equal(res.uxml.categorized.status,'NOT_SOURCE_EQUIVALENT');
  assert.equal(res.uxml.validation.ready,false,'source-unbound evidence is never admission-ready');
  assert.equal(res.uxml.validation.gateReady,res.gate.ready,
    'preserve the shared gate result without inventing admission authority');
});
test('S4.1 enriched is marker metadata and never a new input profile',async()=>{
  const src=fixture(),res=await run(src);
  assert.equal(res.ok,true);
  assert(res.uxml.categorized.enrichedSignals.includes('LINE_ID'));
  assert.equal(res.uxml.sources[0].format,'INPUT_XML');
});
test('S4.1 originalBytes SHA covers exact BOM and CRLF bytes',async()=>{
  const src='\ufeff'+fixture().replace(/></g,'>\r\n<');
  const bytes=Buffer.from(src,'utf8'),cat=categorize(src);
  const res=await read(cat,{originalBytes:bytes,fileSha256:createHash('sha256').update(bytes).digest('hex')});
  assert.equal(res.ok,true);
  assert.equal(res.uxml.components.length,2);
});
test('S4.1 public GRE/PLB314 categorized evidence-only, no source equivalence invention',async()=>{
  for(const [file,count] of [['GREInputxml.xml',100],['PLB314Inputxml.xml',53]]){
    const original=await readFile(new URL('../docs/'+file,import.meta.url),'utf8');
    const cat=categorize(original,{sourceName:file});
    const res=await read(cat);
    assert.equal(res.ok,true,file);
    assert.equal(res.status,'NOT_SOURCE_EQUIVALENT',file);
    assert.equal(res.evidence.length,count,file);
  }
});

test('S4.1 SOURCE_BOUND records agree exactly with strict S3 recordKeys',async()=>{
  const original=input(elem('10','20','A',10),elem('20','30','B',11),elem('30','40','A',12));
  const expected=mapCaesarInputXmlToUxmlStrict(original,{fileSha256:sha(original)});
  const result=await run(original);
  assert.equal(result.ok,true);
  const fromS3=expected.components.map(c=>c.sourceRefs[0].recordKey).sort();
  const fromS41=result.uxml.components.map(c=>c.sourceRefs[0].recordKey).sort();
  assert.deepEqual(fromS41,fromS3);
  assert(result.uxml.components.every(c=>c.sourceRefs[0].fileSha256===sha(original)));
});
test('S4.1 shuffled Elements within one Line still bind S3 physical ordinals',async()=>{
  const original=input(elem('10','20','A',10),elem('20','30','A',11),elem('30','40','B',12));
  const categorized=categorize(original);
  const blocks=categorized.match(/<Element\b[\s\S]*?<\/Element>/g);
  assert.equal(blocks.length,3);
  const shuffled=categorized.replace(blocks[0],'__S4_SWAP_ELEMENT__')
    .replace(blocks[1],blocks[0]).replace('__S4_SWAP_ELEMENT__',blocks[1]);
  assert.notEqual(shuffled,categorized);
  const result=await run(original,shuffled);
  assert.equal(result.ok,true);
  assert.deepEqual(result.uxml.components.map(c=>c.sourceRefs[0].recordKey),
    ['E1:F20:T30','E0:F10:T20','E2:F30:T40']);
});
test('S4.1 swapped Line groups still bind original source ordinals',async()=>{
  const original=input(elem('10','20','A',10),elem('20','30','B',11),elem('30','40','A',12));
  const categorized=categorize(original);
  const groups=categorized.match(/<Line\b[^>]*>[\s\S]*?<\/Line>/g);
  assert.equal(groups.length,2);
  const swapped=categorized.replace(groups[0],'__S4_SWAP_LINE__')
    .replace(groups[1],groups[0]).replace('__S4_SWAP_LINE__',groups[1]);
  assert.notEqual(swapped,categorized);
  const result=await run(original,swapped);
  assert.equal(result.ok,true);
  assert.deepEqual(result.uxml.components.map(c=>c.sourceRefs[0].recordKey),
    ['E1:F20:T30','E0:F10:T20','E2:F30:T40']);
});
test('S4.1 ACCEPT public PLB314 original with non-row UNITS after physical rows',async()=>{
  const original=await readFile(new URL('../docs/PLB314Inputxml.xml',import.meta.url),'utf8');
  const cat=categorize(original,{sourceName:'public-PLB314'});
  const result=await run(original,cat);
  assert.equal(result.ok,true,result.code||result.s3Code);
  assert.equal(result.uxml.categorized.boundElementCount,53);
  assert.equal(result.uxml.categorized.originalRecordCount,53);
  assert.equal(result.uxml.components.length,53);
});
test('S4.1 REFUSE invalid original byte encoding',async()=>{
  refused(await read(categorize(fixture()),{
    originalBytes:Uint8Array.from([0xff,0xfe]),fileSha256:'0'.repeat(64),
  }),R.ORIGINAL_ENCODING);
});
test('S4.1 REFUSE contradictory originalBytes and originalInputXml (no silent precedence)',async()=>{
  const original=fixture(),wrong=Buffer.from(original.replace('STEEL','ALLOY'),'utf8');
  refused(await read(categorize(original),{
    originalBytes:wrong,originalInputXml:original,fileSha256:sha(original),
  }),R.ORIGINAL_INPUT_CONFLICT);
});
test('S4.1 matching originalBytes and originalInputXml are accepted',async()=>{
  const original=fixture();
  const res=await read(categorize(original),{
    originalBytes:Buffer.from(original,'utf8'),
    originalInputXml:original,fileSha256:sha(original),
  });
  assert.equal(res.ok,true);
  assert.equal(res.uxml.components.length,2);
});
test('S4.1 REFUSE moved Categorized Element under wrong Line owner',async()=>{
  const original=fixture(),cat=categorize(original);
  const lines=cat.match(/<Line\b[^>]*>[\s\S]*?<\/Line>/g);
  assert.equal(lines.length,2);
  const moved=lines[1].match(/<Element\b[\s\S]*?<\/Element>/)?.[0];
  assert(moved);
  const switched=cat.replace(moved,'').replace('</Line>',moved+'\n</Line>');
  assert.notEqual(switched,cat);
  refused(await run(original,switched),R.RECORD_NO_MATCH);
});
test('S4.1 REFUSE fake ReviewMarker in original snapshot CDATA',async()=>{
  const sourceMarker='<ReviewMarker kind="DERIVED_DIFFERENCE" disposition="REVIEW_ONLY"/>';
  const original=input(elem('10','20','A',10,sourceMarker));
  const cat=categorize(original).replace(
    '<MaterialName source="existing-field">STEEL</MaterialName>',
    '<MaterialName source="existing-field">UNREVIEWED</MaterialName>');
  refused(await run(original,cat),R.DERIVED_DIFF);
});
test('S4.1 carries known root and PIPINGMODEL attributes only as source witness',async()=>{
  const original=fixture().replace('<CAESARII XML_TYPE="Input">',
    '<CAESARII XML_TYPE="Input" VENDOR="SYNTHETIC">')
    .replace('JOBNAME="SYNTH"','JOBNAME="SYNTH" CUSTOM="SOURCE_ONLY"');
  const result=await run(original);
  assert.equal(result.ok,true);
  assert(result.uxml.sources[0].sourceText.includes('VENDOR="SYNTHETIC"'));
  assert(result.uxml.sources[0].sourceText.includes('CUSTOM="SOURCE_ONLY"'));
});
// The shared gate is a dependency rather than user-overridable policy.
// This negative test uses an isolated temporary copy of the real gate module
// with a forced failing verdict; it cannot weaken the shipped gate.
test('S4.1 REFUSE source-bound output on failed shared UxmlValidationGate',async()=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const dir=mkdtempSync(join(tmpdir(),'uxml-s4-1-gate-refusal-'));
  try{
    for(const folder of ['uxml','uxml/axes','xml-compare','utils'])mkdirSync(join(dir,folder));
    for(const file of [
      'uxml/UxmlCategorizedInputXmlSchemaMapper.js','uxml/UxmlInputXmlSourceStructure.js','uxml/UxmlConstants.js',
      'uxml/UxmlTypes.js','uxml/UxmlValidationGate.js',
      'uxml/UxmlInputXmlSchemaMapper.js','uxml/UxmlInputXmlSourceFields.js','uxml/axes/uxml-axes.mjs','uxml/UxmlSupportRows.js','uxml/UxmlInputXmlDeltaGraph.js',
      'utils/line-no-metadata.js',
      'xml-compare/CategorizedInputXmlConverter.js',
      'xml-compare/XmlCompareCoordinateSideload.js',
      'xml-compare/XmlCompareCoordinateDiagnostics.js',
    ])copyFileSync(join(root,file),join(dir,file));
    writeFileSync(join(dir,'package.json'),'{"type":"module"}\n');
    const gatePath=join(dir,'uxml/UxmlValidationGate.js');
    const gateSource=readFileSync(gatePath,'utf8').replace(/\r\n/g,'\n');
    const seam='  return finalizeReport(report);\n}\n\nexport const runUxmlValidationGate = validateUxmlDocument;';
    assert.equal(gateSource.split(seam).length-1,1,'one final shared gate seam');
    writeFileSync(gatePath,gateSource.replace(seam,
      "  const result=finalizeReport(report);\n"+
      "  return {...result,ready:false,blockers:[{code:'SYNTHETIC_GATE_BLOCKER'}]};\n"+
      "}\n\nexport const runUxmlValidationGate = validateUxmlDocument;"));
    writeFileSync(join(dir,'probe.mjs'),[
      "import {createHash} from 'node:crypto';",
      "import {inputXmlToCategorizedInputXml as categorize} from './xml-compare/CategorizedInputXmlConverter.js';",
      "import {mapCategorizedInputXmlToUxml as reader, UXML_CATEGORIZED_INPUTXML_REFUSALS as R} from './uxml/UxmlCategorizedInputXmlSchemaMapper.js';",
      'const original='+JSON.stringify(fixture())+';',
      "const fileSha256=createHash('sha256').update(original).digest('hex');",
      "const res=await reader(categorize(original),{originalInputXml:original,fileSha256});",
      "if(res.ok!==false||res.uxml!==null||res.code!==R.GATE_REJECTED||res.exportAllowed!==false)",
      "  throw Error('Shared gate failure was not refused with NULL UXML: '+JSON.stringify(res));",
    ].join('\n')+'\n');
    const p=spawnSync(process.execPath,['probe.mjs'],{
      cwd:dir,encoding:'utf8',timeout:45000,
      env:Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='NODE_TEST_CONTEXT')),
    });
    assert.equal(p.status,0,p.stdout+'\n'+p.stderr);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('S4.1 REFUSE unclosed middle PIPINGELEMENT ending in self-closing RIGID child',async()=>{
  const open=elem('10','20','A',10).replace('</PIPINGELEMENT>','<RIGID WEIGHT="1"/>');
  const original=input(open,elem('20','30','B',10));
  const cat=categorize(original);
  refused(await run(original,cat),R.ORIGINAL_STRUCTURE);
});
test('S4.1 REFUSE unclosed middle with misleading balanced end-tag count',async()=>{
  const open=elem('10','20','A',10).replace('</PIPINGELEMENT>','<RIGID WEIGHT="1"/>');
  const original=input(open,elem('20','30','B',10)).replace(
    '</PIPINGMODEL>','</PIPINGELEMENT></PIPINGMODEL>');
  assert.equal((original.match(/<PIPINGELEMENT\b/g)||[]).length,2);
  assert.equal((original.match(/<\/PIPINGELEMENT>/g)||[]).length,2);
  refused(await run(original,categorize(original)),R.ORIGINAL_STRUCTURE);
});
test('S4.1 REFUSE comment-hidden PIPINGELEMENT when strict S3 refuses',async()=>{
  const hidden='<PIPINGELEMENT FROM_NODE="60" TO_NODE="70" LINE_ID="H"></PIPINGELEMENT>';
  const original=input(elem('10','20','A',10),'<!--'+hidden+'-->',elem('20','30','B',10));
  assert.throws(()=>mapCaesarInputXmlToUxmlStrict(original,{fileSha256:sha(original)}),
    /INPUT_XML_/,'precondition: strict S3 refuses this original');
  const result=await run(original,categorize(original));
  refused(result,R.ORIGINAL_STRUCTURE);
  assert.equal(result.uxml,null,'structural rejection must precede independent S3');
});
test('S4.1 REFUSE key mismatch against independent strict S3 set',async()=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const dir=mkdtempSync(join(tmpdir(),'uxml-s4-1-s3-keys-'));
  try{
    for(const folder of ['uxml','xml-compare','utils'])mkdirSync(join(dir,folder));
    for(const file of [
      'uxml/UxmlCategorizedInputXmlSchemaMapper.js','uxml/UxmlInputXmlSourceStructure.js','uxml/UxmlConstants.js',
      'uxml/UxmlTypes.js','uxml/UxmlValidationGate.js',
      'xml-compare/CategorizedInputXmlConverter.js',
      'xml-compare/XmlCompareCoordinateSideload.js',
      'xml-compare/XmlCompareCoordinateDiagnostics.js',
    ])copyFileSync(join(root,file),join(dir,file));
    // Fault injected into disposable S3 witness ONLY, not S3 product behavior.
    writeFileSync(join(dir,'uxml/UxmlInputXmlSchemaMapper.js'),
      'export function mapCaesarInputXmlToUxmlStrict(){return {components:['+
      '{sourceRefs:[{recordKey:"E0:F10:T20"}]},'+
      '{sourceRefs:[{recordKey:"E1:F20:T999"}]}]};}\n');
    writeFileSync(join(dir,'package.json'),'{"type":"module"}\n');
    writeFileSync(join(dir,'probe.mjs'),[
      "import {createHash} from 'node:crypto';",
      "import {inputXmlToCategorizedInputXml as categorize} from './xml-compare/CategorizedInputXmlConverter.js';",
      "import {mapCategorizedInputXmlToUxml as reader, UXML_CATEGORIZED_INPUTXML_REFUSALS as R} from './uxml/UxmlCategorizedInputXmlSchemaMapper.js';",
      'const original='+JSON.stringify(fixture())+';',
      "const fileSha256=createHash('sha256').update(original).digest('hex');",
      "const res=await reader(categorize(original),{originalInputXml:original,fileSha256});",
      "if(res.ok!==false||res.uxml!==null||res.code!==R.S3_KEY_MISMATCH||res.exportAllowed!==false)",
      "  throw Error('Strict S3 key-set mismatch not refused: '+JSON.stringify(res));",
    ].join('\n')+'\n');
    const p=spawnSync(process.execPath,['probe.mjs'],{
      cwd:dir,encoding:'utf8',timeout:45000,
      env:Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='NODE_TEST_CONTEXT')),
    });
    assert.equal(p.status,0,p.stdout+'\n'+p.stderr);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


const scanOriginal=_testCategorizedSourceStructure.scanOriginalInputXmlStructure;
const structureRefusal=async(original,cat=categorize(original))=>{
  assert.equal(scanOriginal(original),null,'source tokenizer must reject untrusted markup');
  refused(await run(original,cat),R.ORIGINAL_STRUCTURE);
};

test('S4.1 STRUCTURE REFUSE complete commented row with real sibling and S3-accepted bytes',async()=>{
  const hidden=elem('30','40','A',13);
  const original=input(elem('10','20','A',10),'<!-- '+hidden+' -->');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE only PIPINGELEMENT contained in comment',async()=>{
  const original=input('<!--'+elem('10','20','A',10)+'-->');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE complete PIPINGELEMENT inside XML processing instruction',async()=>{
  const hidden=elem('30','40','B',12);
  const original=input(elem('10','20','A',10),'<?source '+hidden+' ?>');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE only-row processing instruction before model child',async()=>{
  const original=input('<?source '+elem('10','20','A',10)+' ?>');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE row after closed CAESARII root',async()=>{
  const original=fixture()+elem('30','40','C',12);
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE row between PIPINGMODEL end and CAESARII end',async()=>{
  const original=fixture().replace('</PIPINGMODEL>',
    '</PIPINGMODEL>'+elem('30','40','C',12));
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE nested row under a model wrapper',async()=>{
  const original=input('<WRAPPER>'+elem('10','20','A',10)+'</WRAPPER>');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE PIPINGELEMENT text inside CDATA',async()=>{
  const original=input(elem('10','20','A',10),
    '<![CDATA['+elem('30','40','B',12)+']]>');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE PIPINGELEMENT text inside DOCTYPE internal subset',async()=>{
  const original='<!DOCTYPE CAESARII [<!ENTITY inspect '+
    "'"+'<PIPINGELEMENT FROM_NODE="99" TO_NODE="100" />'+"'"+'>]>'+
    fixture();
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE extra second CAESARII root and second model',async()=>{
  const secondRoot=fixture()+fixture();
  const secondModel=fixture().replace('</CAESARII>',
    '<PIPINGMODEL>'+elem('30','40','C',10)+'</PIPINGMODEL></CAESARII>');
  await structureRefusal(secondRoot);
  await structureRefusal(secondModel);
});
test('S4.1 STRUCTURE REFUSE malformed tag balance despite close-tag totals',async()=>{
  const original=input(elem('10','20','A',10).replace('</PIPINGELEMENT>',
    '</SOMETHING></PIPINGELEMENT>'));
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE non-whitespace after root, allow trailing comments only',async()=>{
  await structureRefusal(fixture()+'garbage');
  const valid=fixture()+'<!-- trailing note without source tags -->';
  const tokens=scanOriginal(valid);
  assert.equal(tokens?.length,2);
  const result=await run(valid);
  assert.equal(result.ok,true);
  assert.deepEqual(result.uxml.components.map(c=>c.sourceRefs[0].recordKey),
    ['E0:F10:T20','E1:F20:T30']);
});
test('S4.1 null and undefined options become evidence-only defaults, no TypeError',async()=>{
  const cat=categorize(fixture());
  for(const options of [undefined,null]){
    const res=await read(cat,options);
    assert.equal(res.ok,true);
    assert.equal(res.status,'NOT_SOURCE_EQUIVALENT');
    assert.equal(res.sourceEquivalent,false);
    assert.equal(res.exportAllowed,false);
    assert.equal(res.uxml.components.length,0);
  }
});


test('S4.1 STRUCTURE REFUSE mismatched model closing tag even with plausible record',async()=>{
  const original=fixture().replace('</PIPINGMODEL>','</NOT_PIPINGMODEL>');
  await structureRefusal(original);
});
test('S4.1 STRUCTURE REFUSE missing FROM_NODE after valid lexical parse',async()=>{
  const original=input(elem('10','20','A',10).replace('FROM_NODE="10"','FROM_NODE=""'));
  const cat=categorize(original);
  assert.equal(scanOriginal(original)?.length,1,'lexically well-formed but invalid source identity');
  refused(await run(original,cat),R.ORIGINAL_STRUCTURE);
});
test('S4.1 REFUSE when strict S3 reader throws even though lexical source is valid',async()=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const dir=mkdtempSync(join(tmpdir(),'uxml-s4-1-s3-throws-'));
  try{
    for(const folder of ['uxml','xml-compare','utils'])mkdirSync(join(dir,folder));
    for(const file of [
      'uxml/UxmlCategorizedInputXmlSchemaMapper.js','uxml/UxmlInputXmlSourceStructure.js','uxml/UxmlConstants.js',
      'uxml/UxmlTypes.js','uxml/UxmlValidationGate.js',
      'xml-compare/CategorizedInputXmlConverter.js',
      'xml-compare/XmlCompareCoordinateSideload.js',
      'xml-compare/XmlCompareCoordinateDiagnostics.js',
    ])copyFileSync(join(root,file),join(dir,file));
    // Fault-injected disposable strict S3 witness. Shipped S3 is unchanged.
    writeFileSync(join(dir,'uxml/UxmlInputXmlSchemaMapper.js'),
      'export function mapCaesarInputXmlToUxmlStrict(){throw Error("INPUT_XML_SYNTHETIC_REFUSAL:E0");}\n');
    writeFileSync(join(dir,'package.json'),'{"type":"module"}\n');
    writeFileSync(join(dir,'probe.mjs'),[
      "import {createHash} from 'node:crypto';",
      "import {inputXmlToCategorizedInputXml as categorize} from './xml-compare/CategorizedInputXmlConverter.js';",
      "import {mapCategorizedInputXmlToUxml as reader, UXML_CATEGORIZED_INPUTXML_REFUSALS as R} from './uxml/UxmlCategorizedInputXmlSchemaMapper.js';",
      'const original='+JSON.stringify(fixture())+';',
      "const fileSha256=createHash('sha256').update(original).digest('hex');",
      "const res=await reader(categorize(original),{originalInputXml:original,fileSha256});",
      "if(res.ok!==false||res.uxml!==null||res.code!==R.S3_REFUSED||",
      "res.s3Code!=='INPUT_XML_SYNTHETIC_REFUSAL')",
      "throw Error('Strict S3 exception not refused with null UXML: '+JSON.stringify(res));",
    ].join('\n')+'\n');
    const p=spawnSync(process.execPath,['probe.mjs'],{
      cwd:dir,encoding:'utf8',timeout:45000,
      env:Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='NODE_TEST_CONTEXT')),
    });
    assert.equal(p.status,0,p.stdout+'\n'+p.stderr);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('S4.1 SHARED REFUSE duplicate XML attributes before source binding',async()=>{
  const original=fixture().replace('FROM_NODE="10"','FROM_NODE="10" FROM_NODE="10"');
  assert.equal(scanOriginal(original),null,'duplicate attribute is not well-formed XML');
});
test('S4.1 SHARED REFUSE raw less-than in attribute before source binding',async()=>{
  const original=fixture().replace('FROM_NODE="10"','FROM_NODE="10<20"');
  assert.equal(scanOriginal(original),null,'raw < is forbidden even inside a quoted attribute');
});
test('S4.1 SHARED REFUSE reserved xml-foo PI target',async()=>{
  const original='<?xml-foo?>'+fixture();
  assert.equal(scanOriginal(original),null,'reserved xml-prefix PI is not an XML declaration');
});


// Public, repository-committed originals only. No private Owner files.
const S41_REAL_INPUTXML_SAMPLES=[
  {path:'docs/GREInputxml.xml',count:100},
  {path:'docs/PLB314Inputxml.xml',count:53},
  {path:'opt/mock-xml.xml',count:244},
  {path:'converters/scripts/pdf_inputxml_profile_bm_cii.xml',count:40},
];
for(const sample of S41_REAL_INPUTXML_SAMPLES){
  test('S4.1 ACCEPT real CAESAR with UNITS: '+sample.path,async()=>{
    const original=readFileSync(new URL('../'+sample.path,import.meta.url),'utf8');
    const categorized=categorize(original,{sourceName:sample.path});
    const strict=mapCaesarInputXmlToUxmlStrict(original,{fileSha256:sha(original)});
    const res=await run(original,categorized);
    assert.equal(res.ok,true,sample.path+': '+(res.code||res.s3Code||res.status));
    assert.equal(res.status,'SOURCE_BOUND_READ_ONLY',sample.path);
    assert.equal(res.sourceEquivalent,true,sample.path);
    assert.equal(res.exportAllowed,false,sample.path);
    assert.equal(res.uxml.categorized.boundElementCount,sample.count);
    assert.equal(res.uxml.categorized.originalRecordCount,sample.count);
    assert.equal(res.uxml.components.length,sample.count);
    assert.equal(strict.components.length,sample.count);
    assert.equal(res.uxml.sources[0].sourceText,original,'original source witness unchanged');
    assert.equal(res.uxml.sources[0].hash,sha(original));
    const keys=res.uxml.components.map(c=>c.sourceRefs[0].recordKey);
    const strictKeys=strict.components.map(c=>c.sourceRefs[0].recordKey);
    assert.deepEqual([...keys].sort(),[...strictKeys].sort(),sample.path+' S3 key set');
    assert.equal(new Set(keys).size,sample.count,sample.path+' unique physical one-to-one');
    const ordinals=res.uxml.components.map(c=>c.sourceRefs[0].elementIndex);
    assert.deepEqual([...ordinals].sort((a,b)=>a-b),
      Array.from({length:sample.count},(_,i)=>i),
      sample.path+' contiguous physical ordinals without UNITS offset');
    assert(res.uxml.components.every(c=>
      c.sourceRefs[0].fileSha256===sha(original)&&
      c.sourceRefs[0].format==='INPUT_XML'&&
      c.normalized.geometryAuthority==='NOT_INFERRED'));
  });
}
test('S4.1 ACCEPT UNITS before vs after PIPINGELEMENT rows, same S3 physical recordKeys',async()=>{
  const units='<UNITS><LENGTH LABEL="mm." FACTOR="1.000000"/></UNITS>';
  for(const placement of ['before','after']){
    const original=input(...(placement==='before'
      ? [units,elem('10','20','A',10),elem('20','30','B',11)]
      : [elem('10','20','A',10),elem('20','30','B',11),units]));
    const result=await run(original);
    assert.equal(result.ok,true,placement+': '+(result.code||result.s3Code));
    assert.equal(result.uxml.categorized.boundElementCount,2);
    assert.equal(result.uxml.categorized.originalRecordCount,2);
    assert.deepEqual(result.uxml.components.map(c=>c.sourceRefs[0].recordKey),
      ['E0:F10:T20','E1:F20:T30']);
    const strict=mapCaesarInputXmlToUxmlStrict(original,{fileSha256:sha(original)});
    assert.deepEqual(result.uxml.components.map(c=>c.sourceRefs[0].recordKey),
      strict.components.map(c=>c.sourceRefs[0].recordKey));
  }
});
test('S4.1 REFUSE physical PIPINGELEMENT nested inside UNITS sibling',async()=>{
  const nested='<UNITS>'+elem('70','80','C',12)+'</UNITS>';
  const original=input(elem('10','20','A',10),nested,elem('20','30','B',11));
  refused(await run(original,categorize(fixture())),R.ORIGINAL_STRUCTURE);
});
test('S4.1 REFUSE comment-hidden PIPINGELEMENT inside UNITS sibling',async()=>{
  const units='<UNITS><!-- '+elem('70','80','C',12)+' --></UNITS>';
  const original=input(elem('10','20','A',10),units,elem('20','30','B',11));
  refused(await run(original,categorize(fixture())),R.ORIGINAL_STRUCTURE);
});

test('S4.1 REFUSE forged UNITS suffix in last converter-carried OriginalElement',async()=>{
  const original=readFileSync(new URL('../docs/PLB314Inputxml.xml',import.meta.url),'utf8');
  const cat=categorize(original);
  assert(cat.includes('<UNITS>'),'public PLB314 tail is carried by legacy S4.0 CDATA');
  const forged=cat.replace('<UNITS>','<UNITS FORGED_SOURCE="Y">');
  assert.notEqual(forged,cat);
  refused(await run(original,forged),R.RECORD_NO_MATCH);
});

test('S4.1 REFUSE harvested stanza inside non-record UNITS sibling',async()=>{
  for(const tag of ['RESTRAINT','DISPLACEMENTS','FORCESMOMENTS','ALLOWABLESTRESS',
    'BEND','RIGID','FLANGES','SIF']){
    const source=input('<UNITS><'+tag+' NODE="20" VALUE="1"/></UNITS>',
      elem('10','20','A'),elem('20','30','B'));
    refused(await run(source,categorize(source)),R.UNKNOWN_SECTION);
  }
});
test('S4.1 REFUSE unknown UNITS-X sibling (must not strip as UNITS)',async()=>{
  const source=input('<UNITS-X/>',elem('10','20','A'),elem('20','30','B'));
  refused(await run(source,categorize(source)),R.UNKNOWN_SECTION);
});
