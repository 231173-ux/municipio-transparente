export const CSV_OBLIGATION_COLUMNS=['contribuyente','concepto','periodo','importe','vencimiento','referencia'];
export const MAX_CSV_BYTES=256*1024;
const normalize = value=>value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
export function parseSoles(value) {
  if(typeof value!=='string'||!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim()))throw new Error('El importe debe expresarse en soles, con hasta dos decimales.');
  const [whole,decimal='']=value.trim().replace(',','.').split('.');
  const cents=Number(whole)*100+Number(decimal.padEnd(2,'0'));
  if(!Number.isSafeInteger(cents)||cents<=0||cents>1e9)throw new Error('El importe debe estar entre S/ 0.01 y S/ 10 000 000.00.');
  return cents;
}
function validDate(value) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
// CSV con comillas, saltos de línea y separador de Excel (coma o punto y coma).
export function parseObligationCSV(source) {
  if(typeof source!=='string'||!source.trim())throw new Error('El archivo está vacío.');
  if(new globalThis.TextEncoder().encode(source).length>MAX_CSV_BYTES)throw new Error('El archivo debe pesar como máximo 256 KB.');
  source=source.replace(/^\uFEFF/,'');
  if([...source].some(char=>char==='\ufffd'||char.charCodeAt(0)<32&&!['\t','\r','\n'].includes(char)))throw new Error('Guarda el archivo como CSV UTF-8 e inténtalo de nuevo.');
  const delimiter=source.split(/\r?\n/,1)[0].includes(';')?';':',';
  const records=[];let values=[],value='',quoted=false,closed=false,line=1,startLine=1;
  const field=()=>{values.push(value.trim());value='';closed=false;};
  const row=()=>{field();if(values.some(Boolean))records.push({line:startLine,values});values=[];startLine=line+1;};
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(quoted){if(c==='"'){if(source[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else{value+=c;if(c==='\n')line++;}continue;}
    if(c==='"'){if(value.trim()||closed)throw new Error(`Fila ${line}: revisa las comillas del archivo.`);quoted=true;value='';}
    else if(c===delimiter)field();
    else if(c==='\n'||c==='\r'){if(c==='\r'&&source[i+1]==='\n')i++;row();line++;}
    else{if(closed&&!/\s/.test(c))throw new Error(`Fila ${line}: hay contenido después de una celda entre comillas.`);if(!closed)value+=c;}
  }
  if(quoted)throw new Error('El archivo tiene una celda con comillas sin cerrar.');
  if(value||values.length||closed)row();
  if(!records.length)throw new Error('El archivo está vacío.');
  const headers=records.shift().values.map(v=>normalize(v).toLowerCase());
  if(headers.length!==CSV_OBLIGATION_COLUMNS.length||new Set(headers).size!==headers.length||CSV_OBLIGATION_COLUMNS.some(c=>!headers.includes(c)))throw new Error(`Usa las columnas de la plantilla: ${CSV_OBLIGATION_COLUMNS.join(', ')}.`);
  if(!records.length)throw new Error('Agrega al menos una obligación debajo de los encabezados.');
  if(records.length>100)throw new Error('Cada archivo admite como máximo 100 obligaciones.');
  return records.map(record=>({line:record.line,values:record.values.length===headers.length?Object.fromEntries(headers.map((name,i)=>[name,record.values[i]])):null}));
}
export function reviewObligationCSV(source,taxpayers,concepts) {
  const records=parseObligationCSV(source),rows=[],errors=[],preview=[],references=new Set();
  const people=new Map(taxpayers.map(t=>[normalize(t.reference),t]));
  const available=new Map(concepts.filter(c=>c.status==='VIGENTE').map(c=>[normalize(c.code),c]));
  for(const record of records){
    try{
      const item=record.values;if(!item)throw new Error('La cantidad de columnas no coincide con la plantilla.');
      const taxpayer=people.get(normalize(item.contribuyente)),concept=available.get(normalize(item.concepto));
      if(!taxpayer)throw new Error('La referencia del contribuyente no está en el catálogo disponible.');
      if(!concept)throw new Error('El concepto no está disponible o no está vigente.');
      if(!item.periodo||item.periodo.length>30||/[<>]/.test(item.periodo))throw new Error('El periodo es obligatorio y admite hasta 30 caracteres.');
      if(!validDate(item.vencimiento))throw new Error('Usa una fecha de vencimiento válida con formato AAAA-MM-DD.');
      if(!item.referencia||item.referencia.length>80||/[<>]/.test(item.referencia))throw new Error('La referencia es obligatoria y admite hasta 80 caracteres.');
      const reference=normalize(item.referencia);if(references.has(reference))throw new Error('La referencia se repite dentro del archivo.');references.add(reference);
      const principal=parseSoles(item.importe);
      rows.push({taxpayerId:taxpayer.id,conceptId:concept.id,period:item.periodo,principal,dueDate:item.vencimiento,reference:item.referencia});
      preview.push({line:record.line,taxpayer:taxpayer.reference,concept:concept.name,period:item.periodo,principal,dueDate:item.vencimiento,reference:item.referencia});
    }catch(error){errors.push({line:record.line,message:error.message});}
  }
  return {rows,errors,preview,total:rows.reduce((sum,r)=>sum+r.principal,0),count:records.length};
}
