/**
 * Restraints of an InputXML or a PSI116 XML as rows of contract uxml-axes/1
 * (support.restraint and its additionalRestraints). The strict readers keep the
 * source's own rows next to them. A restraint that cannot be converted stays in the
 * list as NOT_CONVERTED with its reason: the contract makes every converter refuse a
 * kind it does not know, so a support never looks lighter than it is.
 */
import {rowFromCii,rowFromInputXml,rowFromPsi116,rowProblem} from './axes/uxml-axes.mjs';

const RIGID=1e12; // CAESAR and its exporters write about 1.75E+12 for a rigid restraint
const plain=kind=>({kind,frame:'GLOBAL',direction:null,unilateral:false});
const notConverted=reason=>({...plain('NOT_CONVERTED'),reason});
function convert(make){
  try{
    const row=make(),problem=rowProblem(row);
    return problem?notConverted('RESTRAINT_ROW_NOT_ALLOWED: '+problem):row;
  }catch(error){
    if(error?.name!=='UxmlAxesError')throw error;
    return notConverted(error.message);
  }
}
/** A stated number, or null when the field is missing, blank or CAESAR's -1.0101. */
function stated(fields,name){
  const text=String(fields[name]??'').trim(),n=Number(text);
  return text===''||Math.abs(n+1.0101)<1e-5?null:n; // NaN: unreadable, rowProblem refuses it
}
const vectorOf=parts=>parts.every(v=>v===null)?null:
  {x:parts[0]??0,y:parts[1]??0,z:parts[2]??0};

/**
 * One RESTRAINT or HANGER of an InputXML.
 * @param {{type:string,attributes:object}} source tag name and attributes
 * @param {{up:'+Y'|'+Z',numbering:'INPUT_XML'|'CII',stiffnessPerMm:number|null}} rules
 *   stiffnessPerMm: the file's stiffness unit in N/mm, null when it is not known
 */
export function inputXmlSupportRow({type:tag,attributes},{up,numbering,stiffnessPerMm}){
  if(String(tag).toUpperCase()==='HANGER')return plain('HANGER');
  const fields=Object.fromEntries(Object.entries(attributes).map(([k,v])=>[k.toUpperCase(),v]));
  const code=stated(fields,'TYPE'),linked=stated(fields,'CNODE'),stiffness=stated(fields,'STIFFNESS');
  if(linked)return notConverted('RESTRAINT_CONNECTED: holds to node '+linked+', not to the ground');
  const rigid=stiffness===null||stiffness>=RIGID;
  if(!rigid&&stiffnessPerMm===null)return notConverted('RESTRAINT_STIFFNESS_UNIT_UNKNOWN: '+stiffness);
  const direction=vectorOf(['XCOSINE','YCOSINE','ZCOSINE'].map(name=>stated(fields,name)));
  return convert(()=>({
    ...(numbering==='CII'?rowFromCii:rowFromInputXml)(code,direction,up),
    gap:stated(fields,'GAP'),stiffness:rigid?null:stiffness*stiffnessPerMm,
    frictionCoefficient:stated(fields,'FRIC_COEF'),
  }));
}

/**
 * One <Restraint> of a PSI116 XML. fields: the text of its child elements by name.
 * attributes: those of the <Restraint> itself.
 */
export function psi116SupportRow(fields,attributes={}){
  const stiffness=stated(fields,'Stiffness'),gap=stated(fields,'Gap');
  const direction=vectorOf(['X','Y','Z'].map(axis=>stated(fields,'DirectionCosine'+axis)));
  // XML->CII(2019) counts a limit stop without any value as no restraint at all.
  if(/^\s*LIM(IT)?\s*$/i.test(fields.Type??'')&&!stiffness&&!gap&&!direction&&
     !['OriginalText','ResolvedFrom','SideloadRow'].some(name=>fields[name])&&
     !['source','basis','resolvedKey'].some(name=>String(attributes[name]??'').trim()))
    return notConverted('RESTRAINT_EMPTY: a limit stop without values');
  // 0 or nothing: not stated. Any other value has no unit in this format.
  if(stiffness&&!(stiffness>=RIGID))return notConverted('RESTRAINT_STIFFNESS_UNIT_UNKNOWN: '+stiffness);
  return convert(()=>({...rowFromPsi116(fields.Type,direction),
    gap,stiffness:null,frictionCoefficient:stated(fields,'Friction')}));
}

/** The rows of one support as the contract nests them. */
export const supportRestraint=([first,...more])=>
  ({...first,...(more.length&&{additionalRestraints:more})});
