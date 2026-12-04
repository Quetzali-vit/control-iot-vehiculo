// Copia de la práctica 5.2 (practica-5-2-sensores-iot/js/sensor-manager.js), sin cambios de lógica.
// Capa de sensores del teléfono (DeviceOrientationEvent + DeviceMotionEvent).
//
// Entrega muestras normalizadas con tiempo monotónico (performance.now()):
//   { t, alpha, beta, gamma, aceleracion: {x,y,z}|null, incluyeGravedad: {x,y,z}|null }
// El control usa la gravedad (incluyeGravedad); alpha/beta/gamma solo se muestran.
// Los motores de gesto reciben solo esto; no conocen el navegador.
//
// Requisitos del navegador: contexto HTTPS (GitHub Pages) y, en iOS, permiso
// pedido desde un gesto del usuario (requestPermission).

export const ESTADO_SENSOR = Object.freeze({
  DESACTIVADO: "desactivado",
  ACTIVO: "activo",
  SIN_API: "sin-api",
  DENEGADO: "denegado",
  NO_HTTPS: "no-https",
  SIN_DATOS: "sin-datos",
});

/** Gira ejes según la orientación de pantalla para que beta/gamma sigan al teléfono. */
export class NormalizadorOrientacion {
  static angulo() {
    const angulo = globalThis.screen?.orientation?.angle ?? globalThis.orientation ?? 0;
    return ((angulo % 360) + 360) % 360;
  }

  static aplicar({ alpha, beta, gamma }, angulo = NormalizadorOrientacion.angulo()) {
    if (angulo === 90) return { alpha, beta: gamma, gamma: -beta };
    if (angulo === 270 || angulo === -90) return { alpha, beta: -gamma, gamma: beta };
    if (angulo === 180) return { alpha, beta: -beta, gamma: -gamma };
    return { alpha, beta, gamma };
  }
}

/** Fuente real: escucha los eventos del teléfono. */
export class SensorManager {
  #onMuestra;
  #onEstado;
  #orientacion = null;     // última orientación recibida (grados), solo para mostrar
  #movimiento = null;      // última aceleración recibida
  #escuchando = false;
  #ultimoMovimiento = 0;   // para marcar datos atrasados
  #manejarOrientacion = (e) => this.#orientacionRecibida(e);
  #manejarMovimiento = (e) => this.#movimientoRecibido(e);

  /**
   * @param {{onMuestra: (m: object) => void, onEstado: (e: string, detalle?: string) => void}} opciones
   */
  constructor({ onMuestra, onEstado }) {
    this.#onMuestra = onMuestra;
    this.#onEstado = onEstado;
  }

  /** ¿Existe la API en este navegador? */
  static disponible() {
    return typeof globalThis.DeviceMotionEvent === "function" || typeof globalThis.DeviceOrientationEvent === "function";
  }

  /** ¿Estamos en un contexto seguro (HTTPS o localhost)? */
  static contextoSeguro() {
    return globalThis.isSecureContext === true;
  }

  /**
   * Pide permiso con un gesto del usuario (iOS 13+). En otros navegadores no hace falta.
   * @returns {Promise<"concedido"|"denegado"|"no-requerido">}
   */
  async pedirPermiso() {
    const orientacion = globalThis.DeviceOrientationEvent;
    const movimiento = globalThis.DeviceMotionEvent;
    const pedir = async (api) => {
      if (api && typeof api.requestPermission === "function") {
        return (await api.requestPermission()) === "granted";
      }
      return null;
    };
    const resultados = [await pedir(orientacion), await pedir(movimiento)].filter((r) => r !== null);
    if (resultados.length === 0) return "no-requerido";
    return resultados.every(Boolean) ? "concedido" : "denegado";
  }

