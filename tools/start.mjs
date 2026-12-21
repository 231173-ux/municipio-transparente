// El arranque predeterminado de Railpack también funciona sin comandos personalizados.
if (process.env.RAILWAY_SERVICE_ID || process.argv[2]==='railway') {
  const { launch } = await import('./railway.mjs');
  await launch(process.argv[3] || 'start');
} else {
  await import('../backend/server.js');
}
