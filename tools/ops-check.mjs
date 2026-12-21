// Diagnóstico de solo lectura. Nunca imprime usuarios, URLs privadas, tokens o secretos.
import { factorSettings,trainingName } from '../backend/services/staffAccess.js';
import { crearPool } from '../backend/database/connection.js';
import { crearAdaptadoresMunicipales } from '../backend/services/municipalGateways.js';

const pool = crearPool();
try {
  const [accounts] = await pool.query(`SELECT u.nombre,
    (u.rol <> 'ciudadano' OR EXISTS(SELECT 1 FROM usuario_roles r
      WHERE r.usuario_id=u.id AND r.rol <> 'ciudadano')) AS staff
    FROM usuarios u WHERE u.activo=TRUE`);
  const staff=accounts.filter(a=>a.staff).map(a=>factorSettings(a.nombre));
  const configured=staff.filter(a=>a.status==='CONFIGURED');
  const known=accounts.filter(a=>trainingName(a.nombre));
  const repeated=staff.filter(a=>a.status==='SHARED').length;
  console.log('Cuentas activas:',accounts.length,'· personal:',staff.length,
    '· nombres de clase a revisar:',known.length);
  console.log('Personal sin segundo factor configurado:',staff.length-configured.length,
    '· secretos repetidos:',repeated);
  if (known.length || !staff.length || staff.length!==configured.length || repeated) process.exitCode=2;
} finally { await pool.end(); }

try {
  const report = await crearAdaptadoresMunicipales().checkPaypalWebhook();
  console.log('PayPal sandbox · receptores registrados:',report.registered,
    '· ID reconocido:',report.identified,'· URL HTTPS coincidente:',report.endpoint);
  if(report.missing.length) console.log('Eventos pendientes:',report.missing.join(', '));
  if (!report.endpoint || report.missing.length) process.exitCode=2;
} catch {
  console.error('No se pudo consultar la suscripción PayPal sandbox. Revisa la conexión y las claves del comercio.');
  process.exitCode=1;
}
