// Cinemática del gemelo (práctica 5.4). Módulo PURO: no usa Three.js ni el DOM,
// así se prueba en Node (pruebas/gemelo.test.mjs).
//
// Reglas:
// · Como el ESP32, el último pedido reemplaza al anterior; los botones del 3D pueden
//   además SUMAR movimientos (dos botones presionados a la vez).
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
  #activos = new Map();  // nombre → { hasta, orugas:[l,r], juntas:{turret:+1,...} }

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

  /** Lo que se mueve ahora (si son varios: «AVANZAR + GIRAR_DERECHA»). */
  get activo() {
    if (!this.#activos.size) return null;
    const nombres = [...this.#activos.keys()];
    const hasta = Math.max(...[...this.#activos.values()].map((a) => a.hasta));
    return { nombre: nombres.join(" + "), nombres, hasta };
  }

  /**
   * Arranca un movimiento real del catálogo por una duración autorizada.
   * · reemplazar = true (predeterminado): como el ESP32, el nuevo reemplaza a todos.
   * · reemplazar = false: se SUMA a los que ya van (dos botones a la vez en el 3D).
   *   Si el mismo comando ya iba, solo se renueva su plazo.
   * @returns {boolean} false si el comando no mueve nada en el modelo
   */
  aplicar(nombre, duracionMs, ahoraMs, { reemplazar = true } = {}) {
    const def = this.#mapa[nombre];
    if (!def) return false;
    const duracion = Math.max(0, Math.min(Number(duracionMs) || 0, DURACIONES.maximaMs));
    const juntas = {};
    for (const [k, signo] of Object.entries(def)) {
      if (k === "orugas") continue;
      const art = this.#articulaciones[k];
      if (art?.motor && art.velocidad > 0) juntas[k] = Math.sign(signo);
    }
    if (reemplazar) this.#activos.clear();
    this.#activos.set(nombre, { hasta: ahoraMs + duracion, orugas: def.orugas || [0, 0], juntas });
    return true;
  }

  /** Suelta UN movimiento (el botón que se dejó de presionar); los demás siguen. */
  soltar(nombre) {
    this.#activos.delete(nombre);
    if (!this.#activos.size) this.pose.velL = this.pose.velR = 0;
  }

  /** STOP: todo queda donde está. */
  detener() {
    this.#activos.clear();
    this.pose.velL = 0;
    this.pose.velR = 0;
  }

  /** Vuelve a la pose inicial (reset visual del modelo; NO mueve la unidad física). */
  reiniciar() {
    this.#activos.clear();
    this.pose = this.#poseInicial();
  }

  /**
   * Integra dt segundos que terminan en ahoraMs. Con varios movimientos a la vez se
   * SUMAN: orugas (cada oruga acotada a ±100 %) y articulaciones (±1 por unión).
   * Ej.: AVANZAR [1,1] + GIRAR_DERECHA [1,−1] = [1,0] → avanza girando a la derecha.
   * @returns {boolean} true si algo se movió
   */
  paso(dt, ahoraMs) {
    if (!this.#activos.size || dt <= 0) {
      this.pose.velL = this.pose.velR = 0;
      return false;
    }
    const inicioMs = ahoraMs - dt * 1000;
    let cmdL = 0;
    let cmdR = 0;
    const juntas = {};
    for (const a of this.#activos.values()) {
      // Fracción de este paso que cae ANTES del vencimiento de ese movimiento
      const f = Math.max(0, Math.min(dt, (a.hasta - inicioMs) / 1000)) / dt;
      if (f <= 0) continue;
      cmdL += a.orugas[0] * f;
      cmdR += a.orugas[1] * f;
      for (const [k, signo] of Object.entries(a.juntas)) juntas[k] = (juntas[k] || 0) + signo * f;
    }
    const acotar = (x) => Math.max(-1, Math.min(1, x));
    let movio = false;

    // ---- Orugas (desplazamiento diferencial) ----
    const v0 = this.#traccion.velocidadOruga;
    const vL = acotar(cmdL) * v0;
    const vR = acotar(cmdR) * v0;
    if (vL !== 0 || vR !== 0) {
      const v = (vR + vL) / 2;
      const w = (vR - vL) / this.#separacion;
      const p = this.pose;
      // integración con el rumbo medio del paso (menos deriva que Euler simple)
      const rumboMedio = p.rumbo + (w * dt) / 2;
      p.x += v * Math.cos(rumboMedio) * dt;
      p.z -= v * Math.sin(rumboMedio) * dt;
      p.rumbo = Cinematica.normalizar(p.rumbo + w * dt);
      p.orugaL += vL * dt;
      p.orugaR += vR * dt;
      movio = true;
    }
    this.pose.velL = vL;
    this.pose.velR = vR;

    // ---- Articulaciones con límites ----
    const topes = new Set();
    for (const [k, mando] of Object.entries(juntas)) {
      const art = this.#articulaciones[k];
      const actual = this.pose.juntas[k];
      let nuevo = actual + acotar(mando) * art.velocidad * dt;
      if (art.max !== null && nuevo >= art.max) { nuevo = art.max; topes.add(`${k}:1`); }
      if (art.min !== null && nuevo <= art.min) { nuevo = art.min; topes.add(`${k}:-1`); }
      if (art.min === null && art.max === null) nuevo = Cinematica.normalizarGrados(nuevo);
      if (nuevo !== actual) movio = true;
      this.pose.juntas[k] = nuevo;
    }

    // Se retira lo que venció o lo que ya no puede moverse (todas sus uniones en el límite)
    for (const [nombre, a] of this.#activos) {
      for (const [k, signo] of Object.entries(a.juntas)) if (topes.has(`${k}:${signo}`)) delete a.juntas[k];
      const sinOrugas = a.orugas[0] === 0 && a.orugas[1] === 0;
      if (ahoraMs >= a.hasta || (sinOrugas && Object.keys(a.juntas).length === 0)) this.#activos.delete(nombre);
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
