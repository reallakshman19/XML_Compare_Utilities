/**
 * CAESAR II v14 InputXML source field API: source-field/v1.
 * Strict-S3 and original-byte patcher use one normalized field lookup.
 * Keep raw, XML-decoded, numeric identifiers distinct with original spans.
 */
import {inputXmlUp} from './axes/uxml-axes.mjs';
import {scanOriginalInputXmlStructure} from './UxmlInputXmlSourceStructure.js';
export const INPUT_XML_SOURCE_FIELD_SCHEMA='input-xml-source-field/v1';
const MAX_DECIMAL=128;
const MAX_POWER=128;
const MAX_SAFE=BigInt(Number.MAX_SAFE_INTEGER);
const XML_VALUE_RE=/^\s*\+?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?\s*$/;
const ENTITIES=Object.freeze({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"});
const XML_INVALID_CP=cp=>cp===0||cp>0x10ffff||(cp>=0xd800&&cp<=0xdfff)||
  (cp<0x20&&cp!==0x9&&cp!==0xa&&cp!==0xd);
const error=(code,detail={})=>Object.assign(new Error(code),{code,detail});
const guard=(condition,code,detail)=>{if(!condition)throw error(code,detail);};
const decimalSource=s=>typeof s==='string'&&XML_VALUE_RE.test(s);
export function exactNodeId(value,{sentinel=false}={}){
  if(typeof value==='number'){
    guard(Number.isSafeInteger(value)&&value>0,'INPUT_XML_NODE_IDENTITY_INVALID');
    return String(value);
  }
  guard(typeof value==='string','INPUT_XML_NODE_IDENTITY_INVALID');
  const v=value.trim();
  if(sentinel&&v==='-1.010100')return null;
  guard(v.length>0&&v.length<=MAX_DECIMAL&&decimalSource(v),'INPUT_XML_NODE_IDENTITY_INVALID',
    {value:v.slice(0,48)});
  const m=v.match(XML_VALUE_RE);
  const integer=m[1]??'0',fraction=m[2]??m[3]??'';
  const digits=(integer+fraction).replace(/^0+/,'')||'0';
  const exponent=Number(m[4]||0);
  guard(Number.isInteger(exponent)&&Math.abs(exponent)<=MAX_POWER&&
    digits.length<=MAX_DECIMAL,'INPUT_XML_NODE_IDENTITY_INVALID');
  const shift=exponent-fraction.length;
  guard(Math.abs(shift)<=MAX_POWER,'INPUT_XML_NODE_IDENTITY_INVALID');
  let whole;
  if(shift>=0)whole=BigInt(digits)*10n**BigInt(shift);
  else{
    const divisor=10n**BigInt(-shift),raw=BigInt(digits);
    guard(raw%divisor===0n,'INPUT_XML_NODE_IDENTITY_INVALID');
    whole=raw/divisor;
  }
  guard(whole>0n&&whole<=MAX_SAFE,'INPUT_XML_NODE_IDENTITY_INVALID');
  return whole.toString();
}
export function xmlDecode(raw){
  guard(typeof raw==='string','INPUT_XML_NODE_ENTITY_UNSUPPORTED');
  let out='';
  for(let i=0;i<raw.length;){
    if(raw[i]!=='&'){
      const cp=raw.codePointAt(i);
      guard(!XML_INVALID_CP(cp),'INPUT_XML_NODE_ENTITY_UNSUPPORTED');
      out+=String.fromCodePoint(cp);i+=cp>0xffff?2:1;continue;
    }
    const close=raw.indexOf(';',i+1);
    guard(close>=0&&close-i<=20,'INPUT_XML_NODE_ENTITY_UNSUPPORTED');
    const name=raw.slice(i+1,close);
    let decoded;
    if(Object.hasOwn(ENTITIES,name))decoded=ENTITIES[name];
    else{
      const hex=/^#x([0-9a-fA-F]+)$/.exec(name);
      const dec=/^#([0-9]+)$/.exec(name);
      guard(Boolean(hex||dec),'INPUT_XML_NODE_ENTITY_UNSUPPORTED',{entity:name});
      const cp=Number(hex?parseInt(hex[1],16):Number(dec[1]));
      guard(Number.isSafeInteger(cp)&&!XML_INVALID_CP(cp),
        'INPUT_XML_NODE_ENTITY_UNSUPPORTED',{entity:name});
      decoded=String.fromCodePoint(cp);
    }
    out+=decoded;i=close+1;
  }
  return out;
}

/** Preserve S3's existing nonempty, trimmed attribute lookup semantics. */
export function sourceFieldValue(attrs,...names){
  for(const name of names){
    if(attrs?.[name]!=null&&String(attrs[name]).trim())return String(attrs[name]).trim();
    const key=Object.keys(attrs||{}).find(k=>k.toUpperCase()===String(name).toUpperCase());
    if(key&&String(attrs[key]).trim())return String(attrs[key]).trim();
  }
  return '';
}
/** Exact field read for S3 object or lexical array with original byteRange. */
export function readInputXmlSourceField(attributes,name,{node=false,sentinel=false}={}){
  const key=String(name).toUpperCase();
  let selected;
  if(Array.isArray(attributes)){
    const found=attributes.filter(a=>(a.field||a.name||'').toUpperCase()===key);
    guard(found.length<=1,'INPUT_XML_UNKNOWN_NODE_CARRIER',{field:key,reason:'duplicate'});
    selected=found[0]||null;
  }else{
    const keys=Object.keys(attributes||{}).filter(k=>k.toUpperCase()===key);
    guard(keys.length<=1,'INPUT_XML_UNKNOWN_NODE_CARRIER',{field:key,reason:'duplicate'});
    selected=keys.length?{name:keys[0],raw:String(attributes[keys[0]])}:null;
  }
  if(!selected)return null;
  const raw=selected.raw,decoded=selected.decoded??xmlDecode(raw);
  return {
    schema:INPUT_XML_SOURCE_FIELD_SCHEMA,field:key,spelling:selected.name,
    raw,decoded,numericId:node?exactNodeId(decoded,{sentinel}):null,
    byteRange:selected.byteRange??null,quote:selected.quote??null,
  };
}
const attributesOf=raw=>Object.fromEntries(
  [...raw.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map(m=>[m[1].toUpperCase(),m[2]??m[3]]));
const statedNumber=text=>{
  const n=Number(text);
  return String(text??'').trim()===''||!Number.isFinite(n)||Math.abs(n+1.0101)<1e-5?null:n;
};
/** Why a document gets no header.axes. The reader also puts the code in doc.diagnostics. */
export const INPUT_XML_AXES_CODES=Object.freeze({
  UP:'INPUT_XML_AXES_UP_NOT_STATED',UNIT:'INPUT_XML_AXES_LENGTH_NOT_MM',
});
// converters/scripts/xml_to_inputxml_debug.py writes Y-up deltas under a header that says
// north is Y. Other files can carry the same SOURCE text, so its header must match too.
const isXmlToCiiDebugExport=(root,model)=>
  /^XML-(?:>|&gt;)CII enriched InputXML debug export$/.test(root.SOURCE??'')&&
  !('NORTH_X' in model)&&statedNumber(model.NORTH_Y)===1&&statedNumber(model.NORTH_Z)===0;
/**
 * Which way is up in an InputXML: from NORTH_X/Y/Z, else from its one-way rests.
 * Reads only tags that the structural scanner admits, and only restraints with a node.
 * @param {string} xmlText
 * @returns {{up:'+Y'|'+Z',plantNorth:string|null,problem:string|null,restraints:object}}
 *   problem: a code of INPUT_XML_AXES_CODES when the file must not get a header.axes.
 *   Without a stated axis, up is the old assumption (Y up). restraints: whose type numbers
 *   the file uses, and its stiffness unit in N/mm (null: not known).
 */
export function inputXmlSourceAxes(xmlText){
  let root={},model={},length=null,stiff=null;
  const types=[];
  const admitted=scanOriginalInputXmlStructure(String(xmlText??''),{onTag(name,raw,frames){
    if(!frames.length)root=attributesOf(raw);
    else if(name==='PIPINGMODEL')model=attributesOf(raw);
    else if(name==='LENGTH'&&frames.at(-1).name==='UNITS')length=attributesOf(raw);
    else if(name==='TRANS_STIFF'&&frames.at(-1).name==='UNITS')stiff=attributesOf(raw);
    else if(name==='RESTRAINT'&&frames[2]?.name==='PIPINGELEMENT'){
      const {NODE,TYPE}=attributesOf(raw);
      if(statedNumber(NODE)!==null)types.push(statedNumber(TYPE));
    }
  }});
  const restraints={numbering:'INPUT_XML',
    stiffnessPerMm:{'N/MM':1,'N/CM':0.1}[(stiff?.LABEL??'').replace(/[\s.]/g,'').toUpperCase()]??null};
  if(!admitted)return {up:'+Y',plantNorth:null,problem:INPUT_XML_AXES_CODES.UP,restraints};
  const unitProblem=length&&!/^\s*mm\.?\s*$/i.test(length.LABEL??'')?INPUT_XML_AXES_CODES.UNIT:null;
  if(isXmlToCiiDebugExport(root,model))
    return {up:'+Y',plantNorth:'-Z',problem:unitProblem,restraints:{...restraints,numbering:'CII'}};
  const north={x:statedNumber(model.NORTH_X),y:statedNumber(model.NORTH_Y),z:statedNumber(model.NORTH_Z)};
  const up=inputXmlUp(north,types),size=Math.hypot(north.x,north.y,north.z);
  const along=Object.keys(north).find(k=>Math.abs(north[k])>0.9999*size);
  return {up:up??'+Y',
    plantNorth:along&&size>0?(north[along]<0?'-':'+')+along.toUpperCase():null,
    problem:up?unitProblem:INPUT_XML_AXES_CODES.UP,restraints};
}
/** The axis a strict document was turned from: its transform says so, also without header.axes. */
export const strictDocumentUp=doc=>doc?.coordinateFrame?.transform==='(X,Y,Z)'?'+Z':'+Y';
/**
 * CAESAR input-frame original X/Y/Z => hub axes, never delta-origin. up: the file's
 * vertical axis. The turn is written out here on purpose, apart from the shared
 * toStored: the solver uses that one, so a fault in either shows as a disagreement.
 */
export function absoluteInputXmlSourceWitness(attributes,endpoint,up){
  const prefix=String(endpoint).toUpperCase();
  guard(prefix==='FROM'||prefix==='TO','INPUT_XML_ALIAS_COORDINATE_UNPROVEN');
  const fields=['X','Y','Z'].map(axis=>readInputXmlSourceField(attributes,prefix+'_'+axis));
  guard(fields.every(Boolean)&&fields.every(f=>
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(f.decoded)&&
    f.decoded.trim()!=='-1.010100'&&Number.isFinite(Number(f.decoded))),
    'INPUT_XML_ALIAS_COORDINATE_UNPROVEN',
    {endpoint:prefix});
  guard(up==='+Y'||up==='+Z','INPUT_XML_ALIAS_COORDINATE_UNPROVEN',{up});
  const [x,y,z]=fields.map(f=>Number(f.decoded));
  return {
    point:up==='+Y'?{x,y:-z,z:y}:{x,y,z},
    evidence:fields.map(f=>({field:f.field,raw:f.raw,byteRange:f.byteRange})),
  };
}
