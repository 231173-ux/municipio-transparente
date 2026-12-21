import { money,date } from '../services/municipal';
import { paymentMethods } from '../../shared/municipalPayments';
export default function ReceiptDetails({ signed, refundedAt, checkedAt }) {
  let receipt;
  try { receipt=JSON.parse(signed.payload); } catch { return <p role="alert">No se pudo mostrar la constancia.</p>; }
  return <article className="municipal-receipt" aria-label="Contenido de constancia firmada">
    <header><p className="eyebrow">MUNICIPIO TRANSPARENTE</p><h3>Constancia de pago</h3><p>Documento sin validez oficial</p></header>
    {refundedAt && <p className="refund-notice">Pago devuelto el {date(refundedAt)}. Esta constancia histórica no acredita el saldo vigente.</p>}
    <p>Estado al consultar el {date(checkedAt)} · {refundedAt ? 'Devuelto' : 'Confirmado'}. Verifica cambios en Mi cuenta → Mis pagos.</p>
    <button type="button" className="button button-outline" onClick={event=>{
      const article=event.currentTarget.closest('article');
      article.classList.add('print-receipt');
      window.addEventListener('afterprint',()=>article.classList.remove('print-receipt'),{once:true});
      window.print();
    }}>Imprimir o guardar en PDF</button>
    <dl><div><dt>Constancia</dt><dd>{receipt.id}</dd></div><div><dt>Orden de pago</dt><dd>{receipt.orderId}</dd></div><div><dt>Fecha de registro</dt><dd>{date(receipt.confirmedAt)}</dd></div><div><dt>Importe registrado</dt><dd className="municipal-amount">{money(receipt.amount)}</dd></div><div><dt>Forma de pago</dt><dd>{paymentMethods[receipt.paymentMethod] || paymentMethods.LOCAL}</dd></div></dl>
    {receipt.paymentSource === 'ACADEMIC_SEED' && <p>Historial inicial. Este asiento no corresponde a una transacción procesada por la pasarela.</p>}
    {receipt.gateway && <p>Confirmado por {receipt.gateway.provider}: {new Intl.NumberFormat('es-PE',{style:'currency',currency:receipt.gateway.currency}).format(receipt.gateway.amount/100)}.{receipt.gateway.exchangeRate && ` Conversión fija: 1 USD = S/ ${receipt.gateway.exchangeRate}.`}</p>}
    <div className="municipal-table" tabIndex={0} role="region" aria-label="Detalle de la constancia"><table><thead><tr><th>Concepto</th><th>Descripción</th><th>Importe</th></tr></thead><tbody>{receipt.items?.map(item=><tr key={item.obligationId}><td>{item.conceptCode}</td><td>{item.description}</td><td>{money(item.amount)}</td></tr>)}</tbody></table></div>
    <details><summary>Datos de integridad del documento</summary><p>La descarga conserva el contenido firmado para su verificación.</p><dl><dt>Algoritmo</dt><dd>{signed.algoritmo}</dd><dt>Huella SHA-256</dt><dd><code>{signed.sha256}</code></dd></dl></details>
  </article>;
}
