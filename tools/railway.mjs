import { configureRailway } from '../backend/railwayConfig.js';
export async function launch(phase) {
  configureRailway(process.env,phase);
  // GET_LOCK serializa las migraciones entre réplicas. El servidor espera a que terminen.
  await import('./db-init.mjs');
  if (phase==='start' && !process.exitCode) await import('../backend/server.js');
}
