// Coordinador ÚNICO de comandos: lo usan el joystick y todos los botones.
// Reglas: un movimiento a la vez, el último pedido gana, DETENER tiene prioridad
// y las respuestas tardías no vuelven a activar un movimiento ya detenido.
import { CONFIG } from "../config.js";
import { contexto } from "../estado/contexto.js";
import { Errores } from "../utils/errores.js";
import { Dom } from "../utils/dom.js";
import { NombresComando } from "../utils/nombres-comando.js";

export class CoordinadorComandos {
  #servicios;
  #store;
  #obtenerClave;
  #pedirClave;
  #avisar;
  #secuencia = 0;
  #enVuelo = null;          // movimiento en camino: { id, codigo }
  #siguiente = null;        // movimiento en espera (solo uno; el último gana)
  #ultimoStop = 0;          // id del último DETENER solicitado
  #stopAceptado = 0;        // id del último DETENER aceptado por la API
  #respaldoPara = 0;        // evita enviar más de un DETENER de respaldo por cada DETENER

  /**
   * @param {{
   *   servicios: object,
   *   store: object,
   *   obtenerClave: () => string,
   *   pedirClave: (mensaje: string, invalida?: boolean) => void,
   *   avisar: (mensaje: string, tipo?: "ok"|"aviso"|"error") => void,
   * }} deps
   */
  constructor({ servicios, store, obtenerClave, pedirClave, avisar }) {
    this.#servicios = servicios;
    this.#store = store;
    this.#obtenerClave = obtenerClave;
    this.#pedirClave = pedirClave;
    this.#avisar = avisar;
  }

  // =================================================================
  // API pública
  // =================================================================
  porNombre(nombre) {
    return NombresComando.buscar(this.#store.get().catalogo, nombre);
  }

  solicitarPorNombre(nombre, fuente) {
    return this.solicitar(this.porNombre(nombre), fuente);
  }

  detener(fuente = "boton") {
    const comando = this.porNombre(CONFIG.COMANDO_DETENER);
    if (!comando) {
      this.#avisar("El catálogo del vehículo no tiene DETENER.", "error");
      return Promise.resolve({ ok: false, motivo: "sin_detener" });
    }
    // Soltar el joystick después de un DETENER ya pedido no lo repite
    const ultimo = this.#store.get().acciones[0];
    if (fuente === "joystick" && !this.#enVuelo && !this.#siguiente &&
        ultimo?.nombre === CONFIG.COMANDO_DETENER && ultimo.fase !== "error") {
      return Promise.resolve({ ok: true, motivo: "ya_detenido" });
    }
    if (!this.#claveOPedir("Escribe la clave de control para poder detener.")) {
      return Promise.resolve({ ok: false, motivo: "sin_clave" });
    }
    this.#descartarSiguiente("detenido");
    const registro = this.#agregarRegistro(comando, fuente);
    this.#ultimoStop = registro.id;
    // DETENER no espera a nadie: sale de inmediato, aunque haya otro movimiento en camino
    return this.#enviarAhora(comando, registro);
  }

  solicitar(comando, fuente) {
    if (!comando) return Promise.resolve({ ok: false, motivo: "sin_comando" });
    if (comando.nombre === CONFIG.COMANDO_DETENER) return this.detener(fuente);

    if (this.#store.get().demoActiva) {
      this.#avisar("Hay una DEMO en curso. Cancélala o pulsa DETENER.", "aviso");
      return Promise.resolve({ ok: false, motivo: "demo" });
    }
    if (!this.#claveOPedir("Escribe la clave de control para mover el vehículo.")) {
      return Promise.resolve({ ok: false, motivo: "sin_clave" });
    }
    // El mismo comando ya va en camino: no se duplica
    if (this.#enVuelo && this.#enVuelo.codigo === comando.codigo && !this.#siguiente) {
      return Promise.resolve({ ok: false, motivo: "duplicado" });
    }

    if (this.#enVuelo) {
      this.#descartarSiguiente("reemplazado");
      const registro = this.#agregarRegistro(comando, fuente, "en_cola");
      return new Promise((resolver) => {
        this.#siguiente = { comando, registro, resolver };
      });
    }

    const registro = this.#agregarRegistro(comando, fuente);
    return this.#enviarAhora(comando, registro);
  }

  /** Relaciona un evento "movimiento" del WebSocket con la acción que lo produjo. */
  registrarEventoWs(evento) {
    if (evento?.evento !== "movimiento" || evento.id_vehiculo !== contexto.actual()) return;
    const limite = Date.now() - CONFIG.CORRELACION_WS_MS;
    const candidatos = this.#store.get().acciones.filter((r) =>
      !r.ws &&
      r.codigo === evento.codigo &&
      ["solicitado", "aceptado", "superado"].includes(r.fase) &&
      new Date(r.hora).getTime() >= limite);
    const masAntiguo = candidatos[candidatos.length - 1];
    if (masAntiguo) this.#actualizarRegistro(masAntiguo.id, { ws: true, wsHora: evento.timestamp || new Date().toISOString() });
  }

