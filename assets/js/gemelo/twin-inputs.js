// Controlador común de las cuatro entradas del gemelo (botones/joystick, gestos,
// giroscopio y voz). Tiene la MISMA forma que el coordinador de CONTROL
// (porNombre, solicitar, solicitarPorNombre, detener), así los paneles de 5.1, 5.2
// y 5.3 se reutilizan sin tocarlos: solo cambia a dónde va la orden.
//
// · DEMO (predeterminado): la orden va al simulador local. Cero peticiones físicas.
// · REAL: solo si está ARMADO; la orden sale por el coordinador real (REST según
//   Swagger) y el gemelo se mueve cuando llega el evento WSS, no por el clic.
// · Una fuente activa a la vez: si cambia la fuente, primero se manda STOP.
// · STOP siempre detiene el modelo y, en REAL, pide la parada física.
import { DURACIONES, COMANDO_STOP, CATALOGO_RESPALDO } from "./twin-config.js";
import { NombresComando } from "../utils/nombres-comando.js";

export class EntradasGemelo {
  #coordinador;
  #cinematica;
  #sync;
  #modo;
  #armado;
  #alOrden;
  #fuenteActiva = null;

  /**
   * @param {{
   *   coordinador: object,                 // CoordinadorComandos de CONTROL (sin modificar)
   *   cinematica: object,
   *   sync: object,
   *   modo: () => "DEMO"|"REAL",
   *   armado: () => boolean,
   *   alOrden?: (orden: {nombre: string, codigo: number, fuente: string, destino: string}) => void,
   * }} deps
   */
  constructor({ coordinador, cinematica, sync, modo, armado, alOrden = () => {} }) {
    this.#coordinador = coordinador;
    this.#cinematica = cinematica;
    this.#sync = sync;
    this.#modo = modo;
    this.#armado = armado;
    this.#alOrden = alOrden;
  }

  get fuenteActiva() { return this.#fuenteActiva; }

  porNombre(nombre) {
    const real = this.#coordinador.porNombre(nombre);
    if (real || this.#modo() !== "DEMO") return real;
    return NombresComando.buscar(CATALOGO_RESPALDO, nombre);   // DEMO sin API: códigos del firmware
  }

  solicitarPorNombre(nombre, fuente) {
    return this.solicitar(this.porNombre(nombre), fuente);
  }

  /**
   * @param {object} comando        comando del catálogo
   * @param {string} fuente         quién lo pide (aparece en pantalla)
   * @param {{sumar?: boolean, duracionMs?: number}} [opciones]
   *   sumar: en DEMO se agrega a lo que ya se mueve (botones presionados a la vez).
   *   El carrito real hace uno a la vez: en REAL el último reemplaza al anterior.
   */
  async solicitar(comando, fuente, { sumar = false, duracionMs = DURACIONES.movimientoMs } = {}) {
    if (!comando) return { ok: false, motivo: "sin_comando" };
    if (comando.nombre === COMANDO_STOP) return this.detener(fuente);

    // Una sola fuente activa: al cambiar, STOP primero
    if (this.#fuenteActiva && this.#fuenteActiva !== fuente) await this.detener(`cambio a ${fuente}`);
    this.#fuenteActiva = fuente;
    const nombre = NombresComando.variantes(comando.nombre)[0];

    if (this.#modo() === "DEMO") {
      this.#cinematica.aplicar(nombre, duracionMs, Date.now(), { reemplazar: !sumar });
      this.#alOrden({ nombre, codigo: comando.codigo, fuente, destino: "simulador" });
      return { ok: true };
    }

    if (!this.#armado()) {
      return { ok: false, motivo: "desarmado", error: new Error("REAL está desarmado: ármalo en el gemelo o cambia a DEMO") };
    }
    this.#sync.notarEnvio(comando.codigo, Date.now());
    this.#alOrden({ nombre, codigo: comando.codigo, fuente, destino: "REST" });
    return this.#coordinador.solicitar(comando, fuente);
  }

  /** Se dejó de presionar un botón: en DEMO solo se suelta ese movimiento. */
  soltar(nombre) {
    if (this.#modo() === "DEMO") this.#cinematica.soltar(NombresComando.variantes(nombre)[0]);
  }

  /** STOP prioritario. En REAL se pide la parada física aunque esté desarmado. */
  async detener(fuente = "gemelo") {
    this.#cinematica.detener();
    this.#fuenteActiva = null;
    if (this.#modo() === "DEMO") {
      this.#alOrden({ nombre: COMANDO_STOP, codigo: this.porNombre(COMANDO_STOP)?.codigo ?? null, fuente, destino: "simulador" });
      return { ok: true };
    }
    this.#alOrden({ nombre: COMANDO_STOP, codigo: this.porNombre(COMANDO_STOP)?.codigo ?? null, fuente, destino: "REST" });
    return this.#coordinador.detener(fuente);
  }
}
