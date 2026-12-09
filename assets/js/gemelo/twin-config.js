// Datos del gemelo digital (práctica 5.4): medidas, articulaciones, velocidades y
// el mapa de comandos REALES del catálogo a movimientos del modelo.
//
// ⚠ MEDIDAS: mientras no se tomen con regla las de la excavadora física, todos los
// valores marcados "supuesto: true" son estimaciones. Se cambian SOLO aquí (en
// centímetros) y el modelo se reconstruye solo. La tabla de trabajo está en
// docs/gemelo/MEDIDAS.md. No se presentan como medidas reales.

export const MEDIDAS_CM = Object.freeze({
  // Tren inferior
  largoOruga:        { valor: 30.0, supuesto: true },  // de punta a punta de una oruga
  anchoOruga:        { valor: 5.5,  supuesto: true },
  altoOruga:         { valor: 7.0,  supuesto: true },
  separacionOrugas:  { valor: 17.0, supuesto: true },  // de centro a centro (se usa en el giro diferencial)
  alturaChasis:      { valor: 4.0,  supuesto: true },  // caja central entre orugas
  ruedasPorOruga:    { valor: 5,    supuesto: true },

  // Plataforma giratoria (torreta)
  anchoPlataforma:   { valor: 19.0, supuesto: true },
  largoPlataforma:   { valor: 22.0, supuesto: true },
  altoPlataforma:    { valor: 6.5,  supuesto: true },
  alturaGiro:        { valor: 9.5,  supuesto: true },  // del suelo al plano del giro de la plataforma

  // Cabina (sobre la plataforma, lado izquierdo al frente)
  anchoCabina:       { valor: 7.5,  supuesto: true },
  largoCabina:       { valor: 8.5,  supuesto: true },
  altoCabina:        { valor: 9.0,  supuesto: true },

  // Brazo principal, secundario y cucharón: distancias ENTRE PASADORES
  pasadorBrazoX:     { valor: 6.5,  supuesto: true },  // del eje de giro al pasador del brazo, hacia el frente
  pasadorBrazoY:     { valor: 3.0,  supuesto: true },  // altura del pasador sobre el plano de giro
  brazoPrincipal:    { valor: 24.0, supuesto: true },  // pasador brazo → pasador brazo secundario
  brazoSecundario:   { valor: 15.0, supuesto: true },  // pasador secundario → pasador cucharón
  anchoCucharon:     { valor: 8.0,  supuesto: true },
  largoCucharon:     { valor: 7.0,  supuesto: true },  // pasador → punta de los dientes
  dientesCucharon:   { valor: 4,    supuesto: true },
});

/** Valor en metros de una medida (el modelo trabaja en metros, escala real). */
export function m(nombre) {
  const dato = MEDIDAS_CM[nombre];
  if (!dato) throw new Error(`Medida desconocida: ${nombre}`);
  return dato.valor / 100;
}

/** Medidas sin confirmar (para avisar en pantalla). */
export function medidasSupuestas() {
  return Object.entries(MEDIDAS_CM).filter(([, d]) => d.supuesto).map(([k]) => k);
}

// Colores y materiales (PBR). Cambiar por los de la unidad física.
export const APARIENCIA = Object.freeze({
  supuesto: true,
  carroceria: "#f2b31b",     // amarillo
  contrapeso: "#2b2d33",
  oruga: "#1c1d21",
  metal: "#8b9099",
  cristal: "#7fc6e8",
  cucharon: "#3a3c42",
  piston: "#d9dde3",
  calcomania: "QUETZALI IoT",
});

// Articulaciones: grados, pose inicial, límites seguros y velocidad estimada (°/s).
// null en min/max = giro continuo. "motor: false" = la unidad no tiene motor para esa
// unión: queda fija en su pose inicial (no se inventan movimientos).
export const ARTICULACIONES = Object.freeze({
  turret: { nodo: "turret_pivot", eje: "y", inicial: 0,   min: null, max: null, velocidad: 30, motor: true,  supuesto: true },
  boom:   { nodo: "boom_pivot",   eje: "z", inicial: 24,  min: 20,   max: 48,   velocidad: 14, motor: true,  supuesto: true },
  stick:  { nodo: "stick_pivot",  eje: "z", inicial: -78, min: -78,  max: -78,  velocidad: 0,  motor: false, supuesto: true },
  bucket: { nodo: "bucket_pivot", eje: "z", inicial: -30, min: -30,  max: -30,  velocidad: 0,  motor: false, supuesto: true },
});

