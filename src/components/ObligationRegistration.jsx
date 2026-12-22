import { useId,useRef,useState } from 'react';
import { CSV_OBLIGATION_COLUMNS,MAX_CSV_BYTES,parseSoles,reviewObligationCSV } from '../../shared/obligationImport.js';
import { municipalRequest,useMunicipalResource,money } from '../services/municipal';
import { Resource,Feedback } from './MunicipalUI';

function downloadTemplate() {
  const url=URL.createObjectURL(new Blob(['\uFEFF'+CSV_OBLIGATION_COLUMNS.join(',')+'\r\n'],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='plantilla-obligaciones.csv';document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function CalendarDate({value}) {
  return <time dateTime={value}>{new Date(`${value}T12:00:00-05:00`).toLocaleDateString('es-PE',{timeZone:'America/Lima'})}</time>;
}
export default function ObligationRegistration({resource}) {
  const taxpayers=useMunicipalResource('/admin/taxpayers?limit=100');
  const concepts=useMunicipalResource('/public/fee-catalog?limit=100');
  const [mode,setMode]=useState('individual');
  const [review,setReview]=useState(null);
  const [fileName,setFileName]=useState('');
  const [busy,setBusy]=useState(false);
  const [reading,setReading]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const input=useRef(null),lock=useRef(false),fileVersion=useRef(0),id=useId();
  const available=concepts.data?.filter(item=>item.status==='VIGENTE')||[];
  function changeMode(next) { if(lock.current||reading)return;setMode(next);setError('');setMessage('');setConfirmed(false); }
  async function selectFile(event) {
    const version=++fileVersion.current,file=event.target.files?.[0];setReview(null);setError('');setMessage('');setConfirmed(false);setFileName(file?.name||'');
    if(!file)return;
    setReading(true);
    try{
      if(!/\.csv$/i.test(file.name)||!file.size||file.size>MAX_CSV_BYTES)throw new Error('Selecciona un archivo CSV UTF-8 con contenido, de hasta 256 KB.');
      const result=reviewObligationCSV(await file.text(),taxpayers.data||[],available);
      if(version===fileVersion.current)setReview(result);
    }catch(problem){if(version===fileVersion.current)setError(problem.message);}
    finally{if(version===fileVersion.current)setReading(false);}
  }
  async function submit(event) {
    event.preventDefault();if(lock.current||reading)return;
    const form=event.currentTarget,values=Object.fromEntries(new FormData(form));setError('');setMessage('');
    try{
      const rows=mode==='csv'?review?.rows:[{taxpayerId:values.taxpayerId,conceptId:values.conceptId,period:values.period.trim(),principal:parseSoles(values.amount),dueDate:values.dueDate,reference:values.reference.trim()}];
      if(!rows?.length||mode==='csv'&&review.errors.length)throw new Error('Corrige los errores del archivo antes de registrar la carga.');
      if(mode==='csv'&&!confirmed)throw new Error('Revisa las filas y confirma la autorización de carga.');
      lock.current=true;setBusy(true);
      const {data}=await municipalRequest('/admin/obligations/import',{method:'POST',body:{reason:values.reason.trim(),rows}});
      resource.refresh();form.reset();setReview(null);setFileName('');setConfirmed(false);if(input.current)input.current.value='';
      setMessage(`${data.count===1?'Se registró 1 obligación':'Se registraron '+data.count+' obligaciones'} por ${money(rows.reduce((sum,row)=>sum+row.principal,0))}.`);
    }catch(problem){setError(resource.handleError(problem));}
    finally{lock.current=false;setBusy(false);}
  }
  return <section className="obligation-registration" aria-labelledby={`${id}-heading`}>
    <header className="registration-header"><div><p className="eyebrow">REGISTRO DE OBLIGACIONES</p><h2 id={`${id}-heading`}>Registrar obligaciones</h2><p>Selecciona el contribuyente y concepto, indica el importe en soles y agrega el respaldo de la operación.</p></div></header>
    <div className="registration-modes" role="group" aria-label="Modalidad de registro"><button type="button" className={mode==='individual'?'is-selected':''} aria-pressed={mode==='individual'} disabled={busy||reading} onClick={()=>changeMode('individual')}>Registro individual</button><button type="button" className={mode==='csv'?'is-selected':''} aria-pressed={mode==='csv'} disabled={busy||reading} onClick={()=>changeMode('csv')}>Carga masiva desde CSV</button></div>
    <Feedback error={error} message={message} busy={busy||reading}/>
    <Resource resource={taxpayers}><Resource resource={concepts}>
      {!taxpayers.data?.length||!available.length?<p className="municipal-notice">{!taxpayers.data?.length && 'No hay contribuyentes registrados. '}{!available.length && 'No hay conceptos vigentes. Revisa el estado y las fechas en Conceptos de cobro.'}</p>:<form className="obligation-form" key={mode} aria-busy={busy||reading} onSubmit={submit}>
        {mode==='individual'?<>
          <fieldset disabled={busy}><legend><span>1</span> Contribuyente y concepto</legend><div className="obligation-fields">
            <div className="obligation-field"><label htmlFor={`${id}-taxpayer`}>Contribuyente</label><select id={`${id}-taxpayer`} name="taxpayerId" required defaultValue=""><option value="" disabled>Selecciona un contribuyente</option>{taxpayers.data.map(item=><option key={item.id} value={item.id}>{item.name} · {item.reference}</option>)}</select></div>
            <div className="obligation-field"><label htmlFor={`${id}-concept`}>Concepto de cobro</label><select id={`${id}-concept`} name="conceptId" required defaultValue=""><option value="" disabled>Selecciona un concepto vigente</option>{available.map(item=><option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}</select></div>
          </div></fieldset>
          <fieldset disabled={busy}><legend><span>2</span> Datos de la obligación</legend><div className="obligation-fields">
            <div className="obligation-field"><label htmlFor={`${id}-period`}>Periodo</label><input id={`${id}-period`} name="period" required maxLength={30} placeholder="Por ejemplo: 2026-I" /></div>
            <div className="obligation-field"><label htmlFor={`${id}-amount`}>Importe en soles (S/)</label><input id={`${id}-amount`} name="amount" required inputMode="decimal" placeholder="0.00" aria-describedby={`${id}-amount-help`} /><small id={`${id}-amount-help`}>Hasta dos decimales. Se acepta punto o coma decimal.</small></div>
            <div className="obligation-field"><label htmlFor={`${id}-due`}>Fecha de vencimiento</label><input id={`${id}-due`} type="date" name="dueDate" required /></div>
            <div className="obligation-field"><label htmlFor={`${id}-reference`}>Referencia de respaldo</label><input id={`${id}-reference`} name="reference" required maxLength={80} placeholder="Código único del documento o carga" /></div>
          </div></fieldset>
        </>:<fieldset disabled={busy||reading}><legend><span>1</span> Preparar y revisar el archivo</legend>
          <div className="csv-instructions"><div><h3>Usa la plantilla de carga</h3><p>Completa una fila por obligación. Utiliza la referencia del contribuyente y el código del concepto, con los importes en soles.</p></div><button type="button" className="button button-outline" onClick={downloadTemplate}>Descargar plantilla CSV</button></div>
          <details className="csv-format"><summary>Consultar el formato de las columnas</summary><dl><dt>contribuyente</dt><dd>Referencia registrada, tal como aparece en la selección del formulario individual.</dd><dt>concepto</dt><dd>Código de un concepto vigente, por ejemplo PREDIAL.</dd><dt>periodo</dt><dd>Periodo al que corresponde la obligación, por ejemplo 2026-I.</dd><dt>importe</dt><dd>Importe en soles, por ejemplo 250.00.</dd><dt>vencimiento</dt><dd>Fecha con formato AAAA-MM-DD, por ejemplo 2027-01-31.</dd><dt>referencia</dt><dd>Código único de respaldo. No puede repetirse.</dd></dl></details>
          <div className="csv-file"><label htmlFor={`${id}-file`}>Seleccionar archivo CSV</label><input id={`${id}-file`} type="file" accept=".csv,text/csv" ref={input} onChange={selectFile} aria-describedby={`${id}-file-help`}/><small id={`${id}-file-help`}>CSV UTF-8 · Hasta 100 obligaciones por archivo · Máximo 256 KB</small></div>
          {review&&<div className="csv-review"><div className="csv-review-heading"><h3>Revisión de {fileName}</h3><span className={`audit-result audit-result-${review.errors.length?'warning':'success'}`}>{review.errors.length?'Requiere correcciones':'Listo para registrar'}</span></div>
            <div className="csv-totals"><p><strong>{review.count}</strong> filas leídas</p><p><strong>{review.rows.length}</strong> válidas</p><p><strong>{review.errors.length}</strong> con errores</p><p><strong>{money(review.total)}</strong> importe válido</p></div>
            {!!review.errors.length&&<div className="municipal-error" role="alert"><strong>Corrige las filas indicadas y vuelve a seleccionar el archivo.</strong><ul>{review.errors.map((item,index)=><li key={index}>Fila {item.line}: {item.message}</li>)}</ul><p>No se ha guardado ninguna obligación.</p></div>}
            {!!review.preview.length&&<div className="municipal-table csv-preview" tabIndex={0} role="region" aria-label="Vista previa de obligaciones"><table><caption>Obligaciones válidas del archivo</caption><thead><tr>{['Fila','Contribuyente','Concepto','Periodo','Importe','Vencimiento','Referencia'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>{review.preview.map(row=><tr key={row.line}><td>{row.line}</td><td>{row.taxpayer}</td><td>{row.concept}</td><td>{row.period}</td><td>{money(row.principal)}</td><td><CalendarDate value={row.dueDate}/></td><td>{row.reference}</td></tr>)}</tbody></table></div>}
          </div>}
        </fieldset>}
        <fieldset disabled={busy||reading}><legend><span>{mode==='individual'?'3':'2'}</span> Respaldo y confirmación</legend><label htmlFor={`${id}-reason`}>Motivo del registro<textarea id={`${id}-reason`} name="reason" required minLength={5} maxLength={1000} placeholder="Indica el motivo y el documento que autoriza el registro." /></label>
          {mode==='csv'&&<label className="municipal-check"><input type="checkbox" name="confirmed" required checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>Revisé las filas y autorizo el registro de la carga.</label>}
          <div className="registration-footer"><p>La operación quedará registrada en la bitácora con tu usuario.</p><button className="button button-primary" disabled={busy||reading||mode==='csv'&&(!review?.rows.length||!!review?.errors.length||!confirmed)}>{busy?'Registrando…':mode==='individual'?'Registrar obligación':`Registrar ${review?.rows.length||0} ${review?.rows.length===1?'obligación':'obligaciones'}`}</button></div>
        </fieldset>
      </form>}
    </Resource></Resource>
  </section>;
}
