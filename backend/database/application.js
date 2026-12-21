import { crearPool } from './connection.js';
import { crearRepositorioMySQL } from '../repositories/mysqlPortalRepository.js';
import { crearAutenticacionMySQL } from '../services/mysqlAuthService.js';
import { crearApp } from '../app.js';
import { controlTransparencia, exigirPermiso } from '../middleware/authorization.js';
import { crearServicioMunicipal } from '../services/municipalService.js';
import { crearRutasMunicipales } from '../routes/municipalRoutes.js';
import { crearServicioCuentas } from '../services/accountService.js';
import { crearRutasCuentas } from '../routes/accountRoutes.js';
import { crearServicioAdjuntos } from '../services/attachmentService.js';
import { crearRutasAdjuntos } from '../routes/attachmentRoutes.js';
import { crearAdaptadoresMunicipales } from '../services/municipalGateways.js';
import { crearCheckoutMunicipal } from '../services/municipalCheckout.js';
import { crearRutasCheckoutMunicipal } from '../routes/municipalCheckoutRoutes.js';

// Punto de entrada real: falla si MySQL no responde; nunca vuelve a arrays silenciosamente.
export async function crearAplicacionPersistente({ origenes, adaptadores, permitirPagosLocales = false } = {}) {
  const pagosLocales = permitirPagosLocales === true && process.env.NODE_ENV !== 'production';
  const pool = crearPool();
  try {
    const [[migracion]] = await pool.execute('SELECT version FROM migraciones WHERE version=?', ['007_acceso']);
    if (!migracion) throw new Error('Ejecuta npm run db:init antes de iniciar la API.');
    if (!process.env.DATA_ENCRYPTION_KEY || !process.env.RECEIPT_PRIVATE_KEY_BASE64) throw new Error('Configura claves persistentes de cifrado y firma en .env.');
    const autenticacion = crearAutenticacionMySQL(pool);
    const servicio = crearServicioMunicipal(pool, { modo: process.env.PAYMENT_MODE || 'SIMULATION' });
    const checkout = crearCheckoutMunicipal(pool, servicio, adaptadores || crearAdaptadoresMunicipales());
    const municipal = crearRutasMunicipales(servicio, autenticacion, exigirPermiso, { pagosLocales, checkout });
    const adjuntos = crearServicioAdjuntos(pool);
    if (process.env.NODE_ENV === 'production') await adjuntos.preparar();
    const extensiones = [crearRutasCuentas(crearServicioCuentas(pool), autenticacion, exigirPermiso), crearRutasAdjuntos(adjuntos, autenticacion, exigirPermiso), crearRutasCheckoutMunicipal(checkout, autenticacion, pagosLocales)];
    const app = crearApp({ origenes, repositorio: crearRepositorioMySQL(pool), autenticacion, pagos: null, almacenamiento: 'mysql', comprobarAlmacenamiento: () => pool.query('SELECT 1'), controlAdmin: controlTransparencia, pagosLegados: false, municipal, extensiones, stripeMunicipalWebhook: checkout.webhook });
    return { app, pool, reviewPending: checkout.reviewPending };
  } catch (error) { await pool.end(); throw error; }
}
