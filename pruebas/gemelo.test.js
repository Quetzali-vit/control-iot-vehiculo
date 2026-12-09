// Pruebas unitarias del gemelo (práctica 5.4): cinemática, eventos WSS y entradas.
// Ejecutar:  node --test pruebas/gemelo.test.js
// Datos sintéticos: no se conecta a la API ni mueve el carrito.
import test from "node:test";
import assert from "node:assert/strict";
import { Cinematica } from "../assets/js/gemelo/twin-motion.js";
import { SincronizadorGemelo } from "../assets/js/gemelo/twin-sync.js";
import { EntradasGemelo } from "../assets/js/gemelo/twin-inputs.js";
import { ARTICULACIONES, TRACCION, DURACIONES, m } from "../assets/js/gemelo/twin-config.js";

const cerca = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
function simular(c, segundos, desdeMs = 0, dt = 1 / 60) {
  let t = desdeMs;
  const pasos = Math.round(segundos / dt);
  for (let i = 0; i < pasos; i++) { t += dt * 1000; c.paso(dt, t); }
  return t;
}

// ---------------------------------------------------------------- cinemática
test("AVANZAR recorre v·t en línea recta y para al vencer la duración", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 2000, 0);
  simular(c, 3);                                   // 1 s más de lo autorizado
  cerca(c.pose.x, TRACCION.velocidadOruga * 2, 1e-3);
  cerca(c.pose.z, 0);
  cerca(c.pose.rumbo, 0);
  assert.equal(c.activo, null);
});

test("Giro en su lugar: ω = (vR − vL) / separación, sin desplazarse", () => {
  const c = new Cinematica();
  c.aplicar("GIRAR_IZQUIERDA", 1000, 0);
  simular(c, 1);
  const w = (2 * TRACCION.velocidadOruga) / m("separacionOrugas");
  cerca(c.pose.rumbo, Cinematica.normalizar(w * 1), 1e-3);
  cerca(c.pose.x, 0, 1e-9);
  assert.ok(c.pose.rumbo > 0, "izquierda = rumbo positivo");
});

test("STOP corta el movimiento al instante", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 4000, 0);
  const t = simular(c, 0.5);
  const x = c.pose.x;
  c.detener();
  simular(c, 1, t);
  assert.equal(c.pose.x, x);
});

test("El brazo se detiene en su límite máximo", () => {
  const c = new Cinematica();
  c.aplicar("SUBIR_BRAZO", 10000, 0);
  simular(c, 10);
  assert.equal(c.pose.juntas.boom, ARTICULACIONES.boom.max);
  assert.equal(c.activo, null, "ya no queda nada que mover");
});

test("La cabina gira en el signo correcto y es continua", () => {
  const c = new Cinematica();
  c.aplicar("CABINA_DERECHA", 1000, 0);
  simular(c, 1);
  cerca(c.pose.juntas.turret, -ARTICULACIONES.turret.velocidad, 0.6);
  c.aplicar("CABINA_IZQUIERDA", 10000, 1000);
  simular(c, 10, 1000);
  assert.ok(c.pose.juntas.turret <= 180 && c.pose.juntas.turret >= -180);
});

test("Uniones sin motor no se mueven", () => {
  const c = new Cinematica({ movimientos: { PRUEBA: { stick: 1 } } });
  c.aplicar("PRUEBA", 2000, 0);
  simular(c, 2);
  assert.equal(c.pose.juntas.stick, ARTICULACIONES.stick.inicial);
});

test("La duración se acota al máximo de seguridad", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 999999, 0);
  assert.equal(c.activo.hasta, DURACIONES.maximaMs);
});

test("Comando desconocido no mueve nada", () => {
  const c = new Cinematica();
  assert.equal(c.aplicar("BAILAR", 1000, 0), false);
});

test("Un paso que cruza el vencimiento solo integra la parte autorizada", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 50, 0);
  c.paso(0.1, 100);                                 // 100 ms de paso, solo 50 autorizados
  cerca(c.pose.x, TRACCION.velocidadOruga * 0.05, 1e-9);
});

test("Dos a la vez: AVANZAR + GIRAR_DERECHA avanza en curva a la derecha", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 2000, 0, { reemplazar: false });
  c.aplicar("GIRAR_DERECHA", 2000, 0, { reemplazar: false });
  assert.equal(c.activo.nombres.length, 2);
  simular(c, 1);
  assert.ok(c.pose.x > 0, "avanzó");
  assert.ok(c.pose.rumbo < 0, "giró a la derecha");
  cerca(c.pose.velR, 0, 1e-9);                     // oruga derecha quieta: [1,1] + [1,−1] = [1,0]
});