  start() {
    if (this.#escuchando) return;
    if (!SensorManager.disponible()) return this.#onEstado(ESTADO_SENSOR.SIN_API);
    if (!SensorManager.contextoSeguro()) return this.#onEstado(ESTADO_SENSOR.NO_HTTPS);
    this.#escuchando = true;
    globalThis.addEventListener("deviceorientation", this.#manejarOrientacion);
    globalThis.addEventListener("devicemotion", this.#manejarMovimiento);
    this.#onEstado(ESTADO_SENSOR.ACTIVO);
  }

  stop() {
    if (!this.#escuchando) return;
    this.#escuchando = false;
    globalThis.removeEventListener("deviceorientation", this.#manejarOrientacion);
    globalThis.removeEventListener("devicemotion", this.#manejarMovimiento);
    this.#orientacion = null;
    this.#movimiento = null;
    this.#onEstado(ESTADO_SENSOR.DESACTIVADO);
  }

  get activo() {
    return this.#escuchando;
  }

  #orientacionRecibida(evento) {
    const { alpha, beta, gamma } = evento;
    if ([alpha, beta, gamma].some((v) => v === null || !Number.isFinite(v))) return;
    // Solo para mostrar lecturas: el control usa la gravedad (DeviceMotion)
    this.#orientacion = NormalizadorOrientacion.aplicar({ alpha, beta, gamma });
  }

  #movimientoRecibido(evento) {
    const acc = evento.acceleration;
    const grav = evento.accelerationIncludingGravity;
    const aceleracion = acc && [acc.x, acc.y, acc.z].every(Number.isFinite) ? { x: acc.x, y: acc.y, z: acc.z } : null;
    const incluyeGravedad = grav && [grav.x, grav.y, grav.z].every(Number.isFinite) ? { x: grav.x, y: grav.y, z: grav.z } : null;
    this.#movimiento = { aceleracion, incluyeGravedad };
    this.#ultimoMovimiento = performance.now();
    this.#emitir();
  }

  #emitir() {
    // El volante necesita la gravedad: sin aceleración no hay muestra útil
    if (!this.#movimiento) return;
    const t = performance.now();
    // Si el movimiento no llega (o está atrasado) se entrega sin aceleración: todo se pausa
    const movimientoFresco = t - this.#ultimoMovimiento < 500;
    this.#onMuestra({
      t,
      ...(this.#orientacion ?? { alpha: null, beta: null, gamma: null }),
      aceleracion: movimientoFresco ? this.#movimiento.aceleracion : null,
      incluyeGravedad: movimientoFresco ? this.#movimiento.incluyeGravedad : null,
    });
  }
}

/**
 * Fuente simulada para escritorio (solo local): mismas muestras que el teléfono,
 * controladas con sliders (giro del volante, inclinación) y botones de sacudida.
 */
export class SimulatedSensorSource {
  #onMuestra;
  #onEstado;
  #giro = 0;               // grados, como el volante
  #inclinacion = 0;        // grados, adelante (+) / atrás (−)
  #sacudida = null;        // { sentido, hasta } durante 150 ms
  #intervalo = null;

  constructor({ onMuestra, onEstado }) {
    this.#onMuestra = onMuestra;
    this.#onEstado = onEstado;
  }

  get activo() {
    return this.#intervalo !== null;
  }

  /** Cambia un valor simulado: "giro" o "inclinacion" (grados). */
  fijar(campo, valor) {
    if (campo === "giro") this.#giro = Number(valor);
    if (campo === "inclinacion") this.#inclinacion = Number(valor);
  }

  /** Simula una sacudida: arriba/abajo (brazo) o derecha/izquierda (cabina). */
  sacudir(sentido) {
    this.#sacudida = { sentido, hasta: performance.now() + 150 };
  }

  start() {
    if (this.#intervalo) return;
    this.#intervalo = setInterval(() => this.#emitir(), 50);
    this.#onEstado(ESTADO_SENSOR.ACTIVO);
  }

  stop() {
    if (!this.#intervalo) return;
    clearInterval(this.#intervalo);
    this.#intervalo = null;
    this.#onEstado(ESTADO_SENSOR.DESACTIVADO);
  }

  #emitir() {
    const G = 9.81;
    const giro = (this.#giro * Math.PI) / 180;
    const incl = (this.#inclinacion * Math.PI) / 180;
    // Gravedad del teléfono horizontal girado y en la inclinación indicadas
    const g = {
      x: G * Math.cos(incl) * Math.cos(giro),
      y: G * Math.cos(incl) * Math.sin(giro),
      z: G * Math.sin(incl),
    };
    const lineal = this.#aceleracionSacudida(g);
    this.#onMuestra({
      t: performance.now(),
      alpha: null,
      beta: this.#inclinacion,
      gamma: this.#giro,
      aceleracion: lineal,
      incluyeGravedad: { x: g.x + lineal.x, y: g.y + lineal.y, z: g.z + lineal.z },
    });
  }

  /** Aceleración lineal de la sacudida activa (15 m/s² en el eje correspondiente). */
  #aceleracionSacudida(g) {
    const nada = { x: 0, y: 0, z: 0 };
    if (!this.#sacudida || performance.now() > this.#sacudida.hasta) return nada;
    const { sentido } = this.#sacudida;
    const modG = Math.hypot(g.x, g.y, g.z);
    const gHat = { x: g.x / modG, y: g.y / modG, z: g.z / modG };
    const h = Math.hypot(g.x, g.y);
    const lat = { x: -g.y / h, y: g.x / h, z: 0 }; // mismo eje lateral que GravityProjector
    const eje = sentido === "arriba" || sentido === "abajo" ? gHat : lat;
    const signo = sentido === "arriba" || sentido === "derecha" ? 1 : -1;
    return { x: 15 * signo * eje.x, y: 15 * signo * eje.y, z: 15 * signo * eje.z };
  }
}
