// Cliente del servicio de voz (POST /voice/interpret de la práctica 5.3).
// Usa el MISMO token de la sesión de CONTROL; el servicio pide el catálogo real del carrito a la API.

import { CONFIG_VOZ } from "./config.js";

export class ErrorVoz extends Error {
  constructor(tipo, mensaje, status = 0) {
    super(mensaje);
    this.name = "ErrorVoz";
    this.tipo = tipo;
    this.status = status;
  }
}

export class ClienteVoz {
  #obtenerToken;

  /** @param {{obtenerToken: () => string}} deps */
  constructor({ obtenerToken }) {
    this.#obtenerToken = obtenerToken;
  }

  /** Antepone la palabra clave si la persona no la dijo («avanza» → «carrito avanza»). */
  static conPalabraClave(texto) {
    const limpio = String(texto ?? "").trim();
    const clave = CONFIG_VOZ.PALABRA_CLAVE;
    const normal = limpio.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    return new RegExp(`\\b(${clave}|carito|karrito|karito)\\b`).test(normal) ? limpio : `${clave} ${limpio}`;
  }

  /**
   * @param {{texto?: string, audio?: {blob: Blob, mime: string, duracionMs: number}, idVehiculo: number, signal?: AbortSignal}} solicitud
   * @returns {Promise<object>} { valido, transcripcion, codigo, duracion_ms, motivo, titulo?, pasos? }
   */
  async interpretar({ texto, audio, idVehiculo, signal }) {
    const formulario = new FormData();
    formulario.append("proveedor", CONFIG_VOZ.PROVEEDOR);
    formulario.append("id_vehiculo", String(idVehiculo));
    if (audio) {
      const extension = audio.mime.split("/")[1] || "webm";
      formulario.append("audio", audio.blob, `voz.${extension}`);
      formulario.append("duracion_audio_ms", String(Math.round(audio.duracionMs)));
    } else {
      formulario.append("texto", ClienteVoz.conPalabraClave(texto).slice(0, 200));
    }

    const control = new AbortController();
    const tiempo = setTimeout(() => control.abort("timeout"), CONFIG_VOZ.IA_TIMEOUT_MS);
    const alCancelar = () => control.abort("cancelado");
    signal?.addEventListener("abort", alCancelar, { once: true });
    let respuesta;
    try {
      respuesta = await fetch(CONFIG_VOZ.URL_SERVICIO, {
        method: "POST",
        body: formulario,
        headers: { Authorization: `Bearer ${this.#obtenerToken()}` },
        signal: control.signal,
      });
    } catch {
      if (control.signal.reason === "cancelado") throw new ErrorVoz("cancelado", "Cancelado");
      if (control.signal.reason === "timeout") throw new ErrorVoz("timeout", "La IA no respondió a tiempo");
      throw new ErrorVoz("red", "No se pudo contactar el servicio de voz");
    } finally {
      clearTimeout(tiempo);
      signal?.removeEventListener("abort", alCancelar);
    }

    let datos = null;
    try {
      datos = await respuesta.json();
    } catch {
      datos = null;
    }
    if (respuesta.ok && datos && typeof datos === "object") return datos;

    const detalle = typeof datos?.detail === "string" ? datos.detail : (datos?.detail?.mensaje || datos?.mensaje || "");
    const textos = {
      401: ["sesion", "Tu sesión no es válida para el servicio de voz. Vuelve a iniciar sesión."],
      403: ["permiso", "No tienes permiso para mover este carrito."],
      404: ["no_desplegado", "El servicio de voz no está disponible."],
      413: ["audio", "El audio es muy largo."],
      415: ["audio", "Formato de audio no aceptado."],
      429: ["cuota", "La IA está ocupada (límite de uso). Espera unos segundos."],
      502: ["json_invalido", "La IA respondió algo que no se entiende. Repite la orden."],
      504: ["timeout", "La IA no respondió a tiempo."],
    };
    const [tipo, mensaje] = textos[respuesta.status] ?? ["proveedor", "El servicio de voz tuvo un problema."];
    // Límite de la IA: el servidor ya dice cuál (por minuto o del día) y en cuánto tiempo se renueva
    if (respuesta.status === 429 && detalle) throw new ErrorVoz(datos?.tipo || tipo, detalle, 429);
    throw new ErrorVoz(tipo, detalle && respuesta.status !== 401 ? `${mensaje} (${detalle})` : mensaje, respuesta.status);
  }
}
