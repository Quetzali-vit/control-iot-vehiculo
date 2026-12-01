// Panel de conectividad: tres indicadores independientes (texto + icono + color).
import { Dom } from "../utils/dom.js";

export class Indicadores {
  static PRESENTACION = {
    ws: {
      en_linea: { texto: "En línea", icono: "bi-broadcast", tono: "ok" },
      conectando: { texto: "Conectando", icono: "bi-arrow-repeat", tono: "espera" },
      reconectando: { texto: "Reconectando", icono: "bi-arrow-repeat", tono: "espera" },
      desconectado: { texto: "Desconectado", icono: "bi-x-octagon", tono: "falla" },
    },
    api: {
      disponible: { texto: "Disponible", icono: "bi-cloud-check", tono: "ok" },
      comprobando: { texto: "Comprobando", icono: "bi-arrow-repeat", tono: "espera" },
      no_disponible: { texto: "No disponible", icono: "bi-cloud-slash", tono: "falla" },
    },
    rds: {
      disponible: { texto: "Disponible", icono: "bi-database-check", tono: "ok" },
      no_disponible: { texto: "No disponible", icono: "bi-database-x", tono: "falla" },
      sin_verificar: { texto: "Sin verificar", icono: "bi-database-dash", tono: "neutro" },
    },
  };

  #elementos;

  constructor(store, { onReconectarWs, onComprobarApi }) {
    this.#elementos = {
      ws: Dom.$("#ind-ws"),
      api: Dom.$("#ind-api"),
      rds: Dom.$("#ind-rds"),
    };
    Dom.$("#ind-ws-accion").addEventListener("click", onReconectarWs);
    Dom.$("#ind-api-accion").addEventListener("click", onComprobarApi);

    store.subscribe((s) => this.#render(s));
    this.#render(store.get());
  }

  #pintar(clave, estado, detalle) {
    const el = this.#elementos[clave];
    const tabla = Indicadores.PRESENTACION[clave];
    const info = tabla[estado] ?? tabla[Object.keys(tabla)[0]];
    if (el.dataset.estado === estado && el.dataset.detalle === detalle) return;
    el.dataset.estado = estado;
    el.dataset.detalle = detalle;
    el.dataset.tono = info.tono;
    el.querySelector(".ind-icono").className = `ind-icono bi ${info.icono}`;
    el.querySelector(".ind-valor").textContent = info.texto;
    el.querySelector(".ind-detalle").textContent = detalle || "";
  }

  #render(s) {
    this.#pintar("ws", s.ws, s.wsDetalle);
    this.#pintar("api", s.api, s.apiDetalle);
    this.#pintar("rds", s.rds, s.rdsDetalle);
    Dom.$("#ind-ws-accion").hidden = s.ws !== "desconectado";
    Dom.$("#ind-api-accion").hidden = s.api !== "no_disponible";
  }
}
