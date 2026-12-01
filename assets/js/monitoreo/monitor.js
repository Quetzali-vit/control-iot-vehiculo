// MONITOREO: carga inicial por REST y resincronización disparada por WebSocket.
//
// Reglas de negocio que se respetan aquí:
// - El último movimiento sale de GET /vehiculos/{id}/estado y se actualiza con
//   eventos WSS válidos del MISMO vehículo, vengan de donde vengan.
// - La tabla solo muestra movimientos INDIVIDUALES persistidos que devuelve
//   GET /vehiculos/{id}/historial. Un evento WSS nunca se inserta directamente:
//   dispara una consulta al historial confirmado.
// - Los pasos internos de una DEMO (demo_movimiento) actualizan la tarjeta de
//   último estado, pero NO piden historial: el backend no los persiste.
// - Una respuesta REST vieja jamás sobrescribe información más nueva (se comparan
//   los sellos de cada petición y la marca temporal del estado).
import { CONFIG } from "../config.js";
import { contexto } from "../estado/contexto.js";
import { Errores } from "../utils/errores.js";
import { Fechas } from "../utils/fechas.js";

// Eventos WSS que SÍ corresponden a un movimiento individual persistido
const EVENTOS_MOVIMIENTO = new Set(["movimiento"]);
// Eventos de DEMO: actualizan la tarjeta, no el historial individual
const EVENTOS_DEMO_ESTADO = new Set(["demo_movimiento", "demo_inicio", "demo_fin", "demo_cancelada"]);

export class Monitor {
  #servicios;
  #store;
  #avisar;
  // Sellos crecientes: descartan respuestas que lleguen fuera de orden
  #selloEstado = 0;
  #selloHistorial = 0;
  #ultimoEstadoAplicado = 0;
  #ultimoHistorialAplicado = 0;
  #historialPendiente = null;   // temporizador de la resincronización agrupada
  #historialEnCurso = false;
  #historialRepetir = false;

  constructor({ servicios, store, avisar }) {
    this.#servicios = servicios;
    this.#store = store;
    this.#avisar = avisar;
  }