test("Dos a la vez: avanzar y subir el brazo al mismo tiempo", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 1000, 0, { reemplazar: false });
  c.aplicar("SUBIR_BRAZO", 1000, 0, { reemplazar: false });
  simular(c, 1);
  cerca(c.pose.x, TRACCION.velocidadOruga, 1e-3);
  cerca(c.pose.juntas.boom, ARTICULACIONES.boom.inicial + ARTICULACIONES.boom.velocidad, 0.3);
});

test("Soltar un botón para solo ese movimiento", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 5000, 0, { reemplazar: false });
  c.aplicar("CABINA_IZQUIERDA", 5000, 0, { reemplazar: false });
  const t = simular(c, 0.5);
  c.soltar("AVANZAR");
  const x = c.pose.x;
  const giro = c.pose.juntas.turret;
  simular(c, 0.5, t);
  assert.equal(c.pose.x, x);
  assert.ok(c.pose.juntas.turret > giro);
});

test("Sin «sumar», el nuevo reemplaza al anterior (como el ESP32)", () => {
  const c = new Cinematica();
  c.aplicar("AVANZAR", 5000, 0);
  c.aplicar("SUBIR_BRAZO", 5000, 0);
  assert.equal(c.activo.nombre, "SUBIR_BRAZO");
});

// ---------------------------------------------------------------- eventos WSS
function sync() {
  const c = new Cinematica();
  return { c, s: new SincronizadorGemelo({ cinematica: c, idVehiculo: () => 1 }) };
}
const ev = (extra) => ({ evento: "movimiento", id_vehiculo: 1, comando: "AVANZAR", codigo: 1,
  timestamp: "2026-12-09T10:00:00.000+00:00", ...extra });
const T0 = Date.parse("2026-12-09T10:00:00.000Z");

test("Evento válido mueve el gemelo", () => {
  const { c, s } = sync();
  assert.deepEqual(s.recibir(ev(), T0 + 80), { aplicado: true, motivo: "ok" });
  assert.equal(c.activo.nombre, "AVANZAR");
});

test("Duplicado, otro vehículo, tipo desconocido y código inválido se ignoran", () => {
  const { s } = sync();
  s.recibir(ev(), T0 + 80);
  assert.equal(s.recibir(ev(), T0 + 90).motivo, "duplicado");
  assert.equal(s.recibir(ev({ id_vehiculo: 7, timestamp: "2026-12-09T10:00:01.000+00:00" }), T0 + 1080).motivo, "otro_vehiculo");
  assert.equal(s.recibir({ evento: "inventado", id_vehiculo: 1 }, T0).motivo, "otro_tipo");
  assert.equal(s.recibir(ev({ codigo: "x", timestamp: "2026-12-09T10:00:02.000+00:00" }), T0 + 2080).motivo, "codigo_invalido");
});

test("Evento fuera de orden se ignora", () => {
  const { s } = sync();
  s.recibir(ev({ timestamp: "2026-12-09T10:00:05.000+00:00" }), T0 + 5080);
  assert.equal(s.recibir(ev({ timestamp: "2026-12-09T10:00:04.000+00:00" }), T0 + 5100).motivo, "fuera_de_orden");
});

test("Evento tardío ya vencido no se reproduce", () => {
  const { s } = sync();
  s.recibir(ev({ comando: "DETENER", codigo: 9 }), T0 + 50);              // fija el desfase de relojes
  const r = s.recibir(ev({ timestamp: "2026-12-09T10:00:01.000+00:00" }), T0 + 1000 + 50 + DURACIONES.movimientoMs + 10);
  assert.equal(r.motivo, "obsoleto");
});

test("DETENER por WSS para el gemelo", () => {
  const { c, s } = sync();
  s.recibir(ev(), T0 + 80);
  s.recibir(ev({ comando: "DETENER", codigo: 9, timestamp: "2026-12-09T10:00:01.000+00:00" }), T0 + 1080);
  assert.equal(c.activo, null);
});

test("demo_movimiento usa su duracion_ms y demo_fin detiene", () => {
  const { c, s } = sync();
  s.recibir(ev({ evento: "demo_movimiento", comando: "SUBIR_BRAZO", codigo: 5, duracion_ms: 1500, orden: 1, id_demo: 3 }), T0 + 60);
  assert.equal(c.activo.hasta, T0 + 60 + 1500);
  s.recibir({ evento: "demo_fin", id_vehiculo: 1, timestamp: "2026-12-09T10:00:00.500+00:00" }, T0 + 560);
  assert.equal(c.activo, null);
});

