// Selección, inicio y cancelación de DEMO existentes. La secuencia la ejecuta el backend;
// aquí solo se refleja el avance que llega por WebSocket.
import { contexto } from "../estado/contexto.js";
import { Errores } from "../utils/errores.js";

export class ControlDemo {
  #servicios;
  #store;
  #obtenerClave;
  #pedirClave;
  #avisar;
  #iniciando = false;
  #cancelando = false;

  constructor({ servicios, store, obtenerClave, pedirClave, avisar }) {
    this.#servicios = servicios;
    this.#store = store;
    this.#obtenerClave = obtenerClave;
    this.#pedirClave = pedirClave;
    this.#avisar = avisar;
  }

  async sincronizar() {
    try {
      const datos = await this.#servicios.demoEnEjecucion();
      const actual = this.#store.get().demoActiva;
      if (datos?.en_ejecucion) {
        if (!actual || actual.id !== datos.id_demo) {
          this.#store.set({ demoActiva: { id: datos.id_demo, nombre: datos.demo, paso: null, total: null,
            comando: null, fase: "en_curso" } });
        }
      } else if (actual && actual.fase !== "solicitada") {
        this.#store.set({ demoActiva: null });
      }
    } catch {
      // Si la consulta falla, se conserva lo que indique el WebSocket
    }
  }

  async iniciar(idDemo) {
    const store = this.#store;
    const { demoActiva, demos } = store.get();
    if (demoActiva || this.#iniciando) {
      this.#avisar("Ya hay una DEMO en curso. Espera a que termine o cancélala.", "aviso");
      return;
    }
    const demo = demos.find((d) => d.id_demo === idDemo);
    if (!demo) {
      this.#avisar("Elige una DEMO de la lista.", "aviso");
      return;
    }
    const clave = this.#obtenerClave();
    if (!clave) {
      this.#pedirClave("Inicia sesión para ejecutar la DEMO.");
      return;
    }

    this.#iniciando = true;
    store.set({ demoActiva: { id: idDemo, nombre: demo.nombre, paso: 0, total: null, comando: null, fase: "solicitada" } });
    try {
      const { status, datos } = await this.#servicios.iniciarDemo(idDemo, clave);
      const actual = store.get().demoActiva;
      if (actual?.id === idDemo && actual.fase === "solicitada") {
        store.set({ demoActiva: { ...actual, total: datos?.total_movimientos ?? null, fase: "aceptada" } });
      }
      this.#avisar(`DEMO «${demo.nombre}» aceptada por la API (${status}). Sigue el avance por WebSocket.`, "ok");
    } catch (error) {
      if (store.get().demoActiva?.fase === "solicitada") store.set({ demoActiva: null });
      const mensaje = Errores.mensaje(error);
      if (!this.#manejarErrorClave(error, mensaje)) this.#avisar(`DEMO: ${mensaje}`, "error");
      if (error?.status === 409) this.sincronizar();
    } finally {
      this.#iniciando = false;
    }
  }

  async cancelar() {
    if (!this.#store.get().demoActiva || this.#cancelando) return;
    const clave = this.#obtenerClave();
    if (!clave) {
      this.#pedirClave("Inicia sesión para cancelar la DEMO.");
      return;
    }
    this.#cancelando = true;
    try {
      const { datos } = await this.#servicios.cancelarDemo(clave);
      this.#avisar(datos?.mensaje || "Cancelación aceptada por la API.", "ok");
    } catch (error) {
      const mensaje = Errores.mensaje(error);
      if (error?.status === 404) {
        this.#store.set({ demoActiva: null });
        this.#avisar("No había una DEMO en curso.", "aviso");
      } else if (!this.#manejarErrorClave(error, mensaje)) {
        this.#avisar(`Cancelar DEMO: ${mensaje}`, "error");
      }
    } finally {
      this.#cancelando = false;
    }
  }

  onEventoWs(evento) {
    if (!evento || evento.id_vehiculo !== contexto.actual()) return;
    const store = this.#store;
    const actual = store.get().demoActiva;

    switch (evento.evento) {
      case "demo_inicio":
        store.set({ demoActiva: { id: evento.id_demo, nombre: evento.demo, paso: 0,
          total: evento.total_movimientos ?? null, comando: null, fase: "en_curso" } });
        break;
      case "demo_movimiento":
        store.set({ demoActiva: { ...(actual || {}), id: evento.id_demo, nombre: evento.demo,
          paso: evento.orden ?? null, total: evento.total_movimientos ?? actual?.total ?? null,
          comando: evento.comando, codigo: evento.codigo, duracion: evento.duracion_ms, fase: "en_curso" } });
        break;
      case "demo_fin":
        store.set({ demoActiva: null });
        this.#avisar(`DEMO «${evento.demo ?? ""}» terminada (evento demo_fin).`, "ok");
        break;
      case "demo_cancelada":
        store.set({ demoActiva: null });
        this.#avisar(evento.mensaje || "DEMO cancelada.", "aviso");
        break;
      case "demo_error":
        store.set({ demoActiva: null });
        this.#avisar(evento.mensaje || "La DEMO se detuvo por un error.", "error");
        break;
      default:
        break;
    }
  }

  #manejarErrorClave(error, mensaje) {
    if (error?.status === 401 || error?.status === 403) {
      this.#pedirClave(mensaje, error.status === 403);
      return true;
    }
    return false;
  }
}