  /** Normaliza EstadoRespuesta a lo que pinta la tarjeta. */
  #aUltimoMovimiento(datos, origen) {
    return {
      comando: datos.comando ?? null,
      codigo: Number.isInteger(datos.codigo) ? datos.codigo : null,
      fecha: datos.fecha_actualizacion ?? null,
      conectado: Boolean(datos.conectado),
      vehiculo: datos.vehiculo ?? null,
      origen,                       // "rest" | "wss"
      recibido: Date.now(),
    };
  }

  /** ¿La información nueva es posterior a la que ya está en pantalla? */
  #esMasNuevo(nuevo, actual) {
    if (!actual) return true;
    const fNuevo = Fechas.aFecha(nuevo.fecha);
    const fActual = Fechas.aFecha(actual.fecha);
    if (fNuevo && fActual && fNuevo.getTime() !== fActual.getTime()) return fNuevo > fActual;
    // Con la misma marca (o sin marca), un evento WSS gana a una respuesta REST:
    // el WebSocket avisa antes de que el GET alcance a reflejarlo.
    if (nuevo.origen === "wss" && actual.origen === "rest") return true;
    if (nuevo.origen === "rest" && actual.origen === "wss") return false;
    return true;
  }

  // ----- Último estado por REST -----
  async cargarEstado() {
    const sello = ++this.#selloEstado;
    this.#store.set({ estadoCargando: true });
    try {
      const datos = await this.#servicios.ultimoEstado();
      if (sello < this.#ultimoEstadoAplicado) return;           // respuesta atrasada
      this.#ultimoEstadoAplicado = sello;
      const nuevo = this.#aUltimoMovimiento(datos, "rest");
      const actual = this.#store.get().ultimoMovimiento;
      if (this.#esMasNuevo(nuevo, actual)) this.#store.set({ ultimoMovimiento: nuevo });
      this.#store.set({ estadoCargando: false, estadoError: "" });
    } catch (error) {
      if (sello < this.#ultimoEstadoAplicado) return;
      this.#store.set({ estadoCargando: false, estadoError: Errores.mensaje(error) });
    }
  }

  // ----- Historial persistido por REST -----
  async cargarHistorial() {
    if (this.#historialEnCurso) {          // evita consultas simultáneas
      this.#historialRepetir = true;
      return;
    }
    this.#historialEnCurso = true;
    const sello = ++this.#selloHistorial;
    this.#store.set({ historialCargando: true });
    try {
      const { movimientos, total } = await this.#servicios.historial();
      if (sello >= this.#ultimoHistorialAplicado) {
        this.#ultimoHistorialAplicado = sello;
        this.#store.set({ historial: movimientos, historialTotal: total,
          historialCargando: false, historialError: "", historialListo: true });
      }
    } catch (error) {
      if (sello >= this.#ultimoHistorialAplicado) {
        this.#store.set({ historialCargando: false, historialError: Errores.mensaje(error) });
      }
    } finally {
      this.#historialEnCurso = false;
      if (this.#historialRepetir) {        // llegaron más eventos mientras se consultaba
        this.#historialRepetir = false;
        this.#programarHistorial(0);
      }
    }
  }

  /**
   * Agrupa varios eventos seguidos en una sola consulta al historial.
   * El backend escribe el registro justo después de publicar el evento, así que
   * se espera un momento antes de preguntar por la persistencia confirmada.
   */
  #programarHistorial(espera = CONFIG.MONITOREO_RESINC_MS) {
    clearTimeout(this.#historialPendiente);
    this.#historialPendiente = setTimeout(() => this.cargarHistorial(), espera);
  }

  /** Carga inicial (al abrir MONITOREO) y resincronización tras reconectar. */
  async sincronizar({ motivo = "carga" } = {}) {
    clearTimeout(this.#historialPendiente);
    this.#store.set({ monitoreoSincronizado: motivo });
    await Promise.allSettled([this.cargarEstado(), this.cargarHistorial()]);
  }

  /** Eventos del WebSocket compartido con CONTROL. */
  onEventoWs(evento) {
    if (!evento || typeof evento !== "object") return;
    if (evento.id_vehiculo !== undefined && evento.id_vehiculo !== contexto.actual()) return;
    const tipo = evento.evento;
    if (tipo === "pong") return;

    // "estado_actual" lo manda el servidor al conectarse: refleja lo guardado
    if (tipo === "estado_actual" || EVENTOS_MOVIMIENTO.has(tipo) || EVENTOS_DEMO_ESTADO.has(tipo)) {
      if (typeof evento.comando === "string") {
        const nuevo = {
          comando: evento.comando,
          codigo: Number.isInteger(evento.codigo) ? evento.codigo : null,
          // «estado_actual» describe el estado GUARDADO: su hora real es fecha_actualizacion.
          // El timestamp de ese mensaje es solo la hora en que se abrió el WebSocket.
          fecha: tipo === "estado_actual" ? (evento.fecha_actualizacion ?? null) : (evento.timestamp ?? null),
          conectado: typeof evento.conectado === "boolean" ? evento.conectado
            : Boolean(this.#store.get().ultimoMovimiento?.conectado),
          vehiculo: this.#store.get().ultimoMovimiento?.vehiculo ?? null,
          origen: tipo === "estado_actual" ? "rest" : "wss",
          esDemo: EVENTOS_DEMO_ESTADO.has(tipo),
          recibido: Date.now(),
        };
        if (this.#esMasNuevo(nuevo, this.#store.get().ultimoMovimiento)) this.#store.set({ ultimoMovimiento: nuevo });
      }
    }

    // Solo un movimiento individual pide el historial confirmado.
    // Los pasos de DEMO no se guardan en historial_comandos, así que no se consulta.
    if (EVENTOS_MOVIMIENTO.has(tipo)) this.#programarHistorial();
  }

  /** Tras recuperar el WebSocket se vuelve a leer todo: pudo perderse algún evento. */
  onReconexionWs() {
    this.sincronizar({ motivo: "reconexion" });
    this.#avisar?.("WebSocket recuperado: se volvió a consultar el estado y el historial.", "ok");
  }

  /**
   * Cambio de unidad (4.3): se olvida todo lo de la unidad anterior y las
   * respuestas que aún vengan en camino para ella se descartan por sello.
   */
  reiniciar() {
    clearTimeout(this.#historialPendiente);
    this.#ultimoEstadoAplicado = ++this.#selloEstado;
    this.#ultimoHistorialAplicado = ++this.#selloHistorial;
    this.#historialRepetir = false;
    this.#store.set({ ultimoMovimiento: null, estadoError: "", historial: [], historialTotal: null,
      historialListo: false, historialError: "" });
  }
}
