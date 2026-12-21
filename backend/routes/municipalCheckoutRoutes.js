import {Router} from 'express';
import {ApiError} from '../middleware/errors.js';
import {esCuentaCiudadana} from '../../shared/citizens.js';
export function crearRutasCheckoutMunicipal(service,auth,pagosLocales=false) {
  const router=Router(),respond=fn=>async(req,res)=>res.json({data:await fn(req)});
  const own=[auth.requerirSesion,(req,res,next)=>{
    if(!esCuentaCiudadana(req.admin))return next(new ApiError(403,'Utiliza una cuenta ciudadana para acceder a pagos.'));
    if(req.method==='POST'&&(!req.is('application/json')||!req.body||Object.keys(req.body).length))return next(new ApiError(400,'Esta operación requiere un cuerpo JSON vacío.'));
    next();
  }];
  router.post('/integrations/payments/paypal/webhook',respond(req=>service.paypalWebhook(req.headers,req.body,req.requestId)));
  router.get('/payment-options',respond(()=>({ ...service.options(), localEnabled: pagosLocales })));
  router.get('/payment-orders/:id/checkout',...own,respond(req=>service.detail(req.admin,req.params.id)));
  for(const operation of ['start','verify','capture'])router.post(`/payment-orders/:id/${operation}`,...own,respond(req=>service[operation](req.admin,req.params.id)));
  return router;
}
