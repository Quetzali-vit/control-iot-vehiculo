// Mensajes de acción: aviso breve, última acción, registro y último evento WebSocket.
import { Dom } from "../utils/dom.js";

export class Mensajes {
  static FASES = {
    en_cola: "En cola",
    solicitado: "Solicitado",
    aceptado: "Aceptado por API",
    superado: "Superado por DETENER",
    descartado: "Descartado",
    error: "Error",
  };

  static FUENTES = {
    joystick: "joystick", boton: "botón", detener: "botón DETENER", teclado: "teclado", respaldo: "respaldo automático",
    gestos: "gestos (cámara)", telefono: "teléfono (sensores)",
  };

  #aviso = Dom.$("#aviso");
  #lista = Dom.$("#registro");
  #vacio = Dom.$("#registro-vacio");
  #ultimoEvento = Dom.$("#ultimo-evento");
  #temporizadorAviso = null;
  #ultimaFirma = "";

  constructor(store) {
    store.subscribe((s) => this.#render(s));
    this.#render(store.get());
  }

  /** Aviso breve en pantalla (ok, aviso o error). */
  avisar(mensaje, tipo = "aviso") {
    clearTimeout(this.#temporizadorAviso);
    this.#aviso.textContent = mensaje;
    this.#aviso.dataset.tipo = tipo;
    this.#aviso.hidden = false;
    this.#temporizadorAviso = setTimeout(() => { this.#aviso.hidden = true; }, tipo === "error" ? 7000 : 4500);
  }

  #filaAccion(r) {
    const etapas = Dom.crear("span", { clase: "registro-etapas" });
    etapas.append(Dom.crear("span", { clase: `etapa etapa-${r.fase}`, texto: r.http ? `${Mensajes.FASES[r.fase]} (${r.http})` : Mensajes.FASES[r.fase] }));
    if (r.ws) etapas.append(Dom.crear("span", { clase: "etapa etapa-ws", texto: `Evento WS ${Dom.hora(r.wsHora)}` }));
    return Dom.crear("li", { clase: "registro-fila", atributos: { "data-fase": r.fase } }, [
      Dom.crear("span", { clase: "registro-comando" }, [
        Dom.crear("span", { texto: Dom.nombreLegible(r.nombre) }),
        Dom.crear("span", { clase: "registro-codigo", texto: String(r.codigo), atributos: { title: "Código" } }),
      ]),
      Dom.crear("span", { clase: "registro-meta", texto: `${Dom.hora(r.hora)}, desde ${Mensajes.FUENTES[r.fuente] ?? r.fuente}` }),
      etapas,
      ...(r.mensaje ? [Dom.crear("span", { clase: "registro-error", texto: r.mensaje })] : []),
    ]);
  }

  #render(s) {
    const firma = JSON.stringify(s.acciones) + JSON.stringify(s.ultimoEvento);
    if (firma === this.#ultimaFirma) return;
    this.#ultimaFirma = firma;

    this.#vacio.hidden = s.acciones.length > 0;
    this.#lista.replaceChildren(...s.acciones.map((r) => this.#filaAccion(r)));

    const ev = s.ultimoEvento;
    if (!ev) {
      this.#ultimoEvento.textContent = "Aún no llegan eventos por WebSocket.";
    } else {
      const comando = ev.comando ? ` ${ev.comando} (código ${ev.codigo})` : "";
      this.#ultimoEvento.textContent =
        `Último evento WS: «${ev.evento}»${comando}, vehículo ${ev.id_vehiculo}, ${Dom.hora(ev.timestamp)}`;
    }
  }
}
