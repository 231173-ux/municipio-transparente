import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derivar = promisify(scrypt);
const opciones = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const prefijo = "scrypt$32768$8$3";

export async function hashearClave(clave) {
  const sal = randomBytes(16);
  const hash = await derivar(clave, sal, 64, opciones);
  return `${prefijo}$${sal.toString("hex")}$${hash.toString("hex")}`;
}

export async function verificarClave(clave, encoded) {
  if (typeof clave !== "string" || typeof encoded !== "string" || encoded.length !== 178 || !/^scrypt\$32768\$8\$3\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(encoded)) return false;
  const partes = encoded.split("$");
  const hash = await derivar(clave, Buffer.from(partes[4], "hex"), 64, opciones);
  return timingSafeEqual(hash, Buffer.from(partes[5], "hex"));
}
