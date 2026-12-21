import { configureRailway } from '../backend/railwayConfig.js';
const phase=process.argv[2];
configureRailway(process.env,phase);
// Las importaciones se hacen después de configurar producción para que Helmet y Express usen sus protecciones.
if (phase==='migrate') await import('./db-init.mjs');
else await import('../backend/server.js');