test("Nombre viejo ABRIR_PALA se entiende como CABINA_DERECHA", () => {
  const { c, s } = sync();
  s.recibir(ev({ comando: "ABRIR_PALA", codigo: 7 }), T0 + 60);
  assert.equal(c.activo.nombre, "CABINA_DERECHA");
});

test("estado_actual nunca se reproduce (reconexión sin replay)", () => {
  const { c, s } = sync();
  const r = s.recibir({ evento: "estado_actual", id_vehiculo: 1, comando: "AVANZAR", codigo: 1, conectado: true }, T0);
  assert.equal(r.aplicado, false);
  assert.equal(c.activo, null);
  assert.equal(s.estado.guardado.nombre, "AVANZAR");
});

test("Desconexión marca la pose como desconocida y detiene", () => {
  const { c, s } = sync();
  s.recibir(ev(), T0 + 80);
  s.marcarDesconocida();
  assert.equal(s.estado.pose, "desconocida");
  assert.equal(c.activo, null);
});

// ---------------------------------------------------------------- entradas
function entradas(modo, armado = false) {
  const llamadas = [];
  const catalogo = [{ nombre: "AVANZAR", codigo: 1 }, { nombre: "DETENER", codigo: 9 }, { nombre: "CABINA_DERECHA", codigo: 7 }];
  const coordinador = {
    porNombre: (n) => catalogo.find((x) => x.nombre === n),
    solicitar: async (cmd, f) => { llamadas.push(["solicitar", cmd.nombre, f]); return { ok: true }; },
    detener: async (f) => { llamadas.push(["detener", f]); return { ok: true }; },
  };
  const c = new Cinematica();
  const s = new SincronizadorGemelo({ cinematica: c, idVehiculo: () => 1 });
  const e = new EntradasGemelo({ coordinador, cinematica: c, sync: s, modo: () => modo, armado: () => armado });
  return { e, c, llamadas };
}

test("DEMO: la orden va al simulador y NO al REST", async () => {
  const { e, c, llamadas } = entradas("DEMO");
  assert.deepEqual(await e.solicitarPorNombre("AVANZAR", "botones"), { ok: true });
  assert.equal(c.activo.nombre, "AVANZAR");
  assert.equal(llamadas.length, 0);
});

test("REAL desarmado: rechaza el movimiento y no llama al REST", async () => {
  const { e, llamadas } = entradas("REAL", false);
  const r = await e.solicitarPorNombre("AVANZAR", "botones");
  assert.equal(r.motivo, "desarmado");
  assert.equal(llamadas.length, 0);
});

test("REAL armado: sale por el coordinador y el modelo espera al WSS", async () => {
  const { e, c, llamadas } = entradas("REAL", true);
  await e.solicitarPorNombre("AVANZAR", "voz");
  assert.deepEqual(llamadas, [["solicitar", "AVANZAR", "voz"]]);
  assert.equal(c.activo, null, "el clic solo no mueve el gemelo REAL");
});

test("REAL: STOP pide la parada física aunque esté desarmado", async () => {
  const { e, llamadas } = entradas("REAL", false);
  await e.detener("stop");
  assert.deepEqual(llamadas, [["detener", "stop"]]);
});

test("DEMO: los botones con «sumar» se mueven juntos y soltar quita solo uno", async () => {
  const { e, c, llamadas } = entradas("DEMO");
  await e.solicitarPorNombre("AVANZAR", "botones");
  await e.solicitarPorNombre("CABINA_DERECHA", "botones");
  assert.deepEqual(c.activo.nombres, ["CABINA_DERECHA"], "sin sumar reemplaza");
  await e.solicitar({ nombre: "AVANZAR", codigo: 1 }, "botones", { sumar: true });
  assert.deepEqual(c.activo.nombres.sort(), ["AVANZAR", "CABINA_DERECHA"]);
  e.soltar("AVANZAR");
  assert.deepEqual(c.activo.nombres, ["CABINA_DERECHA"]);
  assert.equal(llamadas.length, 0);
});

test("Cambiar de entrada manda STOP primero", async () => {
  const { e, llamadas } = entradas("REAL", true);
  await e.solicitarPorNombre("AVANZAR", "gestos");
  await e.solicitarPorNombre("CABINA_DERECHA", "voz");
  assert.deepEqual(llamadas.map((l) => l[0]), ["solicitar", "detener", "solicitar"]);
});
