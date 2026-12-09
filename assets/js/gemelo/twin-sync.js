// Sincronización del gemelo REAL con los eventos WSS de la API (práctica 5.4).
// Módulo PURO (sin DOM ni Three.js): se prueba en Node.
//
// Qué significa cada evento (contrato real, app/websocket/eventos.py de la API):
// · "movimiento":      la API ACEPTÓ un comando y lo publicó. El ESP32 lo recibe por
//                      el mismo canal y lo sostiene 4 s. NO es confirmación física.
// · "demo_movimiento": paso de una DEMO del servidor, con duracion_ms.
// · "demo_fin" / "demo_cancelada" / "demo_error": la DEMO terminó: se detiene.
// · "estado_actual":   último comando GUARDADO en RDS (no es telemetría medida).
//                      Nunca se reproduce: reproducirlo movería el gemelo con
//                      órdenes viejas.
// No hay sensores en la unidad: la pose del gemelo siempre es ESTIMADA.
import { DURACIONES, COMANDO_STOP } from "./twin-config.js";
import { NombresComando } from "../utils/nombres-comando.js";

const EVENTOS_MOVIMIENTO = new Set(["movimiento", "demo_movimiento"]);
const EVENTOS_FIN_DEMO = new Set(["demo_fin", "demo_cancelada", "demo_error"]);
const RECORDAR = 64;

export class SincronizadorGemelo {
  #cinematica;
  #idVehiculo;
  #vistos = [];               // claves de eventos ya aplicados (anti-duplicados)
  #ultimoTs = -Infinity;      // marca del último evento aplicado (anti-desorden)
  #desfase = null;            // reloj del navegador − reloj del servidor (mínimo visto)
  #enviados = new Map();      // código → hora en que CONTROL lo pidió por REST

  /**
   * @param {{cinematica: object, idVehiculo: () => number}} deps
   */
  constructor({ cinematica, idVehiculo }) {
    this.#cinematica = cinematica;
    this.#idVehiculo = idVehiculo;
    this.estado = {
      pose: "estimada",          // estimada | desconocida
      ultimo: null,              // { nombre, codigo, evento, fase, recibido, latenciaRestMs }
      guardado: null,            // último estado_actual (solo informativo)
      ignorados: 0,
    };
  }

  /** CONTROL pidió este comando por REST (para medir REST → WSS). */
  notarEnvio(codigo, ahoraMs) {
    this.#enviados.set(codigo, ahoraMs);
  }

  /** Se perdió la conexión o se cambió de unidad: no se sabe dónde quedó. */
  marcarDesconocida() {
    this.#cinematica.detener();
    this.estado.pose = "desconocida";
  }

  /** Cambio de unidad: se olvida todo lo de la anterior. */
  reiniciar() {
    this.#vistos = [];
    this.#ultimoTs = -Infinity;
    this.#desfase = null;
    this.#enviados.clear();
    this.estado.ultimo = null;
    this.estado.guardado = null;
    this.marcarDesconocida();
  }

  /**
   * Aplica un mensaje del WebSocket al gemelo REAL.
   * @returns {{aplicado: boolean, motivo: string}}
   */
  recibir(evento, recibidoMs) {
    const r = this.#validar(evento, recibidoMs);
    if (!r.ok) {
      if (r.motivo !== "otro_tipo") this.estado.ignorados += 1;
      return { aplicado: false, motivo: r.motivo };
    }
    const { tipo, nombre, edadMs } = r;

    if (tipo === "estado_actual") {
      this.estado.guardado = { nombre, codigo: evento.codigo, fecha: evento.fecha_actualizacion, conectado: evento.conectado };
      return { aplicado: false, motivo: "estado_no_se_reproduce" };
    }

    if (EVENTOS_FIN_DEMO.has(tipo)) {
      this.#cinematica.detener();
      this.#registrar(evento, nombre || COMANDO_STOP, tipo, recibidoMs);
      return { aplicado: true, motivo: tipo };
    }

    // movimiento / demo_movimiento
    if (nombre === COMANDO_STOP) {
      this.#cinematica.detener();
    } else {
      const total = tipo === "demo_movimiento" ? Number(evento.duracion_ms) || 0 : DURACIONES.movimientoMs;
      const restante = total - Math.max(0, edadMs);
      if (restante <= 0) {
        this.estado.ignorados += 1;
        return { aplicado: false, motivo: "obsoleto" };
      }
      const movio = this.#cinematica.aplicar(nombre, restante, recibidoMs);
      if (!movio) {
        this.#registrar(evento, nombre, tipo, recibidoMs);
        return { aplicado: false, motivo: "sin_movimiento_en_modelo" };
      }
    }
    this.estado.pose = "estimada";
    this.#registrar(evento, nombre, tipo, recibidoMs);
    return { aplicado: true, motivo: "ok" };
  }

  #registrar(evento, nombre, tipo, recibidoMs) {
    const enviado = this.#enviados.get(evento.codigo);
    const latenciaRestMs = enviado && recibidoMs - enviado < 15000 ? recibidoMs - enviado : null;
    if (enviado) this.#enviados.delete(evento.codigo);
    this.estado.ultimo = { nombre, codigo: evento.codigo, evento: tipo, fase: "reportado (WSS)", recibido: recibidoMs, latenciaRestMs };
  }

  #validar(evento, recibidoMs) {
    if (!evento || typeof evento !== "object") return { ok: false, motivo: "no_json" };
    const tipo = evento.evento;
    if (!EVENTOS_MOVIMIENTO.has(tipo) && !EVENTOS_FIN_DEMO.has(tipo) && tipo !== "estado_actual") return { ok: false, motivo: "otro_tipo" };
    if (evento.id_vehiculo !== this.#idVehiculo()) return { ok: false, motivo: "otro_vehiculo" };
    if (EVENTOS_MOVIMIENTO.has(tipo) && !Number.isInteger(evento.codigo)) return { ok: false, motivo: "codigo_invalido" };

    // El nombre viene del catálogo; los nombres viejos de la cabina se traducen
    const nombre = evento.comando ? NombresComando.variantes(String(evento.comando).toUpperCase())[0] : null;
    if (tipo === "estado_actual") return { ok: true, tipo, nombre, edadMs: 0 };

    const ts = Date.parse(evento.timestamp);
    if (Number.isNaN(ts)) return { ok: false, motivo: "sin_hora" };

    const clave = `${tipo}|${evento.codigo}|${evento.timestamp}|${evento.orden ?? ""}|${evento.id_demo ?? ""}`;
    if (this.#vistos.includes(clave)) return { ok: false, motivo: "duplicado" };
    if (ts < this.#ultimoTs) return { ok: false, motivo: "fuera_de_orden" };

    // Relojes distintos: el desfase mínimo observado aproxima (red + diferencia de relojes)
    const bruto = recibidoMs - ts;
    this.#desfase = this.#desfase === null ? bruto : Math.min(this.#desfase, bruto);
    const edadMs = bruto - this.#desfase;

    this.#vistos.push(clave);
    if (this.#vistos.length > RECORDAR) this.#vistos.shift();
    this.#ultimoTs = ts;
    return { ok: true, tipo, nombre, edadMs };
  }
}
