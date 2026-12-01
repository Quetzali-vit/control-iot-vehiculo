// Selector de DEMO, botones Iniciar/Cancelar y avance recibido por WebSocket.
import { Dom } from "../utils/dom.js";

export class PanelDemo {
  #selector = Dom.$("#sel-demo");
  #botonIniciar = Dom.$("#btn-demo-iniciar");
  #botonCancelar = Dom.$("#btn-demo-cancelar");
  #avance = Dom.$("#demo-avance");
  #barra = Dom.$("#demo-barra");
  #texto = Dom.$("#demo-texto");
  #firma = null; // null: construye las opciones la primera vez aunque no haya DEMO

  constructor(store, controlDemo) {
    this.#botonIniciar.addEventListener("click", () => {
      const id = Number.parseInt(this.#selector.value, 10);
      if (Number.isInteger(id)) controlDemo.iniciar(id);
    });
    this.#botonCancelar.addEventListener("click", () => controlDemo.cancelar());

    store.subscribe((s) => this.#render(s));
    this.#render(store.get());
  }

  #construirOpciones(demos) {
    const selector = this.#selector;
    const anterior = selector.value;
    selector.replaceChildren();
    if (demos.length === 0) {
      selector.append(Dom.crear("option", { texto: "No hay DEMO guardadas", atributos: { value: "" } }));
      return;
    }
    for (const demo of demos) {
      const opcion = Dom.crear("option", { texto: `${demo.nombre} (ID ${demo.id_demo})`, atributos: { value: String(demo.id_demo) } });
      selector.append(opcion);
    }
    if ([...selector.options].some((o) => o.value === anterior)) selector.value = anterior;
  }

  #render(s) {
    const nueva = s.demos.map((d) => `${d.id_demo}:${d.nombre}`).join("|");
    if (nueva !== this.#firma) {
      this.#firma = nueva;
      this.#construirOpciones(s.demos);
    }

    const activa = s.demoActiva;
    this.#selector.disabled = Boolean(activa) || s.demos.length === 0;
    this.#botonIniciar.disabled = Boolean(activa) || s.demos.length === 0;
    this.#botonCancelar.disabled = !activa;
    this.#avance.hidden = !activa;

    if (!activa) return;
    const total = activa.total ?? 0;
    const paso = activa.paso ?? 0;
    const porcentaje = total > 0 ? Math.round((paso / total) * 100) : 0;
    this.#barra.style.width = `${porcentaje}%`;
    this.#barra.parentElement.setAttribute("aria-valuenow", String(porcentaje));

    let linea;
    if (activa.fase === "solicitada") linea = `Solicitando «${activa.nombre}»…`;
    else if (activa.fase === "aceptada" && !activa.comando) linea = `«${activa.nombre}» aceptada por la API; esperando eventos`;
    else if (activa.comando) linea = `Paso ${paso} de ${total || "?"}: ${Dom.nombreLegible(activa.comando)}`;
    else linea = `«${activa.nombre ?? "DEMO"}» en curso`;
    this.#texto.textContent = linea;
  }
}
