// Sustituto mínimo de node:assert/strict (solo lo que usan las pruebas del gemelo).
function falla(msg) { throw new Error(msg); }
const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const assert = {
  ok: (v, msg) => { if (!v) falla(msg || `se esperaba verdadero: ${v}`); },
  equal: (a, b, msg) => { if (!Object.is(a, b)) falla(msg || `${JSON.stringify(a)} !== ${JSON.stringify(b)}`); },
  deepEqual: (a, b, msg) => { if (!iguales(a, b)) falla(msg || `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); },
};
export default assert;
