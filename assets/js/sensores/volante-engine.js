// Copia de la práctica 5.2 (practica-5-2-sensores-iot/js/volante-engine.js), sin cambios de lógica.
// Motor del volante: interpreta la posición del teléfono en horizontal, como un volante.
// Puro: recibe la gravedad (ejes del teléfono) y el tiempo; devuelve un gesto estable.
//
// Geometría (teléfono horizontal, pantalla hacia ti):
//   giro         = el teléfono gira en su propio plano, como un volante (izquierda/derecha)
//   inclinación  = la parte de arriba se aleja (adelante) o se acerca (atrás) de ti
// Sin gravedad fiable, o si el teléfono no está horizontal, el resultado es "invalido"
// y el árbitro detiene y desarma (regla: nunca mover con datos inválidos).

import { CONFIG } from "./config.js";

const GRADOS = 180 / Math.PI;

/**
 * Ángulos del volante a partir de la gravedad (ejes del teléfono), en grados.
 * Devuelve null si no hay gravedad fiable o el teléfono no está horizontal.
 * @returns {{giro: number, inclinacion: number}|null}
 */
export function anguloVolante(g) {
  if (!g || ![g.x, g.y, g.z].every(Number.isFinite)) return null;
  const mod = Math.hypot(g.x, g.y, g.z);
  if (mod < 7 || mod > 12) return null;            // no es reposo: no sirve de referencia
  if (Math.abs(g.x) < 0.5 * mod) return null;      // no horizontal (la gravedad debe ir sobre el eje largo)
  const giro = Math.atan2(g.y * Math.sign(g.x), Math.abs(g.x)) * GRADOS;
  const inclinacion = Math.asin(Math.max(-1, Math.min(1, g.z / mod))) * GRADOS;
  return { giro, inclinacion };
}

export class VolanteEngine {
  #neutral = null;          // { giro, inclinacion } capturado al calibrar
  #actual = "neutral";      // gesto estable actual
  #candidato = null;        // gesto que espera la estabilidad
  #desde = 0;               // desde cuándo sostiene el candidato

  get calibrado() {
    return this.#neutral !== null;
  }

  /** Guarda la posición neutral (teléfono horizontal y quieto). true si se pudo. */
  calibrar(gravedad) {
    const angulos = anguloVolante(gravedad);
    if (!angulos) return false;
    this.#neutral = angulos;
    this.#restablecerGesto();
    return true;
  }

  /** Quita la calibración: sin neutral no hay gestos. */
  reiniciar() {
    this.#neutral = null;
    this.#restablecerGesto();
  }

  /** Ángulos relativos al neutral, o null si no hay neutral o la gravedad no sirve. */
  relativo(gravedad) {
    if (!this.#neutral) return null;
    const angulos = anguloVolante(gravedad);
    if (!angulos) return null;
    return {
      giro: angulos.giro - this.#neutral.giro,
      inclinacion: angulos.inclinacion - this.#neutral.inclinacion,
    };
  }

  /**
   * Gesto estable: "neutral" | "adelante" | "atras" | "izquierda" | "derecha" |
   * "conflicto" | "invalido".
   */
  procesar(gravedad, t) {
    const r = this.relativo(gravedad);
    if (!r) {
      this.#restablecerGesto();
      return "invalido";
    }
    const crudo = this.#clasificar(r);
    if (crudo === "conflicto") return this.#fijar("conflicto", t);

    // Histéresis: para salir de un gesto hay que volver más cerca del neutral
    if (this.#actual !== "neutral" && this.#actual !== "conflicto" && crudo === "neutral" && this.#dentroDeHisteresis(r, this.#actual)) {
      return this.#actual;
    }
    if (crudo === this.#actual) {
      this.#candidato = null;
      return this.#actual;
    }
    if (crudo !== this.#candidato) {
      this.#candidato = crudo;
      this.#desde = t;
    }
    // Estabilidad: el candidato debe sostenerse ESTABILIDAD_MS antes de cambiar
    if (t - this.#desde >= CONFIG.ESTABILIDAD_MS) return this.#fijar(crudo, t);
    return this.#actual;
  }

  #fijar(gesto, t) {
    if (gesto !== this.#actual) {
      this.#actual = gesto;
      this.#candidato = null;
      this.#desde = t;
    }
    return this.#actual;
  }

  #restablecerGesto() {
    this.#actual = "neutral";
    this.#candidato = null;
    this.#desde = 0;
  }

  #clasificar(r) {
    const enGiro = Math.abs(r.giro) >= CONFIG.ZONA_VOLANTE_GRADOS;
    const enInclinacion = Math.abs(r.inclinacion) >= CONFIG.ZONA_INCLINACION_GRADOS;
    if (enGiro && enInclinacion) return "conflicto";
    if (enGiro) return (r.giro > 0) !== CONFIG.INVERTIR_GIRO ? "derecha" : "izquierda";
    if (enInclinacion) return (r.inclinacion > 0) !== CONFIG.INVERTIR_INCLINACION ? "adelante" : "atras";
    return "neutral";
  }

  #dentroDeHisteresis(r, gesto) {
    const esGiro = gesto === "izquierda" || gesto === "derecha";
    const valor = esGiro ? r.giro : r.inclinacion;
    const zona = esGiro ? CONFIG.ZONA_VOLANTE_GRADOS : CONFIG.ZONA_INCLINACION_GRADOS;
    return Math.abs(valor) > zona - CONFIG.HISTERESIS_GRADOS;
  }
}
