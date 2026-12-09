// Cinemática del gemelo (práctica 5.4). Módulo PURO: no usa Three.js ni el DOM,
// así se prueba en Node (pruebas/gemelo.test.mjs).
//
// Reglas:
// · Un movimiento a la vez: el último pedido reemplaza al anterior (como el ESP32).
// · Se integra continuamente con el delta de tiempo; nunca se reproduce una
//   animación fija completa por evento.
// · Se detiene al recibir STOP, al vencer su duración autorizada o al llegar al límite.
// · Orugas: v = (vR + vL) / 2 y ω = (vR − vL) / separación.
import { ARTICULACIONES, TRACCION, DURACIONES, MOVIMIENTOS, m } from "./twin-config.js";

const RAD = Math.PI / 180;

export class Cinematica {
  #articulaciones;
  #traccion;
  #separacion;
  #mapa;
  #activo = null;        // { nombre, hasta, orugas:[l,r], juntas:{turret:+1,...} }

  /**
   * @param {{articulaciones?: object, traccion?: object, separacion?: number, movimientos?: object}} [opciones]
   */
  constructor({ articulaciones = ARTICULACIONES, traccion = TRACCION, separacion = m("separacionOrugas"),
    movimientos = MOVIMIENTOS } = {}) {
    this.#articulaciones = articulaciones;
    this.#traccion = traccion;
    this.#separacion = separacion;
    this.#mapa = movimientos;
    this.pose = this.#poseInicial();
  }

  #poseInicial() {
    const juntas = {};
    for (const [k, a] of Object.entries(this.#articulaciones)) juntas[k] = a.inicial;
    return { x: 0, z: 0, rumbo: 0, juntas, orugaL: 0, orugaR: 0, velL: 0, velR: 0 };
  }

  /** ¿Este comando mueve algo en el modelo? */
  conoce(nombre) {
    return Object.prototype.hasOwnProperty.call(this.#mapa, nombre);
  }

  get activo() {
    return this.#activo ? { nombre: this.#activo.nombre, hasta: this.#activo.hasta } : null;
  }

  /**
   * Arranca un movimiento real del catálogo por una duración autorizada.
   * @returns {boolean} false si el comando no mueve nada en el modelo
   */
  aplicar(nombre, duracionMs, ahoraMs) {
    const def = this.#mapa[nombre];
    if (!def) return false;
    const duracion = Math.max(0, Math.min(Number(duracionMs) || 0, DURACIONES.maximaMs));
    const juntas = {};
    for (const [k, signo] of Object.entries(def)) {
      if (k === "orugas") continue;
      const art = this.#articulaciones[k];
      if (art?.motor && art.velocidad > 0) juntas[k] = Math.sign(signo);
    }
    this.#activo = { nombre, hasta: ahoraMs + duracion, orugas: def.orugas || [0, 0], juntas };
    return true;
  }

  /** STOP: todo queda donde está. */
  detener() {
    this.#activo = null;
    this.pose.velL = 0;
    this.pose.velR = 0;
  }

  /** Vuelve a la pose inicial (reset visual del modelo; NO mueve la unidad física). */
  reiniciar() {
    this.#activo = null;
    this.pose = this.#poseInicial();
  }

  /**
   * Integra dt segundos que terminan en ahoraMs.
   * @returns {boolean} true si algo se movió
   */
  paso(dt, ahoraMs) {
    const a = this.#activo;
    if (!a || dt <= 0) {
      this.pose.velL = this.pose.velR = 0;
      return false;
    }
    // Solo cuenta el tiempo de este paso que cae ANTES del vencimiento
    const inicioMs = ahoraMs - dt * 1000;
    const efectivo = Math.max(0, Math.min(dt, (a.hasta - inicioMs) / 1000));
    let movio = false;

    if (efectivo > 0) {
      // ---- Orugas (desplazamiento diferencial) ----
      const v0 = this.#traccion.velocidadOruga;
      const vL = a.orugas[0] * v0;
      const vR = a.orugas[1] * v0;
      if (vL !== 0 || vR !== 0) {
        const v = (vR + vL) / 2;
        const w = (vR - vL) / this.#separacion;
        const p = this.pose;
        // integración con el rumbo medio del paso (menos deriva que Euler simple)
        const rumboMedio = p.rumbo + (w * efectivo) / 2;
        p.x += v * Math.cos(rumboMedio) * efectivo;
        p.z -= v * Math.sin(rumboMedio) * efectivo;
        p.rumbo = Cinematica.normalizar(p.rumbo + w * efectivo);
        p.orugaL += vL * efectivo;
        p.orugaR += vR * efectivo;
        movio = true;
      }
      this.pose.velL = vL;
      this.pose.velR = vR;

      // ---- Articulaciones con límites ----
      for (const [k, signo] of Object.entries(a.juntas)) {
        const art = this.#articulaciones[k];
        const actual = this.pose.juntas[k];
        let nuevo = actual + signo * art.velocidad * efectivo;
        let tope = false;
        if (art.max !== null && nuevo >= art.max) { nuevo = art.max; tope = true; }
        if (art.min !== null && nuevo <= art.min) { nuevo = art.min; tope = true; }
        if (art.min === null && art.max === null) nuevo = Cinematica.normalizarGrados(nuevo);
        if (nuevo !== actual) movio = true;
        this.pose.juntas[k] = nuevo;
        if (tope) delete a.juntas[k];     // llegó al límite: esa unión ya no sigue
      }
    }

    // Venció la duración, o ya no queda nada que mover
    const sinOrugas = a.orugas[0] === 0 && a.orugas[1] === 0;
    if (ahoraMs >= a.hasta || (sinOrugas && Object.keys(a.juntas).length === 0)) {
      this.#activo = null;
      if (ahoraMs >= a.hasta) this.pose.velL = this.pose.velR = 0;
    }
    return movio;
  }

  /** Ángulo de la junta en radianes (para el modelo). */
  radianes(junta) {
    return this.pose.juntas[junta] * RAD;
  }

  static normalizar(rad) {
    let r = rad % (2 * Math.PI);
    if (r > Math.PI) r -= 2 * Math.PI;
    if (r < -Math.PI) r += 2 * Math.PI;
    return r;
  }

  static normalizarGrados(g) {
    let r = g % 360;
    if (r > 180) r -= 360;
    if (r < -180) r += 360;
    return r;
  }
}
