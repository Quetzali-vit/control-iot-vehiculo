// Sesión WSS real del navegador con el servidor de AWS.
// Su estado indica la conexión de ESTE navegador, no la del vehículo físico.
//
// 4.3: el canal está protegido. El token de sesión viaja en la cadena de consulta
// (el navegador no puede mandar encabezados al abrir un WebSocket) y el servidor
// comprueba que esa persona tenga acceso a ESA unidad. Al cambiar de unidad se
// cierra la suscripción anterior antes de abrir la nueva: nunca hay dos a la vez.
import { CONFIG, RUTAS } from "../config.js";
import { contexto } from "../estado/contexto.js";
import { sesion } from "../estado/sesion.js";

export class ClienteWs {
  // Códigos de cierre que manda la API (ver app/routers/websocket.py)
  static CIERRE_SIN_SESION = 4401;
  static CIERRE_SIN_PERMISO = 4403;
  static CIERRE_NO_EXISTE = 4404;

  #onEstado;
  #onMensaje;
  #onSinSesion;
  #socket = null;
  #intentos = 0;
  #detenido = false;
  #temporizadorReconexion = null;
  #temporizadorPing = null;
  #temporizadorPong = null;

  /**
   * @param {{
   *   onEstado: (estado: "conectando"|"en_linea"|"reconectando"|"desconectado", detalle?: string) => void,
   *   onMensaje: (mensaje: object) => void,
   *   onSinSesion?: () => void,
   * }} opciones
   */
  constructor({ onEstado, onMensaje, onSinSesion }) {
    this.#onEstado = onEstado;
    this.#onMensaje = onMensaje;
    this.#onSinSesion = onSinSesion;

    window.addEventListener("online", () => this.reconectarAhora());
    window.addEventListener("offline", () => this.#socket?.close(4001, "Sin internet"));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.reconectarAhora();
    });
  }

  // =================================================================
  // API pública
  // =================================================================
  conectar() {
    this.#detenido = false;
    this.#intentos = 0;
    this.#abrir();
  }

  reconectarAhora() {
    if (this.#detenido) return;
    const s = this.#socket;
    if (s && (s.readyState === WebSocket.OPEN || s.readyState === WebSocket.CONNECTING)) return;
    this.#intentos = Math.max(this.#intentos, 1);
    this.#abrir();
  }

  /** Cierra la suscripción de la unidad anterior y abre la de la unidad actual. */
  reabrir() {
    this.#detenido = false;
    this.#intentos = 0;
    this.#limpiarTemporizadores();
    const viejo = this.#socket;
    this.#socket = null;            // los eventos del socket viejo se ignoran desde ya
    try {
      viejo?.close(1000, "Cambio de unidad");
    } catch {
      // ya estaba cerrado
    }
    this.#abrir();
  }

  /** Pide al servidor el estado guardado (mensaje "estado" del protocolo). */
  pedirEstado() {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send("estado");
  }

  cerrar() {
    this.#detenido = true;
    this.#limpiarTemporizadores();
    this.#socket?.close(1000, "Cierre solicitado");
  }

  // =================================================================
  // Interno
  // =================================================================
  #construirUrl() {
    return `${CONFIG.WS_BASE_URL}${RUTAS.websocket(contexto.actual())}?token=${encodeURIComponent(sesion.token())}`;
  }

  /** Para mostrar en pantalla, sin el token. */
  #urlVisible() {
    return CONFIG.WS_BASE_URL + RUTAS.websocket(contexto.actual());
  }

  #limpiarTemporizadores() {
    clearTimeout(this.#temporizadorReconexion);
    clearInterval(this.#temporizadorPing);
    clearTimeout(this.#temporizadorPong);
    this.#temporizadorReconexion = this.#temporizadorPing = this.#temporizadorPong = null;
  }

  #iniciarLatido() {
    clearInterval(this.#temporizadorPing);
    this.#temporizadorPing = setInterval(() => {
      if (this.#socket?.readyState !== WebSocket.OPEN) return;
      this.#socket.send("ping");
      clearTimeout(this.#temporizadorPong);
      // Si no llega ningún mensaje a tiempo, la sesión se da por perdida
      this.#temporizadorPong = setTimeout(() => this.#socket?.close(4000, "Sin respuesta al ping"), CONFIG.WS_PONG_TIMEOUT_MS);
    }, CONFIG.WS_PING_MS);
  }

  #programarReconexion(motivo) {
    if (this.#detenido) return;
    const espera = Math.min(CONFIG.WS_RECONEXION_BASE_MS * 2 ** this.#intentos, CONFIG.WS_RECONEXION_MAX_MS);
    const conAzar = Math.round(espera * (0.8 + Math.random() * 0.4));
    this.#intentos += 1;
    this.#onEstado("desconectado", `${motivo}. Reintento en ${Math.ceil(conAzar / 1000)} s`);
    clearTimeout(this.#temporizadorReconexion);
    this.#temporizadorReconexion = setTimeout(() => this.#abrir(), conAzar);
  }

  #abrir() {
    if (this.#detenido) return;
    if (!navigator.onLine) {
      this.#onEstado("desconectado", "Sin internet en este dispositivo");
      return; // se reintenta con el evento "online"
    }
    clearTimeout(this.#temporizadorReconexion);
    if (!sesion.token()) {
      this.#onEstado("desconectado", "Sin sesión");
      return;
    }
    this.#onEstado(this.#intentos === 0 ? "conectando" : "reconectando", this.#urlVisible());

    let ws;
    try {
      ws = new WebSocket(this.#construirUrl());
    } catch {
      this.#programarReconexion("No se pudo abrir el WebSocket");
      return;
    }
    this.#socket = ws;

    ws.addEventListener("open", () => {
      if (this.#socket !== ws) return;
      this.#intentos = 0;
      this.#onEstado("en_linea", this.#urlVisible());
      this.#iniciarLatido();
    });

    ws.addEventListener("message", (evento) => {
      if (this.#socket !== ws) return;
      clearTimeout(this.#temporizadorPong);
      let mensaje;
      try {
        mensaje = JSON.parse(evento.data);
      } catch {
        return; // mensaje no JSON: se ignora
      }
      if (mensaje && typeof mensaje === "object") this.#onMensaje(mensaje);
    });

    ws.addEventListener("close", (evento) => this.#alCerrar(ws, evento));
    // "error" siempre va seguido de "close"; el estado se actualiza ahí.
  }

  #alCerrar(ws, evento) {
    if (this.#socket !== ws) return;
    this.#socket = null;
    clearInterval(this.#temporizadorPing);
    clearTimeout(this.#temporizadorPong);
    if (this.#detenido) {
      this.#onEstado("desconectado", "Conexión cerrada");
      return;
    }
    if (evento.code === ClienteWs.CIERRE_SIN_SESION) {
      // La sesión venció o se cerró: reintentar no sirve de nada
      this.#onEstado("desconectado", "La sesión terminó");
      this.#onSinSesion?.();
      return;
    }
    if (evento.code === ClienteWs.CIERRE_SIN_PERMISO || evento.code === ClienteWs.CIERRE_NO_EXISTE) {
      this.#onEstado("desconectado", evento.code === ClienteWs.CIERRE_NO_EXISTE
        ? "La unidad no existe o no es tuya"
        : "Sin permiso sobre esta unidad");
      return;
    }
    this.#programarReconexion("Se perdió la conexión");
  }
}
