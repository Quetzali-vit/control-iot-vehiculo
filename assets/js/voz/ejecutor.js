// Ejecuta un plan de voz por el MISMO coordinador de CONTROL (fuente «voz»).
// Reglas: entre movimientos distintos se manda DETENER y una pausa corta; al terminar
// o al cortar, DETENER. Si alguien pulsa DETENER (en CONTROL, Esc o en la ventana) o usa
// otro control, el plan se corta en el acto.

import { CONFIG_VOZ } from "./config.js";

const C = CONFIG_VOZ;

export class EjecutorVoz {
  #adaptador;
  #pulsarBoton;
  #store;
  #turno = null;   // { cancelado, motivo, despertar }

  /**
   * @param {{adaptador: import("../control/adaptador-coordinador.js").AdaptadorCoordinador,
   *          pulsarBoton: (nombre: string) => void, store: object}} deps
   */
  constructor({ adaptador, pulsarBoton, store }) {
    this.#adaptador = adaptador;
    this.#pulsarBoton = pulsarBoton;
    this.#store = store;
  }

  get ocupado() {
    return this.#turno !== null;
  }

  /** Corta el plan en curso (no manda DETENER: eso lo hace quien corta o el final del plan). */
  cancelar(motivo = "cancelado") {
    if (!this.#turno || this.#turno.cancelado) return;
    this.#turno.cancelado = true;
    this.#turno.motivo = motivo;
    this.#turno.despertar?.();
  }

  /**
   * @param {{tipo: string, pasos: {comando: string, ms: number, funcion?: boolean}[], comando?: string}} plan
   * @param {(i: number, total: number, paso: object) => void} [alPaso]
   * @returns {Promise<{ok: boolean, motivo?: string}>}
   */
  async ejecutar(plan, alPaso = () => {}) {
    if (plan.tipo === "detener") {
      this.cancelar("DETENER");
      await this.#enviar(C.DETENER);
      return { ok: true };
    }
    if (plan.tipo === "funcion") {
      this.#pulsarBoton(plan.comando);
      return { ok: true };
    }
    if (this.#turno) this.cancelar("otra orden de voz");
    const turno = { cancelado: false, motivo: "", despertar: null };
    this.#turno = turno;
    const quitar = this.#vigilarOtrosControles(turno);
    let anterior = null;
    try {
      for (let i = 0; i < plan.pasos.length; i += 1) {
        if (turno.cancelado) break;
        const paso = plan.pasos[i];
        alPaso(i, plan.pasos.length, paso);
        if (paso.funcion) {
          if (anterior) await this.#enviar(C.DETENER);
          anterior = null;
          this.#pulsarBoton(paso.comando);
          await this.#esperar(C.PAUSA_ENTRE_MOVIMIENTOS_MS, turno);
          continue;
        }
        // Cambio de movimiento: primero se detiene el anterior y se deja respirar al carrito
        if (anterior && anterior !== paso.comando) {
          await this.#enviar(C.DETENER);
          await this.#esperar(C.PAUSA_ENTRE_MOVIMIENTOS_MS, turno);
          if (turno.cancelado) break;
        }
        await this.#enviar(paso.comando);
        anterior = paso.comando;
        await this.#esperar(paso.ms, turno);
      }
    } catch (error) {
      turno.cancelado = true;
      turno.motivo = error?.message || String(error);
    } finally {
      quitar();
      if (this.#turno === turno) this.#turno = null;
    }
    // Si lo cortó un DETENER u otro control, ese ya manda: no se le encima otro DETENER
    if (!(turno.cancelado && ["DETENER", "otro control"].includes(turno.motivo))) await this.#enviar(C.DETENER).catch(() => {});
    return turno.cancelado ? { ok: false, motivo: turno.motivo } : { ok: true };
  }

  #enviar(nombre) {
    return this.#adaptador.enviar(nombre);
  }

  #esperar(ms, turno) {
    return new Promise((resolver) => {
      const reloj = setTimeout(fin, ms);
      function fin() {
        clearTimeout(reloj);
        turno.despertar = null;
        resolver();
      }
      turno.despertar = fin;
    });
  }

  /** Una orden de otra fuente (DETENER de CONTROL, Esc, joystick…) corta el plan. */
  #vigilarOtrosControles(turno) {
    const desde = this.#store.get().acciones[0]?.id ?? 0;
    return this.#store.subscribe((s) => {
      const ajena = s.acciones.find((a) => a.id > desde && a.fuente !== this.#adaptador.fuente);
      if (!ajena || turno.cancelado) return;
      turno.cancelado = true;
      turno.motivo = ajena.nombre === C.DETENER ? "DETENER" : "otro control";
      turno.despertar?.();
    });
  }
}
