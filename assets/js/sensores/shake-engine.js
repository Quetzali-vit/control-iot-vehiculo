// Copia de la práctica 5.2 (practica-5-2-sensores-iot/js/shake-engine.js), sin cambios de lógica.
// Motor de sacudidas: detecta el movimiento del teléfono en horizontal.
// Puro: no toca el DOM ni la red.
//
// 1) GravityProjector: estima la gravedad y proyecta la aceleración lineal en dos
//    ejes: vertical (arriba/abajo, brazo) y lateral (derecha/izquierda, cabina).
//    Sin gravedad fiable devuelve null y las sacudidas se deshabilitan.
// 2) ShakeEngine: reconoce la PRIMERA fase de una sacudida. Al reconocerla bloquea
//    todos los gestos durante BLOQUEO_SACUDIDA_MS, así que el frenado no genera otra orden.

import { CONFIG } from "./config.js";

export class GravityProjector {
  #g = null; // estimación de gravedad en ejes del teléfono

  /** Gravedad estimada (copia) o null si aún no hay una fiable. */
  get estimacion() {
    return this.#g ? { ...this.#g } : null;
  }

  /**
   * @param {{incluyeGravedad?: {x,y,z}|null, aceleracion?: {x,y,z}|null}} muestra
   * @returns {{vertical: number, lateral: number|null}|null} aceleración en m/s² o null
   */
  procesar(muestra) {
    const incl = muestra.incluyeGravedad;
    const hayIncl = Boolean(incl) && [incl.x, incl.y, incl.z].every(Number.isFinite);
    if (hayIncl) {
      // Solo se actualiza la gravedad cuando la lectura total parece reposo (~9.8 m/s²).
      // Durante una sacudida la lectura sube y NO debe contaminar la estimación.
      const modIncl = Math.hypot(incl.x, incl.y, incl.z);
      if (modIncl >= 7 && modIncl <= 12) {
        const k = CONFIG.FILTRO_GRAVEDAD;
        this.#g = this.#g
          ? { x: k * this.#g.x + (1 - k) * incl.x, y: k * this.#g.y + (1 - k) * incl.y, z: k * this.#g.z + (1 - k) * incl.z }
          : { ...incl };
      } else if (!this.#g) {
        return null; // sin una gravedad inicial fiable no hay referencia
      }
    }
    if (!this.#g) return null;

    // Lineal: la que da el sensor (sin gravedad); si no existe, se resta la gravedad estimada
    const lineal = muestra.aceleracion ?? (hayIncl ? {
      x: incl.x - this.#g.x, y: incl.y - this.#g.y, z: incl.z - this.#g.z,
    } : null);
    if (!lineal || ![lineal.x, lineal.y, lineal.z].every(Number.isFinite)) return null;

    // La gravedad debe ser razonable (~9.8 m/s²); si no, la estimación no sirve
    const g = this.#g;
    const mod = Math.hypot(g.x, g.y, g.z);
    if (mod < 7 || mod > 12) return null;
    const vertical = (lineal.x * g.x + lineal.y * g.y + lineal.z * g.z) / mod;

    // Lateral: eje horizontal de la pantalla = perpendicular a la gravedad y a la normal z.
    // Solo tiene sentido con el teléfono horizontal (gravedad sobre el eje x).
    const h = Math.hypot(g.x, g.y);
    const lateral = h >= 0.5 * mod ? (-g.y * lineal.x + g.x * lineal.y) / h : null;
    return { vertical, lateral };
  }

  reiniciar() {
    this.#g = null;
  }
}

const esNumero = (v) => typeof v === "number" && Number.isFinite(v);

export class ShakeEngine {
  #bloqueadoHasta = 0;

  /** true mientras la sacudida bloquea los gestos: la orientación se suspende. */
  ocupado(t) {
    return t < this.#bloqueadoHasta;
  }

  /**
   * @param {{t:number, vertical?:number|null, lateral?:number|null}} muestra
   * @returns {"arriba"|"abajo"|"derecha"|"izquierda"|null} sacudida reconocida en este instante
   */
  procesar({ t, vertical = null, lateral = null }) {
    if (t < this.#bloqueadoHasta) return null;
    const umbral = CONFIG.UMBRAL_SACUDIDA_MS2;
    if (esNumero(vertical)) {
      if (vertical > umbral) return this.#reconocer(t, "arriba");
      if (vertical < -umbral) return this.#reconocer(t, "abajo");
    }
    if (esNumero(lateral)) {
      const l = CONFIG.INVERTIR_CABINA ? -lateral : lateral;
      if (l > umbral) return this.#reconocer(t, "derecha");
      if (l < -umbral) return this.#reconocer(t, "izquierda");
    }
    return null;
  }

  #reconocer(t, sentido) {
    this.#bloqueadoHasta = t + CONFIG.BLOQUEO_SACUDIDA_MS;
    return sentido;
  }

  reiniciar() {
    this.#bloqueadoHasta = 0;
  }
}
