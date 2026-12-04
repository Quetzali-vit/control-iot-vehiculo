// Adaptador entre una fuente de control externa (gestos de cámara, sensores del
// teléfono) y el coordinador ÚNICO de CONTROL.
//
// La fuente pide «enviar(AVANZAR)» y esto lo manda por el mismo coordinador que
// usan el joystick y los botones: mismo registro de acciones, misma correlación
// con el WebSocket y DETENER prioritario. No duplica contratos ni clientes REST.

const MOTIVOS_NO_ERROR = ["superado", "descartado", "reemplazado", "duplicado", "ya_detenido"];

export class AdaptadorCoordinador {
  /**
   * @param {object} coordinador  CoordinadorComandos de CONTROL
   * @param {object} store        estado global de CONTROL
   * @param {string} [fuente]     quién pide la orden (aparece en el registro)
   */
  constructor(coordinador, store, fuente = "gestos") {
    this.coordinador = coordinador;
    this.store = store;
    this.fuente = fuente;
  }

  disponible() {
    const s = this.store.get();
    return s.catalogoListo && !s.soloMonitoreo;
  }

  tiene(nombre) {
    return Boolean(this.coordinador.porNombre(nombre));
  }

  async enviar(nombre) {
    const r = nombre === "DETENER"
      ? await this.coordinador.detener(this.fuente)
      : await this.coordinador.solicitarPorNombre(nombre, this.fuente);
    if (r.ok) return { status: 201, comando: nombre };
    // Reemplazado o superado por un DETENER: no es un error del envío
    if (MOTIVOS_NO_ERROR.includes(r.motivo)) return { status: null, comando: nombre, nota: r.motivo };
    const textos = { demo: "Hay una DEMO en curso", sin_comando: `${nombre} no está en el catálogo`, sin_clave: "Sin sesión" };
    throw r.error || new Error(textos[r.motivo] || r.motivo || "No se pudo enviar");
  }
}
