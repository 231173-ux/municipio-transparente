import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';
import { MAX_ATTACHMENT_SIZE, validarAdjunto } from '../services/attachmentService.js';

// PDF mínimo con catálogo, árbol de páginas vacío y tabla xref real.
function pdf(size = 0) {
  const header = '%PDF-1.7\n';
  const catalog = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const pages = '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n';
  const body = header + catalog + pages;
  const xref = `xref\n0 3\n0000000000 65535 f \n${String(header.length).padStart(10, '0')} 00000 n \n${String(header.length + catalog.length).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n`;
  let offset = body.length;
  if (size) {
    for (let i = 0; i < 4; i++) offset = size - xref.length - String(offset).length - 7;
  }
  return Buffer.from(body + ' '.repeat(Math.max(0, offset - body.length)) + xref + offset + '\n%%EOF\n');
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAALSURBVBhXY2AAAgAABQABqtXIUQAAAABJRU5ErkJggg==', 'base64');
// JPEG de un píxel producido por un codificador, sin contenido sensible.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==', 'base64');
const solicitud = (bytes = pdf(), name = 'solicitud.pdf', mime = 'application/pdf') => ({ name, mime, content: bytes.toString('base64') });
const rechazo = (body, status = 400) => assert.throws(() => validarAdjunto(body), error => error instanceof ApiError && error.status === status);

test('acepta PDF, PNG y JPEG y calcula tamaño y SHA256 de bytes decodificados', () => {
  for (const [bytes, name, mime] of [[pdf(), 'Solicitud.PDF', 'application/pdf'], [png, 'imagen.png', 'image/png'], [jpeg, 'imagen.jpeg', 'image/jpeg'], [jpeg, 'imagen.jpg', 'image/jpeg']]) {
    const result = validarAdjunto(solicitud(bytes, name, mime));
    assert.equal(result.name, name);
    assert.equal(result.size, bytes.length);
    assert.deepEqual(result.bytes, bytes);
    assert.equal(result.sha256, createHash('sha256').update(bytes).digest('hex'));
  }
});

test('rechaza contenido HTML, SVG y Office aunque se cambie nombre y MIME', () => {
  for (const bytes of [Buffer.from('<html>contenido</html>'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from('PK\x03\x04document.xml')]) {
    for (const [name, mime] of [['archivo.pdf', 'application/pdf'], ['archivo.png', 'image/png'], ['archivo.jpg', 'image/jpeg']]) rechazo(solicitud(bytes, name, mime));
  }
});

test('exige correspondencia entre extensión, MIME y bytes reales', () => {
  rechazo(solicitud(png, 'archivo.pdf'));
  rechazo(solicitud(pdf(), 'archivo.png', 'image/png'));
  rechazo(solicitud(pdf(), 'archivo.pdf', 'image/jpeg'));
  for (const name of ['archivo.svg', 'archivo.html', 'archivo.docx', 'archivo.xlsx']) rechazo(solicitud(pdf(), name));
});

test('rechaza rutas, controles, caracteres de cabecera y nombres ambiguos', () => {
  for (const name of ['../archivo.pdf', 'a/archivo.pdf', 'a\\archivo.pdf', '.archivo.pdf', 'archivo.pdf\r\nX: value', 'archivo\u202e.pdf', 'archivo:oculto.pdf', ' archivo.pdf', 'archivo.pdf ', 'a'.repeat(181) + '.pdf']) rechazo(solicitud(pdf(), name));
});

test('base64 estricto: sin data URLs, espacios, URL-safe, padding sobrante ni bits no canónicos', () => {
  for (const content of ['', 'data:application/pdf;base64,JVBERg==', 'JVBE Rg==', 'JVBERg===', 'JVBERg', 'JVBERh==', 'JVBE_g==', 'JVBE-R==', '!!!!', null, 42]) rechazo({ ...solicitud(), content });
});

test('rechaza payloads y campos no permitidos', () => {
  for (const body of [null, [], {}, { ...solicitud(), storage_key: '../otro' }, { ...solicitud(), name: null }, { ...solicitud(), mime: null }]) rechazo(body);
});

test('rechaza archivos truncados, CRC PNG inválido y contenido añadido a imágenes', () => {
  for (const [bytes, name, mime] of [[pdf(), 'archivo.pdf', 'application/pdf'], [png, 'archivo.png', 'image/png'], [jpeg, 'archivo.jpg', 'image/jpeg']]) rechazo(solicitud(bytes.subarray(0, -8), name, mime));
  const corrupto = Buffer.from(png);
  corrupto[20] ^= 1;
  rechazo(solicitud(corrupto, 'archivo.png', 'image/png'));
  rechazo(solicitud(Buffer.concat([png, Buffer.from('<html>')]), 'archivo.png', 'image/png'));
  rechazo(solicitud(Buffer.concat([jpeg, Buffer.from('<svg>')]), 'archivo.jpg', 'image/jpeg'));
  rechazo(solicitud(Buffer.from('%PDF-1.7\nxref\n<html>\nstartxref\n9\n%%EOF\n')));
});

test('permite exactamente 5 MiB y rechaza un byte adicional sin desbordar la validación base64', () => {
  const exacto = pdf(MAX_ATTACHMENT_SIZE);
  assert.equal(exacto.length, MAX_ATTACHMENT_SIZE);
  assert.equal(validarAdjunto(solicitud(exacto)).size, MAX_ATTACHMENT_SIZE);
  rechazo(solicitud(Buffer.concat([exacto, Buffer.from(' ')])), 413);
  rechazo({ ...solicitud(), content: 'A'.repeat(4 * Math.ceil(MAX_ATTACHMENT_SIZE / 3) + 4) }, 413);
});