// Tracción: velocidad de cada oruga en m/s al 100 % (se calibra con la prueba F).
export const TRACCION = Object.freeze({
  velocidadOruga: 0.12,
  supuesto: true,
});

// Duración que el ESP32 sostiene un movimiento suelto (excavadora_iot.ino:
// DURACION_MOVIMIENTO_MS = 4000). Los pasos de DEMO traen su propia duracion_ms.
export const DURACIONES = Object.freeze({
  movimientoMs: 4000,
  maximaMs: 10000,             // tope de seguridad (mismo que DEMO_PASO_MAX_MS)
});

// Comando real (nombre del catálogo de la API) → qué se mueve en el modelo.
//   orugas: [izquierda, derecha] en fracción de TRACCION.velocidadOruga (+ = adelante)
//   turret/boom: +1 / -1 en la dirección del ángulo
// Los nombres viejos (ABRIR_PALA / CERRAR_PALA) se resuelven con NombresComando.
// Combinados 14–16: el firmware suma los bits de sus movimientos base
// (AVANZAR 0x0008 + GIRO IZQ 0x0001 = 0x0009, etc.).
export const MOVIMIENTOS = Object.freeze({
  AVANZAR:                  { orugas: [1, 1] },
  RETROCEDER:               { orugas: [-1, -1] },
  GIRAR_IZQUIERDA:          { orugas: [-1, 1] },
  GIRAR_DERECHA:            { orugas: [1, -1] },
  SUBIR_BRAZO:              { boom: 1 },
  BAJAR_BRAZO:              { boom: -1 },
  CABINA_DERECHA:           { turret: -1 },     // vista desde arriba: sentido horario
  CABINA_IZQUIERDA:         { turret: 1 },
  AVANZAR_GIRO_IZQUIERDA:   { orugas: [0.35, 1] },
  RETROCEDER_GIRO_IZQ_PALA: { orugas: [-1, -1], turret: 1 },
  AVANZAR_GIRO_IZQ_PALA:    { orugas: [1, 1], turret: 1 },
});

export const COMANDO_STOP = "DETENER";

// Catálogo de respaldo SOLO para DEMO sin conexión (por ejemplo, en local sin CORS).
// Son los códigos reales del firmware (codigoATecla) y de la tabla comandos de RDS.
// En REAL nunca se usa: ahí manda el catálogo que entrega la API.
export const CATALOGO_RESPALDO = Object.freeze([
  { nombre: "AVANZAR", codigo: 1 }, { nombre: "RETROCEDER", codigo: 2 },
  { nombre: "GIRAR_IZQUIERDA", codigo: 3 }, { nombre: "GIRAR_DERECHA", codigo: 4 },
  { nombre: "SUBIR_BRAZO", codigo: 5 }, { nombre: "BAJAR_BRAZO", codigo: 6 },
  { nombre: "CABINA_DERECHA", codigo: 7 }, { nombre: "CABINA_IZQUIERDA", codigo: 8 },
  { nombre: "DETENER", codigo: 9 },
  { nombre: "AVANZAR_GIRO_IZQUIERDA", codigo: 14 }, { nombre: "RETROCEDER_GIRO_IZQ_PALA", codigo: 15 },
  { nombre: "AVANZAR_GIRO_IZQ_PALA", codigo: 16 },
].map(Object.freeze));

// Comandos que no mueven nada en el modelo (se muestran como último comando).
// Dos botones a la vez: SOLO las parejas que el carrito tiene como un código propio
// (firmware: el bit de cada movimiento se suma, p. ej. AVANZAR 0x0008 + GIRO IZQ 0x0001 = 0x0009).
// Cualquier otra pareja no existe en el ESP32: gana el último botón.
export const COMBINACIONES = Object.freeze([
  { partes: ["AVANZAR", "GIRAR_IZQUIERDA"], comando: "AVANZAR_GIRO_IZQUIERDA" },      // 14
  { partes: ["RETROCEDER", "CABINA_IZQUIERDA"], comando: "RETROCEDER_GIRO_IZQ_PALA" }, // 15
  { partes: ["AVANZAR", "CABINA_IZQUIERDA"], comando: "AVANZAR_GIRO_IZQ_PALA" },       // 16
].map(Object.freeze));

export const COMANDOS_SIN_MOVIMIENTO = Object.freeze(["ENCENDER_APAGAR", "SONIDO", "LUZ"]);
