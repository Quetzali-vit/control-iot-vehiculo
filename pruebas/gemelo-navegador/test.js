// Sustituto mínimo de node:test para correr pruebas/gemelo.test.mjs en el navegador.
export const resultados = [];
const cola = [];
export default function test(nombre, fn) { cola.push({ nombre, fn }); }
export async function correr() {
  for (const { nombre, fn } of cola) {
    try { await fn(); resultados.push({ nombre, ok: true }); }
    catch (e) { resultados.push({ nombre, ok: false, error: e?.message || String(e) }); }
  }
  return resultados;
}
