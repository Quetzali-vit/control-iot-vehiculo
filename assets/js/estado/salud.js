// Comprobación periódica y controlada de la API (GET /) y de Amazon RDS (GET /salud).
import { CONFIG } from "../config.js";

export class MonitorSalud {
  #servicios;
  #store;
  #temporizador = null;
  #enCurso = null;

  /**
   * @param {{ servicios: object, store: import("./store.js").Store }} deps
   */
  constructor({ servicios, store }) {
    this.#servicios = servicios;
    this.#store = store;

    window.addEventListener("online", () => this.comprobar());
    window.addEventListener("offline", () => {
      clearTimeout(this.#temporizador);
      this.#store.set({ api: "no_disponible", apiDetalle: "Sin internet en este dispositivo",
        rds: "sin_verificar", rdsDetalle: "Sin API no se puede comprobar" });
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.comprobar();
      else clearTimeout(this.#temporizador);
    });
  }

  iniciar() {
    return this.comprobar();
  }

  async comprobar() {
    if (this.#enCurso) return this.#enCurso;
    clearTimeout(this.#temporizador);

    this.#enCurso = this.#revisar();
    try {
      await this.#enCurso;
    } finally {
      this.#enCurso = null;
      this.#programar();
    }
  }

  async #revisar() {
    const store = this.#store;
    const previo = store.get().api;
    if (previo !== "disponible") store.set({ api: "comprobando", apiDetalle: "Consultando GET /" });

    // 1) Servidor AWS: GET / debe responder "estado": "Online"
    try {
      const datos = await this.#servicios.estadoServicio();
      if (datos?.estado !== "Online") {
        store.set({ api: "no_disponible", apiDetalle: "GET / no respondió «Online»",
          rds: "sin_verificar", rdsDetalle: "Sin API no se puede comprobar" });
        return;
      }
      store.set({ api: "disponible", apiDetalle: `GET / respondió Online · ${new Date().toLocaleTimeString("es-MX")}` });
    } catch (error) {
      const detalle = error?.tipo === "timeout" ? "GET / sin respuesta a tiempo" : "GET / no respondió";
      // Sin API no hay evidencia sobre RDS: no se atribuye la falla a la base de datos
      store.set({ api: "no_disponible", apiDetalle: detalle,
        rds: "sin_verificar", rdsDetalle: "Sin API no se puede comprobar" });
      return;
    }

    // 2) Amazon RDS: diagnóstico seguro expuesto por el backend
    try {
      const datos = await this.#servicios.saludRds();
      store.set({ rds: "disponible", rdsDetalle: datos?.mensaje || "GET /salud respondió 200" });
    } catch (error) {
      if (error?.status === 503) {
        store.set({ rds: "no_disponible", rdsDetalle: error.detalle || "GET /salud respondió 503" });
      } else {
        store.set({ rds: "sin_verificar", rdsDetalle: "GET /salud no dio un resultado válido" });
      }
    }
  }

  #programar() {
    clearTimeout(this.#temporizador);
    if (document.visibilityState === "hidden") return; // no se consulta con la pestaña oculta
    const todoBien = this.#store.get().api === "disponible";
    this.#temporizador = setTimeout(() => this.comprobar(),
      todoBien ? CONFIG.SALUD_INTERVALO_MS : CONFIG.SALUD_REINTENTO_MS);
  }
}
