// Unidad (vehículo) sobre la que trabajan CONTROL y MONITOREO en este momento.
//
// En 4.1/4.2 era fija (vehículo 1). En 4.3 cada comprador elige entre SUS
// unidades, el Administrador entre el inventario y el invitado tiene fija la
// unidad de exhibición que reservó. Cambiar de unidad cierra la suscripción
// WebSocket anterior y vuelve a cargar todo desde la API.

import { CONFIG } from "../config.js";

export class ContextoVehiculo {
  static LLAVE = "control-iot:vehiculo";

  #actual;
  #oyentes = new Set();

  constructor() {
    this.#actual = ContextoVehiculo.#leerGuardado();
  }

  /** Id de la unidad seleccionada. */
  actual() {
    return this.#actual;
  }

  /** Cambia la unidad. Devuelve true si realmente cambió. */
  fijar(id, { recordar = true } = {}) {
    const nuevo = Number(id);
    if (!Number.isInteger(nuevo) || nuevo < 1) return false;
    if (recordar) {
      try {
        localStorage.setItem(ContextoVehiculo.LLAVE, String(nuevo));
      } catch {
        // sin almacenamiento solo dura la visita
      }
    }
    if (nuevo === this.#actual) return false;
    this.#actual = nuevo;
    for (const fn of this.#oyentes) fn(nuevo);
    return true;
  }

  /** Avisa cada vez que cambia la unidad. */
  alCambiar(fn) {
    this.#oyentes.add(fn);
    return () => this.#oyentes.delete(fn);
  }

  static #leerGuardado() {
    try {
      const valor = Number.parseInt(localStorage.getItem(ContextoVehiculo.LLAVE) || "", 10);
      return Number.isInteger(valor) && valor > 0 ? valor : CONFIG.VEHICLE_ID_POR_DEFECTO;
    } catch {
      return CONFIG.VEHICLE_ID_POR_DEFECTO;
    }
  }
}

/** Contexto único de la página. */
export const contexto = new ContextoVehiculo();
