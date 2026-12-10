// Convierte la respuesta del servicio de voz en un PLAN que CONTROL puede ejecutar:
//   · DETENER                     → se detiene ya, sin preguntar
//   · ENCENDER_APAGAR / SONIDO    → se acciona el botón de CONTROL
//   · un comando de movimiento    → un paso con su tiempo
//   · RUTINA_* (bailar, cuadrado…) → los pasos de rutinas.json
//   · SECUENCIA (lo que armó la IA) → los pasos que mandó la IA
// Los giros en grados se pasan a milisegundos con «Tiempo para girar 90°».
// El tiempo de cada paso se ACOTA (300–3500 ms): una orden no se rechaza solo por el tiempo.

import { CONFIG_VOZ } from "./config.js";
import { Dom } from "../utils/dom.js";

const C = CONFIG_VOZ;
const acotar = (valor, min, max) => Math.min(Math.max(Math.round(Number(valor) || 0), min), max);
const segundos = (ms) => `${(ms / 1000).toLocaleString("es-MX", { maximumFractionDigits: 1 })} s`;

export class Calibracion {
  static giro90() {
    const guardado = Number(localStorage.getItem(C.CLAVE_GIRO_90));
    return Number.isFinite(guardado) && guardado >= C.GIRO_90_MS_MIN && guardado <= C.GIRO_90_MS_MAX
      ? Math.round(guardado) : C.GIRO_90_MS_POR_DEFECTO;
  }

  /** @returns {boolean} si el valor era válido y se guardó */
  static fijar(ms) {
    const valor = Math.round(Number(ms));
    if (!Number.isFinite(valor) || valor < C.GIRO_90_MS_MIN || valor > C.GIRO_90_MS_MAX) return false;
    localStorage.setItem(C.CLAVE_GIRO_90, String(valor));
    return true;
  }
}

export class ArmadorPlan {
  #rutinas = null;   // Map nombre → { titulo, pasos }

  /** Lee rutinas.json (el mismo archivo del servicio de voz). Si falla, solo no habrá rutinas fijas. */
  async cargarRutinas(fetcher = fetch) {
    if (this.#rutinas) return this.#rutinas;
    try {
      const r = await fetcher(C.URL_RUTINAS, { cache: "no-store" });
      const datos = r.ok ? await r.json() : null;
      this.#rutinas = new Map((datos?.rutinas ?? []).filter((x) => x?.nombre && Array.isArray(x.pasos))
        .map((x) => [x.nombre, { titulo: x.titulo || x.nombre, pasos: x.pasos }]));
    } catch {
      this.#rutinas = new Map();
    }
    return this.#rutinas;
  }

  /**
   * @param {object} respuesta  JSON del servicio de voz
   * @param {(nombre: string) => boolean} tiene  ¿el carrito tiene ese comando?
   * @returns {{ok: true, plan: object} | {ok: false, motivo: string}}
   */
  armar(respuesta, tiene) {
    if (!respuesta || respuesta.valido !== true || !respuesta.codigo) {
      return { ok: false, motivo: respuesta?.motivo || "No entendí una orden para el carrito" };
    }
    const codigo = String(respuesta.codigo);
    if (C.COMANDOS_SIN_VOZ.includes(codigo)) return { ok: false, motivo: `${Dom.nombreLegible(codigo)} no se usa por voz` };
    if (codigo === C.DETENER) return { ok: true, plan: { tipo: "detener", titulo: "Detener", pasos: [], descripcion: "Detener" } };
    if (C.COMANDOS_FUNCION.includes(codigo)) {
      if (!tiene(codigo)) return { ok: false, motivo: `${Dom.nombreLegible(codigo)} no está en el catálogo de este carrito` };
      return { ok: true, plan: { tipo: "funcion", titulo: Dom.nombreLegible(codigo), comando: codigo, pasos: [], descripcion: Dom.nombreLegible(codigo) } };
    }

    let titulo;
    let crudos;
    if (codigo === C.CODIGO_SECUENCIA) {
      titulo = String(respuesta.titulo || "Secuencia de la IA").slice(0, 60);
      crudos = respuesta.pasos;
    } else if (this.#rutinas?.has(codigo)) {
      const rutina = this.#rutinas.get(codigo);
      titulo = rutina.titulo;
      crudos = rutina.pasos;
    } else if (codigo.startsWith("RUTINA_")) {
      return { ok: false, motivo: `No encontré la rutina ${Dom.nombreLegible(codigo.replace(/^RUTINA_/, ""))}` };
    } else {
      titulo = Dom.nombreLegible(codigo);
      crudos = [{ comando: codigo, ms: respuesta.duracion_ms }];
    }
    return this.#desdePasos(titulo, crudos, tiene);
  }

