import { useState } from 'react';
import { municipalRequest, money } from '../services/municipal';
import { Feedback } from './MunicipalUI';

export default function StatementReview({payments}) {
  const [review,setReview]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form=event.currentTarget;
    const apply=Boolean(review?.matches);
    setBusy(true);
    setError('');
    try {
      const body={...Object.fromEntries(new FormData(form)),apply};
      const {data}=await municipalRequest('/admin/reconciliations/statement',{method:'POST',body});
      setReview(data);
      if(data.applied) payments.refresh();
    } catch(problem) {
      setReview(null);
      setError(payments.handleError(problem));
    } finally { setBusy(false); }
  }
  return <form className="municipal-form" onSubmit={submit}>
    <h2>Conciliar pagos con extracto</h2>
    <p>Compara hasta 100 operaciones de las pasarelas de validación. Usa céntimos de la moneda original. El informe separa el bruto del neto depositado. Se revisan solo las filas incluidas.</p>
    <label>Extracto normalizado
      <textarea required name="statement" maxLength={32000} readOnly={busy}
        onChange={()=>{setReview(null);setError('');}} placeholder="pasarela;referencia;moneda;centimos" />
    </label>
    <p>Primera línea <code style={{overflowWrap:'anywhere'}}>pasarela;referencia;moneda;centimos</code>. Usa STRIPE con la referencia de intención en PEN o PAYPAL con la captura en USD.</p>
    <details className="access-help">
      <summary>Incluir comisiones, devoluciones y netos</summary>
      <p>Usa esta cabecera para el lote completo. Las comisiones y devoluciones se expresan como importes positivos. El neto debe ser el bruto menos ambos importes.</p>
      <code style={{overflowWrap:'anywhere'}}>pasarela;referencia;moneda;centimos;comision;devolucion;neto</code>
      <p>Si hay devoluciones, Tesorería debe verificarlas con la pasarela. El extracto por sí solo no cambia la deuda.</p>
    </details>
    {review && <section aria-label="Importes del extracto">
      <h3>Totales declarados por pasarela</h3>
      {review.settlement.map(row=>{
        const format=value=>new Intl.NumberFormat('es-PE',{style:'currency',currency:row.currency}).format(value/100);
        return <article key={row.provider+row.currency}>
          <strong>{row.provider} · {row.currency}</strong>
          <p>Bruto {format(row.gross)} · {row.net===null ? 'Neto sin informar' : 'Comisión '+format(row.fee)+' · Devoluciones '+format(row.refund)+' · Neto '+format(row.net)}</p>
        </article>;
      })}
    </section>}
    {review && !review.applied && <section>
      <p>Importe coincidente en soles <strong>{money(review.total)}</strong></p>
      <ul>{review.results.map(r=><li key={r.line}>Fila {r.line} · {r.result}</li>)}</ul>
      {review.matches ? <>
        <label>Identificador del extracto y justificación<input name="reason" required minLength={5} maxLength={1000}/></label>
        <label className="municipal-check"><input type="checkbox" required/>He verificado las referencias y el total del lote.</label>
      </> : <p role="alert">Corrige las diferencias antes de cerrar. El lote permanece sin aplicar.</p>}
    </section>}
    {!review?.applied && <button type="submit" className="button button-primary" disabled={busy}>
      {review?.matches?'Confirmar conciliación':'Comparar sin modificar pagos'}
    </button>}
    {review?.applied && <button type="reset" className="button button-outline" onClick={()=>setReview(null)}>Revisar otro extracto</button>}
    <Feedback busy={busy} error={error} message={review?.applied?'Lote conciliado y registrado en auditoría.':''}/>
  </form>;
}