  // =================================================================
  // Registro de acciones (solicitado → aceptado por API → evento recibido)
  // =================================================================
  #agregarRegistro(comando, fuente, fase = "solicitado") {
    const registro = {
      id: ++this.#secuencia,
      nombre: comando.nombre,
      codigo: comando.codigo,
      fuente,
      fase,                    // en_cola | solicitado | aceptado | superado | descartado | error
      http: null,
      ws: false,
      wsHora: null,
      hora: new Date().toISOString(),
      mensaje: "",
    };
    const acciones = [registro, ...this.#store.get().acciones].slice(0, CONFIG.REGISTRO_MAX);
    this.#store.set({ acciones });
    return registro;
  }

  #actualizarRegistro(id, cambios) {
    const acciones = this.#store.get().acciones.map((r) => (r.id === id ? { ...r, ...cambios } : r));
    this.#store.set({ acciones });
  }

  #claveOPedir(mensaje) {
    const clave = this.#obtenerClave();
    if (!clave) this.#pedirClave(mensaje);
    return clave;
  }

  // =================================================================
  // Envío real (POST /vehiculos/{id}/movimientos)
  // =================================================================
  async #enviarAhora(comando, registro) {
    const esStop = comando.nombre === CONFIG.COMANDO_DETENER;
    const clave = this.#obtenerClave();
    if (!esStop) this.#enVuelo = { id: registro.id, codigo: comando.codigo };
    this.#actualizarRegistro(registro.id, { fase: "solicitado" });

    try {
      const { status } = await this.#servicios.ejecutarMovimiento(comando.codigo, clave);

      if (esStop) {
        this.#stopAceptado = Math.max(this.#stopAceptado, registro.id);
        this.#actualizarRegistro(registro.id, { fase: "aceptado", http: status });
        return { ok: true };
      }

      // Respuesta tardía de un movimiento pedido ANTES del último DETENER
      if (registro.id < this.#ultimoStop) {
        this.#actualizarRegistro(registro.id, { fase: "superado", http: status });
        // Si DETENER ya se aceptó antes que este movimiento, se reafirma la detención
        if (this.#stopAceptado >= this.#ultimoStop && this.#respaldoPara !== this.#ultimoStop) {
          this.#respaldoPara = this.#ultimoStop;
          this.detener("respaldo");
        }
        return { ok: false, motivo: "superado" };
      }

      this.#actualizarRegistro(registro.id, { fase: "aceptado", http: status });
      return { ok: true };
    } catch (error) {
      const mensaje = Errores.mensaje(error);
      this.#actualizarRegistro(registro.id, { fase: "error", http: error?.status || null, mensaje });
      if (error?.status === 401 || error?.status === 403) this.#pedirClave(mensaje, error.status === 403);
      else this.#avisar(`${Dom.nombreLegible(comando.nombre)}: ${mensaje}`, "error");
      return { ok: false, motivo: "error", error };
    } finally {
      if (!esStop) {
        this.#enVuelo = null;
        this.#despacharSiguiente();
      }
    }
  }

  #despacharSiguiente() {
    if (!this.#siguiente || this.#enVuelo) return;
    const pendiente = this.#siguiente;
    this.#siguiente = null;
    this.#enviarAhora(pendiente.comando, pendiente.registro).then(pendiente.resolver);
  }

  #descartarSiguiente(motivo) {
    if (!this.#siguiente) return;
    this.#actualizarRegistro(this.#siguiente.registro.id, { fase: "descartado" });
    this.#siguiente.resolver({ ok: false, motivo });
    this.#siguiente = null;
  }
}