  #desdePasos(titulo, crudos, tiene) {
    if (!Array.isArray(crudos) || !crudos.length) return { ok: false, motivo: "La IA no mandó pasos" };
    if (crudos.length > C.PASOS_MAX) return { ok: false, motivo: `Son demasiados pasos (máx. ${C.PASOS_MAX})` };
    const giro90 = Calibracion.giro90();
    const pasos = [];
    const textos = [];
    const tramos = [];   // para juntar en el texto los pedazos seguidos del mismo comando
    for (const crudo of crudos) {
      const paso = ArmadorPlan.leerPaso(crudo);
      if (!paso) return { ok: false, motivo: "Un paso de la IA viene mal formado" };
      const { comando } = paso;
      if (comando === C.DETENER) continue;                       // el DETENER lo pone el ejecutor
      if (C.COMANDOS_SIN_VOZ.includes(comando)) continue;        // la luz no funciona: se salta
      if (!tiene(comando)) return { ok: false, motivo: `${Dom.nombreLegible(comando)} no está en el catálogo de este carrito` };
      if (C.COMANDOS_FUNCION.includes(comando)) {
        pasos.push({ comando, funcion: true, ms: 0 });
        textos.push(Dom.nombreLegible(comando));
        continue;
      }
      let total;
      if (paso.grados !== undefined) {
        const grados = acotar(paso.grados, 10, 360);
        total = Math.round((grados / 90) * giro90);
        textos.push(`${Dom.nombreLegible(comando)} ${grados}°`);
      } else {
        total = acotar(paso.ms, C.PASO_MIN_MS, C.PASO_MAX_MS);
        // Pedazos seguidos del mismo comando («avanza 5 s» = 2.5 s + 2.5 s) se leen como uno solo
        const previo = tramos[tramos.length - 1];
        if (previo && previo.comando === comando && previo.ms !== undefined && textos.length === previo.indice + 1) {
          previo.ms += total;
          textos[previo.indice] = `${Dom.nombreLegible(comando)} ${segundos(previo.ms)}`;
        } else {
          tramos.push({ comando, ms: total, indice: textos.length });
          textos.push(`${Dom.nombreLegible(comando)} ${segundos(total)}`);
        }
      }
      // Un tramo largo (un giro de 360°) se parte en pedazos de ≤ 3.5 s del mismo comando
      const partes = Math.max(1, Math.ceil(total / C.PASO_MAX_MS));
      const ms = Math.max(C.PASO_MIN_MS, Math.round(total / partes));
      for (let i = 0; i < partes; i += 1) pasos.push({ comando, ms });
    }
    if (!pasos.length) return { ok: false, motivo: "No quedó ningún movimiento que hacer" };
    return { ok: true, plan: { tipo: "pasos", titulo, pasos, descripcion: textos.join(" → ") } };
  }

  /** {comando, ms} | {comando, grados} | [comando, ms] | [comando, {grados}] → {comando, ms?, grados?} */
  static leerPaso(crudo) {
    let comando;
    let valor;
    if (Array.isArray(crudo)) [comando, valor] = crudo;
    else if (crudo && typeof crudo === "object") {
      comando = crudo.comando;
      valor = crudo.grados !== undefined ? { grados: crudo.grados } : crudo.ms;
    }
    if (typeof comando !== "string" || !/^[A-Z_]{2,40}$/.test(comando)) return null;
    if (valor && typeof valor === "object") {
      return Number.isFinite(Number(valor.grados)) ? { comando, grados: Number(valor.grados) } : null;
    }
    return { comando, ms: Number.isFinite(Number(valor)) ? Number(valor) : C.PASO_MIN_MS };
  }
}
