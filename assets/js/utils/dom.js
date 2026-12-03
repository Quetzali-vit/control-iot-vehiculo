// Ayudas de DOM seguras: el texto de la API siempre entra con textContent.

export class Dom {
  /** Primer elemento que cumple el selector (atajo de querySelector). */
  static $(selector, raiz = document) {
    return raiz.querySelector(selector);
  }

  /**
   * Crea un elemento con atributos y texto seguro.
   * @param {string} etiqueta
   * @param {{clase?: string, texto?: string, atributos?: Record<string,string>}} [opciones]
   * @param {Node[]} [hijos]
   */
  static crear(etiqueta, { clase, texto, atributos } = {}, hijos = []) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    if (atributos) {
      for (const [nombre, valor] of Object.entries(atributos)) el.setAttribute(nombre, valor);
    }
    for (const hijo of hijos) el.append(hijo);
    return el;
  }

  /** Icono decorativo de Bootstrap Icons (oculto para lectores de pantalla). */
  static icono(nombre) {
    return Dom.crear("i", { clase: `bi ${nombre}`, atributos: { "aria-hidden": "true" } });
  }

  // Nombres que se muestran distinto al nombre del catálogo de la API.
  // ABRIR_PALA / CERRAR_PALA siguen siendo los nombres en Amazon RDS; en pantalla son la cabina.
  static ALIAS = Object.freeze({
    ABRIR_PALA: "Cabina derecha",
    CERRAR_PALA: "Cabina izquierda",
  });

  /** "GIRAR_IZQUIERDA" → "Girar izquierda"; "ABRIR_PALA" → "Cabina derecha" */
  static nombreLegible(nombre) {
    const alias = Dom.ALIAS[String(nombre ?? "").trim().toUpperCase()];
    if (alias) return alias;
    const texto = String(nombre ?? "").replace(/_/g, " ").trim().toLowerCase();
    return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : "Sin nombre";
  }

  /** Hora local hh:mm:ss a partir de una marca ISO o Date. */
  static hora(valor = new Date()) {
    const fecha = valor instanceof Date ? valor : new Date(valor);
    if (Number.isNaN(fecha.getTime())) return "--:--:--";
    return fecha.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  }
}
