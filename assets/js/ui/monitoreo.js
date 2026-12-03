// Vista MONITOREO: tarjeta del último movimiento y tabla de diez registros.
// Todo el texto que viene de la API se pinta con textContent (sin innerHTML).
import { Dom } from "../utils/dom.js";
import { Fechas } from "../utils/fechas.js";

export class VistaMonitoreo {
  // Icono por comando, igual que en los botones de CONTROL
  static ICONOS = {
    AVANZAR: "bi-arrow-up", RETROCEDER: "bi-arrow-down",
    GIRAR_IZQUIERDA: "bi-arrow-left", GIRAR_DERECHA: "bi-arrow-right",
    SUBIR_BRAZO: "bi-chevron-double-up", BAJAR_BRAZO: "bi-chevron-double-down",
    ABRIR_PALA: "bi-arrows-angle-expand", CERRAR_PALA: "bi-arrows-angle-contract",
    CABINA_DERECHA: "bi-arrows-angle-expand", CABINA_IZQUIERDA: "bi-arrows-angle-contract",
    DETENER: "bi-stop-fill", ENCENDER_APAGAR: "bi-power",
    SONIDO: "bi-volume-up-fill", LUZ: "bi-lightbulb-fill",
  };

  #tarjeta = Dom.$("#mon-tarjeta");
  #icono = Dom.$("#mon-icono");
  #movimiento = Dom.$("#mon-movimiento");
  #codigo = Dom.$("#mon-codigo");
  #fecha = Dom.$("#mon-fecha");
  #hora = Dom.$("#mon-hora");
  #nota = Dom.$("#mon-nota");
  #cuerpo = Dom.$("#mon-tabla-cuerpo");
  #estadoTabla = Dom.$("#mon-tabla-estado");
  #total = Dom.$("#mon-total");
  #vehiculo = Dom.$("#mon-vehiculo");
  #firmaHistorial = "";

  constructor(store) {
    store.subscribe((s) => this.#render(s));
    this.#render(store.get());
  }

  static #iconoDe(comando) {
    return VistaMonitoreo.ICONOS[comando] ?? "bi-record-circle";
  }

  #pintarTarjeta(s) {
    const u = s.ultimoMovimiento;
    this.#vehiculo.textContent = u?.vehiculo || s.vehiculo?.nombre || `Vehículo ${s.vehiculo?.id_vehiculo ?? ""}`;

    if (!u) {
      // Sin dato real: no se inventan movimiento ni fecha
      this.#tarjeta.dataset.estado = s.estadoCargando ? "cargando" : (s.estadoError ? "error" : "vacio");
      this.#icono.className = "bi bi-dash-circle";
      this.#movimiento.textContent = s.estadoCargando ? "Cargando…" : (s.estadoError ? "Sin datos" : "Sin movimientos");
      this.#codigo.hidden = true;
      this.#fecha.textContent = "—";
      this.#hora.textContent = "—";
      this.#nota.textContent = s.estadoError
        ? `No se pudo leer el estado: ${s.estadoError}`
        : "Último estado reportado por la API. No confirma ejecución física del motor.";
      return;
    }

    const f = Fechas.aFecha(u.fecha);
    this.#tarjeta.dataset.estado = u.comando === "DETENER" ? "detenido" : "activo";
    this.#tarjeta.dataset.origen = u.origen;
    this.#icono.className = `bi ${VistaMonitoreo.#iconoDe(u.comando)}`;
    this.#movimiento.textContent = Dom.nombreLegible(u.comando);
    this.#codigo.hidden = u.codigo === null;
    this.#codigo.textContent = u.codigo === null ? "" : `Código ${u.codigo}`;
    this.#fecha.textContent = Fechas.fechaCorta(f);
    this.#hora.textContent = Fechas.horaLocal(f);

    const partes = [u.origen === "wss" ? "Recibido por WebSocket" : "Leído de la API (REST)"];
    if (u.esDemo) partes.push("paso de una DEMO: no entra al historial individual");
    if (s.estadoError) partes.push(`última lectura REST falló: ${s.estadoError}`);
    partes.push("último estado reportado, no ejecución física confirmada");
    this.#nota.textContent = partes.join(" · ");
  }

  #filaMovimiento(m, indice) {
    const f = Fechas.aFecha(m.fecha_hora);
    return Dom.crear("tr", {}, [
      Dom.crear("td", { clase: "mon-num", texto: String(indice + 1) }),
      Dom.crear("td", { clase: "mon-mov" }, [
        Dom.crear("i", { clase: `bi ${VistaMonitoreo.#iconoDe(m.comando)}`, atributos: { "aria-hidden": "true" } }),
        Dom.crear("span", { texto: Dom.nombreLegible(m.comando) }),
        ...(Number.isInteger(m.codigo) ? [Dom.crear("span", { clase: "mon-cod", texto: String(m.codigo) })] : []),
      ]),
      Dom.crear("td", { texto: Fechas.fechaCorta(f) }),
      Dom.crear("td", { clase: "mon-hora", texto: Fechas.horaLocal(f) }),
    ]);
  }

  #pintarTabla(s) {
    const firma = s.historial.map((m) => m.id_historial).join(",") + `|${s.historialCargando}|${s.historialError}`;
    if (firma === this.#firmaHistorial) return;
    this.#firmaHistorial = firma;

    this.#cuerpo.replaceChildren(...s.historial.map((m, i) => this.#filaMovimiento(m, i)));

    const estadoTabla = this.#estadoTabla;
    if (s.historialError) {
      estadoTabla.textContent = `No se pudo leer el historial: ${s.historialError}`;
      estadoTabla.dataset.tipo = "error";
      estadoTabla.hidden = false;
    } else if (!s.historialListo) {
      estadoTabla.textContent = "Cargando movimientos…";
      estadoTabla.dataset.tipo = "";
      estadoTabla.hidden = false;
    } else if (s.historial.length === 0) {
      estadoTabla.textContent = "Sin movimientos registrados para este vehículo.";
      estadoTabla.dataset.tipo = "";
      estadoTabla.hidden = false;
    } else {
      estadoTabla.hidden = true;
    }

    // El número de fila es visual: quitar una fila no borra nada de Amazon RDS
    this.#total.textContent = s.historialTotal === null
      ? `${s.historial.length} en pantalla`
      : `${s.historial.length} de ${s.historialTotal} guardados en Amazon RDS`;
  }

  #render(s) {
    this.#pintarTarjeta(s);
    this.#pintarTabla(s);
    this.#cuerpo.setAttribute("aria-busy", String(s.historialCargando));
  }
}
