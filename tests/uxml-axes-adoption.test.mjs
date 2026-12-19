/** XCU's InputXML reader and edit writer follow the UXML axes contract (uxml-axes/1). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mapCaesarInputXmlToUxmlStrict as strict} from '../uxml/UxmlInputXmlSchemaMapper.js';
import {inputXmlSourceAxes} from '../uxml/UxmlInputXmlSourceFields.js';
import {applyUxmlEditOps,UXML_EDIT_OPS_SCHEMA} from '../uxml/UxmlEditOpsPatchBack.js';
import {proveInputXmlSameRunCoincidence} from '../uxml/UxmlInputXmlSameRunCoincidence.js';
import {mapPsi116ToUxml} from '../uxml/UxmlPsi116SchemaMapper.js';
import {ciiFromRow,readAxes,rowFromCii,rowFromPsi116,rowProblem} from '../uxml/axes/uxml-axes.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sha=x=>createHash('sha256').update(Buffer.from(x,'utf8')).digest('hex');
const read=xml=>strict(xml,{fileSha256:sha(xml)});
const NORTH_FOR={Y:'NORTH_X="0" NORTH_Y="0" NORTH_Z="-1"',Z:'NORTH_X="0" NORTH_Y="1" NORTH_Z="0"'};
const triple=(base,p)=>['X','Y','Z'].map((a,i)=>`${base}_${a}="${p[i]}"`).join(' ');
/** points: per element [from, to] in the file's own axes. */
const file=(header,nodes,points,{absolute=true,body=''}={})=>
  '<CAESARII xmlns="COADE" XML_TYPE="Input"><PIPINGMODEL xmlns="" NUMELT="'+points.length+'" '+header+'>'+
  points.map(([a,b],i)=>`<PIPINGELEMENT FROM_NODE="${nodes[i][0]}" TO_NODE="${nodes[i][1]}" `+
    (absolute?triple('FROM',a)+' '+triple('TO',b)+' ':'')+
    triple('DELTA',b.map((v,k)=>v-a[k]))+' DIAMETER="100" WALL_THICK="6">'+(i===0?body:'')+
    '</PIPINGELEMENT>').join('')+
  '<UNITS><LENGTH LABEL="mm." FACTOR="25.400000"/></UNITS></PIPINGMODEL></CAESARII>';
// One model: 1000 east, 2000 up, 3000 north. Plan north is -Z in the Y-up file and +Y in the Z-up file.
const NODES=[[10,20],[20,30],[30,40]];
const chain=p=>p.slice(1).map((b,i)=>[p[i],b]);
const IN_FILE={
  Y:chain([[0,0,0],[1000,0,0],[1000,2000,0],[1000,2000,-3000]]),
  Z:chain([[0,0,0],[1000,0,0],[1000,0,2000],[1000,3000,2000]]),
};
const STORED=[[0,0,0],[1000,0,0],[1000,0,0],[1000,0,2000],[1000,0,2000],[1000,3000,2000]];
const points=doc=>doc.anchors.map(a=>[a.point.x,a.point.y,a.point.z]);

for(const absolute of [true,false])
  test('twins: the Y-up and the Z-up file give the same stored points, absolute='+absolute,()=>{
    for(const up of ['Y','Z']){
      const doc=read(file(NORTH_FOR[up],NODES,IN_FILE[up],{absolute}));
      assert.deepEqual(points(doc),STORED,up);
      assert.deepEqual(doc.ports.map(p=>[p.point.x,p.point.y,p.point.z]),STORED,up);
    }
  });

test('the header says where the numbers came from',()=>{
  const want={Y:{up:'+Y',map:'X,-Z,Y',plantNorth:'-Z'},Z:{up:'+Z',map:'X,Y,Z',plantNorth:'+Y'}};
  for(const up of ['Y','Z']){
    const doc=read(file(NORTH_FOR[up],NODES,IN_FILE[up]));
    assert.deepEqual(doc.header.axes,{version:'uxml-axes/1',
      stored:{id:'PSI116_XYZ_MM',up:'+Z',unit:'mm'},source:{format:'InputXML',...want[up]}});
    assert.equal(readAxes(doc).stated,true);
    assert.equal(doc.coordinateFrame.transform,'('+want[up].map+')');
    assert.equal(doc.inputXml.frameTransform,'('+want[up].map+')');
  }
});

test('north on X: the one-way rests decide; comments, empty values and letter case do not mislead',()=>{
  const rest=t=>`<RESTRAINT NODE="20" TYPE="${t}"/>`,axes=(h,body='')=>inputXmlSourceAxes(file(h,NODES,IN_FILE.Y,{body}));
  const X='NORTH_X="-1" NORTH_Y="0" NORTH_Z="0"';
  assert.deepEqual(axes(X,rest('17.000000')),{up:'+Y',stated:true,plantNorth:'-X'});
  assert.deepEqual(axes(X,rest(18)),{up:'+Z',stated:true,plantNorth:'-X'});
  assert.equal(axes(X).stated,false);
  assert.equal(axes(X,rest(17)+rest(18)).stated,false);
  assert.equal(axes(X,'<!--'+rest(18)+'-->'+rest(17)).stated,true);
  assert.equal(axes('NORTH_X="-1.010100" NORTH_Y="-1.010100" NORTH_Z="-1.010100"').stated,false);
  assert.equal(axes("north_y = '1.0'").up,'+Z');
});

