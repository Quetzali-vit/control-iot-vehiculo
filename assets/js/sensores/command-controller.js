// Copia de la práctica 5.2 (practica-5-2-sensores-iot/js/command-controller.js), sin cambios de lógica.
// Árbitro de comandos: decide qué orden sale y cuándo. Puro: no toca el DOM
// ni la red; avisa mediante callbacks (onComando, onDetener).
//
// Reglas (práctica 5.2, paso 5.4 y 6.x):
// - Un movimiento activo a la vez. Solo se manda una orden en la TRANSICIÓN
//   (nunca una por muestra del sensor).
// - Neutral → DETENER. Conflicto o dato inválido → DETENER y desarme.
// - Dejar de estar horizontal, perder sensores o cambiar de modo → desarme y DETENER.
// - Para rearmar hace falta estar horizontal (habilitado) y un neutral visto después.
// - Una sacudida envía su comando como pulso: a los PULSO_SIMULADO_MS se emite
//   el DETENER (tick). El frenado contrario no genera otra orden (lo bloquea ShakeEngine).

import { CONFIG } from "./config.js";

/** Sentido de sacudida → gesto (la aplicación lo usa para mostrar el gesto). */
export const GESTO_SACUDIDA = Object.freeze({
  arriba: "sacudirArriba",
  abajo: "sacudirAbajo",
  derecha: "cabinaDerecha",
  izquierda: "cabinaIzquierda",
});

export class CommandController {
  #comandos;            // gesto → nombre de comando (o null si no existe en el catálogo)
  #onComando;
  #onDetener;
  #habilitado = false;  // el usuario mantiene pulsado el control
  #armado = false;
  #neutralVisto = false;
  #activo = null;       // gesto de movimiento en curso
  #pulsoHasta = 0;      // fin del pulso de una sacudida

  /**
   * @param {{
   *   comandos: Record<string, string|null>,
   *   onComando: (nombre: string, gesto: string) => void,
   *   onDetener: (motivo: string) => void,
   * }} opciones
   */
  constructor({ comandos, onComando, onDetener }) {
    this.#comandos = comandos;
    this.#onComando = onComando;
    this.#onDetener = onDetener;
  }

  get armado() { return this.#armado; }
  get activo() { return this.#activo; }

  /** Habilitado = sensores activos, calibrados y teléfono horizontal (lo decide App). */
  setHabilitado(valor) {
    this.#habilitado = Boolean(valor);
    if (!this.#habilitado) this.desarmar("habilitacion-soltada");
  }

  /** Arma solo si hay habilitación mantenida y un neutral reciente. */
  armar() {
    if (!this.#habilitado || !this.#neutralVisto) return false;
    this.#armado = true;
    return true;
  }

  /** Desarma y, si había un movimiento en curso, manda DETENER una sola vez. */
  desarmar(motivo) {
    const habiaMovimiento = this.#activo !== null || this.#pulsoHasta > 0;
    this.#armado = false;
    this.#neutralVisto = false;
    this.#activo = null;
    this.#pulsoHasta = 0;
    if (habiaMovimiento) this.#onDetener(motivo);
  }

  /** Procesa el gesto estable de la orientación o el pulso de una sacudida. */
  procesarGesto(gesto, t) {
    if (gesto === "neutral") {
      this.#neutralVisto = true;
      if (this.#activo !== null) {
        this.#activo = null;
        this.#onDetener("neutral");
      }
      return;
    }
    if (gesto === "conflicto" || gesto === "invalido") {
      this.desarmar(gesto);
      return;
    }
    // Mientras corre un pulso de sacudida no se mezclan órdenes de inclinación
    if (!this.#armado || this.#pulsoHasta > 0) return;

    if (this.#activo !== null) {
      // Otro movimiento mientras uno está activo: conflicto → DETENER y desarme
      if (gesto !== this.#activo) this.desarmar("conflicto");
      return;
    }
    this.#enviar(gesto, t);
  }

  /** Sacudida reconocida: pulso simulado. Arriba/abajo → brazo; derecha/izquierda → cabina. */
  procesarSacudida(sentido, t) {
    if (!this.#armado || this.#activo !== null) return;
    const gesto = GESTO_SACUDIDA[sentido];
    if (gesto) this.#enviar(gesto, t, true);
  }

  /** Llamar en cada muestra: termina los pulsos cuando vence su tiempo. */
  tick(t) {
    if (this.#pulsoHasta > 0 && t >= this.#pulsoHasta) {
      this.#pulsoHasta = 0;
      this.#onDetener("pulso-terminado");
    }
  }

  #enviar(gesto, t, esPulso = false) {
    const nombre = this.#comandos[gesto];
    if (!nombre) return; // gesto sin comando en el catálogo: bloqueado, no se envía nada
    if (esPulso) this.#pulsoHasta = t + CONFIG.PULSO_SIMULADO_MS;
    else this.#activo = gesto;
    this.#onComando(nombre, gesto);
  }
}