test('a file that does not say which way is up gets no block, and the tool refuses it by name',()=>{
  const xml=file('',NODES,IN_FILE.Y),doc=read(xml);
  assert.equal('axes' in doc.header,false);
  assert.deepEqual(points(doc),STORED,'read as Y up, as before');
  assert.throws(()=>readAxes(doc),{code:'AXES_MISSING_INPUTXML'});
  const dir=mkdtempSync(join(tmpdir(),'uxml-axes-'));
  try{
    const run=text=>{
      writeFileSync(join(dir,'in.xml'),text);
      return spawnSync(process.execPath,['tools/inputxml-to-uxml.mjs',join(dir,'in.xml')],{cwd:root,encoding:'utf8'});
    };
    const refused=run(xml),accepted=run(file(NORTH_FOR.Z,NODES,IN_FILE.Z));
    assert.equal(refused.status,1);assert.equal(refused.stdout,'');
    assert.match(refused.stderr,/AXES_MISSING_INPUTXML/);
    assert.equal(accepted.status,0,accepted.stderr);
    assert.equal(JSON.parse(accepted.stdout).header.axes.source.up,'+Z');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

// Node 40 lies on node 30, 2000 up: merging them is a true coincidence in both files.
const aliasFile=(up,away=0)=>{
  const [first,second,[start,end]]=IN_FILE[up],move=p=>[p[0]+away,p[1],p[2]];
  return file(NORTH_FOR[up],[[10,20],[20,30],[40,50]],[first,second,[move(start),move(end)]]);
};
const merge=xml=>{
  const keys=read(xml).components.map(c=>c.sourceRefs[0])
    .filter(r=>[r.fromNode,r.toNode].some(n=>n==='40'||n==='30')).map(r=>r.recordKey).sort();
  const id='SYNTH-40-30',fileSha256=sha(xml);
  return applyUxmlEditOps(xml,{schema:UXML_EDIT_OPS_SCHEMA,sourceFormat:'INPUT_XML',fileSha256,
    policy:{selected_action_ids:[id],apply_all_safe:false,minimum_confidence:0.95,
      require_no_blocking_plan_actions:true,joint_repairs:[],short_element_requests:[]},
    ops:[{opId:'UXML-OP-'+id,kind:'ALIAS_COINCIDENT_NODE',sourceActionId:id,fileSha256,targets:keys,
      params:[{operation:'ALIAS_NODE',sourceNode:40,canonicalNode:30}]}]},{fileSha256});
};
test('merging two nodes at one point works in a Y-up and in a Z-up file, and is refused 5 mm apart',async()=>{
  for(const up of ['Y','Z']){
    const xml=aliasFile(up),done=await merge(xml);
    assert.equal(done.ok,true,up+' '+JSON.stringify(done.refusals));
    assert.equal(Buffer.from(done.bytes).toString('utf8'),xml.replace('FROM_NODE="40"','FROM_NODE="30"'),up);
    assert.equal((await merge(aliasFile(up,5))).ok,false,up);
  }
});

test('the same-run proof reports its points in stored axes for both files',async()=>{
  const witness=async up=>{
    const xml=file(NORTH_FOR[up],NODES,IN_FILE[up]);
    const r=await proveInputXmlSameRunCoincidence({originalBytes:new TextEncoder().encode(xml),
      fileSha256:sha(xml),sourceNode:'40',canonicalNode:'10'});
    assert.equal(r.status,'NOT_COINCIDENT',JSON.stringify(r));
    return r.sourceWitnesses[0].point;
  };
  assert.deepEqual(await witness('Y'),{x:1000,y:3000,z:2000});
  assert.deepEqual(await witness('Z'),{x:1000,y:3000,z:2000});
});

test('PSI116 XML: Z up is stated, and every restraint of the three bench models is a rest',()=>{
  for(const [name,count] of [['EF05',119],['BM2',6],['RMS-BLOW-1',14]]){
    const xml=readFileSync(join(root,'fixtures/uxml-v2-supports/bench',name+'.xml'),'utf8');
    const doc=mapPsi116ToUxml(xml,{fileSha256:sha(xml)});
    assert.deepEqual([readAxes(doc).source.up,readAxes(doc).source.map],['+Z','X,Y,Z'],name);
    const rows=[...xml.matchAll(/<Restraint>([\s\S]*?)<\/Restraint>/g)].map(([,body])=>{
      const value=tag=>new RegExp('<'+tag+'>\\s*([^<]*?)\\s*<').exec(body)?.[1];
      const [x,y,z]=['X','Y','Z'].map(a=>value('DirectionCosine'+a));
      return rowFromPsi116(value('Type'),x===undefined?null:{x:+x,y:+y,z:+z});
    });
    assert.deepEqual([rows.length,...new Set(rows.map(r=>r.kind+' '+r.direction))],[count,'REST Z'],name);
  }
});

test('GOLDEN-30: 43 restraints written by hand keep their CAESAR type through the rows',()=>{
  const {rows}=JSON.parse(readFileSync(join(root,'tests/fixtures/uxml-axes-golden30-restraints.json'),'utf8'));
  const KIND={ANC:'ANCHOR -',GUI:'GUIDE LATERAL',LIM:'LINESTOP AXIAL','+Y':'REST Z',Y:'REST Z',X:'RESTRAINT X'};
  assert.equal(rows.length,43);
  for(const {node,expected,type,numbers:[x,y,z]} of rows){
    const row=rowFromCii(type,{x,y,z},'+Y');
    assert.equal(rowProblem(row),null,node);
    assert.equal(`${row.kind} ${row.direction??'-'}`,KIND[expected],node+' '+expected);
    assert.equal(row.unilateral,expected==='+Y',node+' '+expected);
    assert.equal(ciiFromRow(row,'+Y'),type,node);
  }
});
