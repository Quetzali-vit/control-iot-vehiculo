// Vista «Gemelo 3D» dentro de CONTROL (práctica 5.4): une visor, modelo,
// cinemática, sincronización WSS y las cuatro entradas. Solo interfaz: la lógica
// vive en twin-motion.js, twin-sync.js y twin-inputs.js.
import { ModeloExcavadora } from "./twin-model.js";
import { VisorGemelo } from "./twin-view.js";
import { Cinematica } from "./twin-motion.js";
import { SincronizadorGemelo } from "./twin-sync.js";
import { EntradasGemelo } from "./twin-inputs.js";
import { ARTICULACIONES, CATALOGO_RESPALDO, DURACIONES, medidasSupuestas } from "./twin-config.js";
import { PanelGestos } from "../cv/panel-gestos.js";
import { PanelGiroscopio } from "../sensores/panel-giroscopio.js";
import { PanelVoz } from "../voz/panel-voz.js";
import { contexto } from "../estado/contexto.js";
import { Dom } from "../utils/dom.js";
import { NombresComando } from "../utils/nombres-comando.js";

const ETAPAS = { en_cola: "en cola", solicitado: "solicitado", aceptado: "aceptado por API", superado: "superado por STOP",
  descartado: "descartado", error: "error" };

export class PanelGemelo {
  static BOTONES = Object.freeze(["AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA",
    "SUBIR_BRAZO", "BAJAR_BRAZO", "CABINA_DERECHA", "CABINA_IZQUIERDA"]);
  static POTENCIA = "ENCENDER_APAGAR";

  #deps;
  #store;
  #avisar;
  #ws;
  #el = {};
  #modo = "DEMO";
  #armado = false;
  #cinematica;
  #sync;
  #entradas;
  #modelo;
  #visor;
  #paneles = {};
  #ultimaOrden = null;
  #latRenderMs = null;
  #ultimoPintado = 0;
  #firmaPad = null;
  #encendidoDemo = false;       // encendido del SIMULADOR (DEMO no toca el estado del carrito)
  #enviandoPotencia = false;

  /**
   * @param {{contenedor: HTMLElement, coordinador: object, store: object, avisar: Function, ws: object,
   *          obtenerToken: () => string}} deps
   */
  constructor(deps) {
    this.#deps = deps;
    this.#store = deps.store;
    this.#avisar = deps.avisar;
    this.#ws = deps.ws;

    this.#cinematica = new Cinematica();
    this.#sync = new SincronizadorGemelo({ cinematica: this.#cinematica, idVehiculo: () => contexto.actual() });
    this.#entradas = new EntradasGemelo({
      coordinador: deps.coordinador,
      cinematica: this.#cinematica,
      sync: this.#sync,
      modo: () => this.#modo,
      armado: () => this.#armado,
      alOrden: (orden) => { this.#ultimaOrden = { ...orden, hora: Date.now() }; this.#pintar(); },
    });

    this.#construir(deps.contenedor);
    this.#el.carga.textContent = "Construyendo el modelo…";
    this.#modelo = new ModeloExcavadora();
    this.#visor = new VisorGemelo(this.#el.escena, (dt, ahora) => {
      this.#cinematica.paso(dt, ahora);
      this.#modelo.aplicarPose(this.#cinematica);
      if (ahora - this.#ultimoPintado > 250) this.#pintar();
    });
    this.#visor.agregar(this.#modelo.raiz, this.#modelo.nodos.chassis);
    this.#modelo.aplicarPose(this.#cinematica);
    this.#visor.iniciar();
    this.#el.carga.hidden = true;

    this.#store.subscribe(() => this.#alCambiarStore());
    for (const b of document.querySelectorAll("[data-detener]")) b.addEventListener("click", () => this.#cinematica.detener());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.repeat) { this.#soltarTodo(); this.#entradas.detener("teclado"); }
    });
    this.#alCambiarStore();
    this.#pintar();
  }

  // =================================================================
  // Entradas desde app.js (WebSocket compartido y cambio de unidad)
  // =================================================================
  onEventoWs(mensaje) {
    if (this.#modo !== "REAL") return;        // DEMO aislado: los eventos físicos no mueven el simulador
    const recibido = Date.now();
    const recibidoPerf = performance.now();
    const r = this.#sync.recibir(mensaje, recibido);
    if (r.aplicado) this.#visor.alDibujar((t) => { this.#latRenderMs = Math.round(t - recibidoPerf); });
    this.#pintar();
  }

  onEstadoWs(estado) {
    if (estado === "en_linea") {
      // Reconexión: se pide el estado disponible y NO se reproduce nada viejo
      this.#ws.pedirEstado();
      this.#pintar();
      return;
    }
    if (this.#modo === "REAL") {
      this.#sync.marcarDesconocida();
      this.#soltarTodo();
      if (this.#armado) {
        this.#armado = false;
        // Se intenta la parada física por REST; si no hay red, no se presupone que llegó
        this.#deps.coordinador.detener("gemelo-desconexion").then((r) => {
          this.#avisar(r?.ok ? "Se perdió WSS: REAL desarmado y STOP aceptado por la API. Rearma a mano."
            : "Se perdió WSS: REAL desarmado. STOP NO confirmado: usa la parada local del carrito.", r?.ok ? "aviso" : "error");
        });
      }
    }
    this.#pintar();
  }

  alCambiarUnidad() {
    this.#armado = false;
    this.#sync.reiniciar();
    this.#cinematica.reiniciar();
    this.#pintar();
  }

  // =================================================================
  // Interfaz
  // =================================================================
  #construir(contenedor) {
    const c = (et, op, hijos) => Dom.crear(et, op, hijos);
    const boton = (clase, texto, icono, extra = {}) => c("button", { clase, atributos: { type: "button", ...extra } },
      [Dom.icono(icono), c("span", { texto })]);

    // ---- Escena ----
    const carga = c("p", { clase: "gem-carga", texto: "Cargando…", atributos: { role: "status" } });
    const insignias = c("div", { clase: "gem-insignias" });
    const insModo = c("span", { clase: "gem-ins", atributos: { "data-modo": "DEMO" } });
    const insPose = c("span", { clase: "gem-ins gem-ins-pose" });
    insignias.append(insModo, insPose);
    const herramientas = c("div", { clase: "gem-herr", atributos: { role: "toolbar", "aria-label": "Cámara" } });
    const bMas = boton("gem-hbtn", "", "bi-zoom-in", { "aria-label": "Acercar", title: "Acercar" });
    const bMenos = boton("gem-hbtn", "", "bi-zoom-out", { "aria-label": "Alejar", title: "Alejar" });
    const bVista = boton("gem-hbtn", "", "bi-bullseye", { "aria-label": "Restablecer vista (solo la cámara)", title: "Restablecer vista (solo la cámara)" });
    const bModelo = boton("gem-hbtn", "", "bi-arrow-counterclockwise", { "aria-label": "Pose inicial del modelo (no mueve el carrito)", title: "Pose inicial del modelo (no mueve el carrito)" });
    const bPantalla = boton("gem-hbtn", "", "bi-arrows-fullscreen", { "aria-label": "Pantalla completa", title: "Pantalla completa" });
    const bInfo = boton("gem-hbtn", "", "bi-info-circle", { "aria-label": "Detalles del gemelo", title: "Detalles: estado, latencia y modelo", "aria-expanded": "false" });
    herramientas.append(bMas, bMenos, bVista, bModelo, bPantalla, bInfo);
    const stopEscena = boton("gem-stop", "STOP", "bi-stop-fill", { "aria-label": "STOP: detener modelo y carrito" });
    const ultimoLinea = c("p", { clase: "gem-ultimo", atributos: { "aria-live": "polite" } });

    // ---- Modo (va con los mandos) ----
    const segDemo = c("button", { clase: "gem-seg", texto: "DEMO", atributos: { type: "button", "aria-pressed": "true" } });
    const segReal = c("button", { clase: "gem-seg", texto: "REAL", atributos: { type: "button", "aria-pressed": "false" } });
    const bArmar = boton("gem-armar", "Rearmar", "bi-arrow-repeat");
    // Encender / apagar (código 10): en DEMO solo cambia el simulador; en REAL lo manda al carrito
    const bPotencia = boton("gem-potencia", "Apagado", "bi-power", { "aria-pressed": "false", "data-potencia": "off" });
    const modoTxt = c("p", { clase: "gem-nota" });
    const vehiculo = c("p", { clase: "gem-vehiculo" });
    const filaModo = c("div", { clase: "gem-modo-fila" }, [
      c("div", { clase: "gem-segs", atributos: { role: "group", "aria-label": "Modo" } }, [segDemo, segReal]), bPotencia, bArmar]);
    const secModo = this.#seccion("Modo", [modoTxt, vehiculo]);

    const ind = c("div", { clase: "gem-inds" });
    const chip = (t) => {
      const el = c("span", { clase: "gem-chip", texto: t });
      ind.append(el);
      return el;
    };
    const chips = { api: chip("API"), wss: chip("WSS"), rds: chip("RDS") };
    const secInd = this.#seccion("Conexión", [ind]);

    const fuentes = c("div", { clase: "gem-fuentes" });
    const bGestos = boton("gem-fuente", "Gestos", "bi-hand-index-thumb");
    const bGiro = boton("gem-fuente", "Giroscopio", "bi-phone-landscape");
    const bVoz = boton("gem-fuente", "Voz (IA)", "bi-mic-fill");
    fuentes.append(bGestos, bGiro, bVoz);
    const pad = c("div", { clase: "gem-pad" });
    const mandos = c("div", { clase: "gem-mandos", atributos: { "aria-label": "Mandos del gemelo" } }, [filaModo, pad, fuentes]);
    const secAyuda = this.#seccion("Mandos", [c("p", { clase: "gem-nota",
      texto: "Mantén presionado un botón para moverlo; al soltarlo se detiene. Un toque rápido lo mueve 4 s, como el ESP32. En DEMO puedes presionar dos a la vez (por ejemplo Avanzar + Girar derecha). En REAL el carrito hace uno a la vez: manda el último que presionaste. Esc o STOP lo cortan todo." })]);

    const dl = c("dl", { clase: "gem-datos" });
    const dato = (t) => {
      const dd = c("dd", { texto: "—" });
      dl.append(c("dt", { texto: t }), dd);
      return dd;
    };
    const datos = {
      fuente: dato("Entrada activa"), ultimo: dato("Último comando"), solicitado: dato("Solicitado"),
      reportado: dato("Reportado (WSS)"), latencia: dato("Latencia"), guardado: dato("Estado en RDS"),
      pose: dato("Pose estimada"), fps: dato("Rendimiento"),
    };
    const secEstado = this.#seccion("Estado", [dl]);

    const aviso = c("p", { clase: "gem-supuestos" });
    const jer = c("ul", { clase: "gem-jer" });
    const secModelo = this.#seccion("Modelo", [aviso, c("details", {}, [c("summary", { texto: "Jerarquía y articulaciones" }), jer])]);

    // Detalles: panel flotante sobre el 3D (se abre con «i»), con su propio deslizamiento
    const cerrarDet = boton("gem-hbtn gem-det-cerrar", "", "bi-x-lg", { "aria-label": "Cerrar detalles" });
    const detalles = c("aside", { clase: "gem-detalles", atributos: { "aria-label": "Detalles del gemelo" } },
      [cerrarDet, secModo, secInd, secEstado, secAyuda, secModelo]);
    detalles.hidden = true;
    const escena = c("div", { clase: "gem-escena" }, [carga, insignias, herramientas, ultimoLinea, stopEscena, detalles]);
    contenedor.replaceChildren(c("div", { clase: "gem" }, [escena, mandos]));

    Object.assign(this.#el, { carga, escena, insModo, insPose, segDemo, segReal, bArmar, bPotencia, modoTxt, vehiculo, chips, pad,
      datos, aviso, jer, bPantalla, bGestos, bGiro, bVoz, ultimoLinea });

    const alternarDetalles = (abrir = detalles.hidden) => {
      detalles.hidden = !abrir;
      bInfo.setAttribute("aria-expanded", String(abrir));
    };
    bInfo.addEventListener("click", () => alternarDetalles());
    cerrarDet.addEventListener("click", () => alternarDetalles(false));

    // ---- Eventos ----
    bMas.addEventListener("click", () => this.#visor.zoom(0.8));
    bMenos.addEventListener("click", () => this.#visor.zoom(1.25));
    bVista.addEventListener("click", () => this.#visor.restablecerVista());
    bModelo.addEventListener("click", () => {
      this.#cinematica.reiniciar();
      this.#avisar("Pose inicial del MODELO restablecida. El carrito físico no se movió.", "ok");
    });
    bPantalla.addEventListener("click", () => this.#visor.alternarPantallaCompleta().catch(() =>
      this.#avisar("Este navegador no permite pantalla completa aquí.", "aviso")));
    stopEscena.addEventListener("click", () => { this.#soltarTodo(); this.#entradas.detener("stop-gemelo"); });
    segDemo.addEventListener("click", () => this.#cambiarModo("DEMO"));
    segReal.addEventListener("click", () => this.#cambiarModo("REAL"));
    bArmar.addEventListener("click", () => this.#armar());
    bPotencia.addEventListener("click", () => this.#alternarPotencia());
    bGestos.addEventListener("click", () => this.#abrirFuente("gestos"));
    bGiro.addEventListener("click", () => this.#abrirFuente("giroscopio"));
    bVoz.addEventListener("click", () => this.#abrirFuente("voz"));
  }

  // ----- Encender / apagar -----
  // DEMO: solo cambia el estado del simulador (no sale nada hacia el carrito).
  // REAL: manda ENCENDER_APAGAR por el mismo coordinador de CONTROL y, si la API lo acepta,
  //       alterna el estado compartido (igual que el botón de CONTROL; el ESP32 también alterna).
  get #encendido() {
    return this.#modo === "REAL" ? Boolean(this.#store.get().encendido) : this.#encendidoDemo;
  }

  async #alternarPotencia() {
    if (this.#enviandoPotencia) return;
    const cmd = this.#entradas.porNombre(PanelGemelo.POTENCIA);
    if (!cmd) {
      this.#avisar("Encender / apagar no está en el catálogo de este carrito.", "aviso");
      return;
    }
    this.#enviandoPotencia = true;
    this.#el.bPotencia.setAttribute("aria-busy", "true");
    try {
      const r = await this.#entradas.solicitar(cmd, "botones");
      if (!r.ok) {
        if (r.error) this.#avisar(r.error.message, "aviso");
        return;
      }
      if (this.#modo === "REAL") {
        // Al encender, el carrito arranca sonando (mismo criterio que CONTROL)
        this.#store.set({ encendido: !this.#store.get().encendido, sonido: true });
      } else {
        this.#encendidoDemo = !this.#encendidoDemo;
      }
    } finally {
      this.#enviandoPotencia = false;
      this.#el.bPotencia.removeAttribute("aria-busy");
      this.#pintar();
    }
  }

  #seccion(titulo, hijos) {
    return Dom.crear("section", { clase: "gem-sec" }, [Dom.crear("h3", { texto: titulo }), ...hijos]);
  }

  // ----- Modo y armado -----
  async #cambiarModo(modo) {
    if (modo === this.#modo) return;
    this.#soltarTodo();
    await this.#entradas.detener(`cambio a ${modo}`);      // STOP al cambiar (en REAL también la parada física)
    this.#modo = modo;
    this.#armado = false;
    if (modo === "REAL") {
      this.#sync.marcarDesconocida();
      this.#ws.pedirEstado();
      this.#armar();       // elegir REAL ya es la habilitación explícita: sin ventanas extra
    } else {
      this.#avisar("Modo DEMO: las órdenes van solo al simulador, sin peticiones físicas.", "ok");
    }
    this.#pintarPad();
    this.#pintar();
  }

  #faltaParaArmar() {
    const s = this.#store.get();
    const faltas = [];
    if (this.#modo !== "REAL") faltas.push("cambia a modo REAL");
    if (s.api !== "disponible") faltas.push("la API no está disponible");
    if (s.ws !== "en_linea") faltas.push("el WSS no está en línea");
    if (!s.catalogoListo) faltas.push("no hay catálogo de la unidad");
    if (s.soloMonitoreo) faltas.push("la unidad está en solo monitoreo");
    if (s.demoActiva) faltas.push("hay una DEMO del servidor en curso");
    return faltas;
  }

  /** REAL listo para mandar órdenes. Si se perdió la conexión, se vuelve a armar con «Rearmar REAL». */
  #armar() {
    const faltas = this.#faltaParaArmar();
    if (faltas.length) {
      this.#avisar(`REAL sin armar: ${faltas.join(", ")}.`, "aviso");
      this.#pintar();
      return;
    }
    this.#armado = true;
    this.#avisar("REAL: los botones mueven el carrito. STOP o Esc detienen todo.", "aviso");
    this.#pintar();
  }

  // ----- Fuentes 5.1, 5.2 y 5.3 reutilizadas con el controlador del gemelo -----
  #abrirFuente(tipo) {
    const deps = { coordinador: this.#entradas, store: this.#store, avisar: this.#avisar };
    const pulsarBoton = (nombre) => this.#entradas.solicitarPorNombre(nombre, tipo);
    if (!this.#paneles[tipo]) {
      if (tipo === "gestos") this.#paneles[tipo] = new PanelGestos(deps);
      if (tipo === "giroscopio") this.#paneles[tipo] = new PanelGiroscopio({ ...deps, pulsarBoton });
      if (tipo === "voz") this.#paneles[tipo] = new PanelVoz({ ...deps, obtenerToken: this.#deps.obtenerToken, pulsarBoton });
    }
    this.#paneles[tipo].abrir();
  }

  // ----- Botonera con los comandos REALES del catálogo -----
  #pintarPad() {
    const respaldo = !this.#store.get().catalogo.length && this.#modo === "DEMO";
    const catalogo = respaldo ? CATALOGO_RESPALDO : this.#store.get().catalogo;
    const firma = `${respaldo}|` + catalogo.map((x) => `${x.nombre}:${x.codigo}`).join("|");
    if (firma === this.#firmaPad) return;
    this.#firmaPad = firma;
    const pad = this.#el.pad;
    pad.replaceChildren();
    // Solo los 8 movimientos básicos, en este orden
    const moviles = PanelGemelo.BOTONES.map((n) => NombresComando.buscar(catalogo, n)).filter(Boolean);
    if (!moviles.length) {
      pad.append(Dom.crear("p", { clase: "gem-nota", texto: "Sin catálogo de la API todavía." }));
      return;
    }
    if (respaldo) pad.append(Dom.crear("p", { clase: "gem-nota gem-pad-nota", texto: "Sin API: catálogo de respaldo del firmware (solo DEMO)." }));
    for (const cmd of moviles) {
      const b = Dom.crear("button", { clase: "gem-cmd", texto: Dom.nombreLegible(cmd.nombre),
        atributos: { type: "button", title: `${cmd.nombre} · código ${cmd.codigo}` } });
      b.append(Dom.crear("small", { texto: String(cmd.codigo) }));
      this.#botonMantener(b, cmd);
      pad.append(b);
    }
    // DETENER: a todo lo ancho, debajo de los 8 movimientos (en REAL también para el carrito)
    const stop = Dom.crear("button", { clase: "gem-cmd gem-cmd-stop", atributos: { type: "button", title: "DETENER · código 9" } },
      [Dom.icono("bi-stop-fill"), Dom.crear("span", { texto: "Detener" })]);
    stop.addEventListener("click", () => { this.#soltarTodo(); this.#entradas.detener("botones"); });
    pad.append(stop);
  }

  // ----- Botones que se mantienen presionados (multitáctil: dos o más a la vez) -----
  // · Mantener: se mueve mientras el dedo esté encima; al soltar, para ESE movimiento.
  // · Toque rápido (< 300 ms): sigue 4 s, como el ESP32.
  // · DEMO: los botones presionados a la vez se SUMAN (Avanzar + Girar derecha = curva).
  // · REAL: el carrito hace uno a la vez; manda el último presionado y DETENER al soltar todos.
  static TOQUE_MS = 300;
  static RENOVAR_MS = 2000;
  #presionados = new Map();       // pointerId → { cmd, desde }
  #renovador = null;

  #botonMantener(boton, cmd) {
    const enviar = async (opciones) => {
      const r = await this.#entradas.solicitar(cmd, "botones", opciones);
      if (!r.ok && r.error) this.#avisar(r.error.message, "aviso");
    };
    boton.addEventListener("contextmenu", (e) => e.preventDefault());
    boton.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        boton.setPointerCapture(e.pointerId);   // el botón recibe el "soltar" aunque el dedo se deslice
      } catch {
        // algunos navegadores no lo permiten: se suelta igual con pointerup/pointercancel
      }
      this.#presionados.set(e.pointerId, { cmd, desde: performance.now(), boton });
      boton.dataset.presionado = "si";
      enviar({ sumar: true, duracionMs: DURACIONES.maximaMs });
      this.#programarRenovacion();
    });
    const soltar = (e) => {
      const p = this.#presionados.get(e.pointerId);
      if (!p) return;
      this.#presionados.delete(e.pointerId);
      if (![...this.#presionados.values()].some((x) => x.boton === boton)) delete boton.dataset.presionado;
      const toque = performance.now() - p.desde < PanelGemelo.TOQUE_MS;
      if (this.#modo === "DEMO") {
        // Toque rápido: queda 4 s; mantener: se suelta solo ese movimiento
        if (toque) this.#entradas.solicitar(cmd, "botones", { sumar: true });
        else this.#entradas.soltar(cmd.nombre);
      } else if (!toque) {
        const queda = [...this.#presionados.values()].pop();
        if (queda) this.#entradas.solicitar(queda.cmd, "botones");
        else this.#entradas.detener("botones");
      }
      if (!this.#presionados.size) this.#programarRenovacion();
    };
    boton.addEventListener("pointerup", soltar);
    boton.addEventListener("pointercancel", soltar);
    // Teclado (Enter / Espacio): como un toque, 4 s
    boton.addEventListener("click", (e) => { if (e.detail === 0) enviar({ sumar: true }); });
  }

  /** Mientras haya botones presionados se renueva su plazo (nunca se queda moviendo solo). */
  #programarRenovacion() {
    clearInterval(this.#renovador);
    this.#renovador = null;
    if (!this.#presionados.size) return;
    this.#renovador = setInterval(() => {
      const lista = [...this.#presionados.values()];
      if (!lista.length) return this.#programarRenovacion();
      if (this.#modo === "DEMO") {
        for (const p of lista) this.#entradas.solicitar(p.cmd, "botones", { sumar: true, duracionMs: DURACIONES.maximaMs });
      } else {
        this.#entradas.solicitar(lista[lista.length - 1].cmd, "botones");
      }
    }, PanelGemelo.RENOVAR_MS);
  }

  /** Suelta todo lo presionado (cambio de modo, STOP, desconexión). */
  #soltarTodo() {
    this.#presionados.clear();
    for (const b of this.#el.pad.querySelectorAll("[data-presionado]")) delete b.dataset.presionado;
    this.#programarRenovacion();
  }

  #alCambiarStore() {
    this.#pintarPad();
    const s = this.#store.get();
    // Si se pierde la API o el catálogo con REAL armado, también se desarma
    if (this.#armado && (s.api === "no_disponible" || !s.catalogoListo || s.soloMonitoreo)) {
      this.#armado = false;
      this.#cinematica.detener();
      this.#avisar("REAL desarmado: la API o la unidad dejaron de estar disponibles.", "error");
    }
    this.#pintar();
  }

  // ----- Pintado (máx. 4 veces por segundo desde el bucle) -----
  #pintar() {
    this.#ultimoPintado = Date.now();
    const el = this.#el;
    const s = this.#store.get();
    const real = this.#modo === "REAL";

    el.segDemo.setAttribute("aria-pressed", String(!real));
    el.segReal.setAttribute("aria-pressed", String(real));
    el.bArmar.hidden = !real || this.#armado;      // solo aparece si REAL se desarmó (por ejemplo, se perdió la conexión)
    const encendido = this.#encendido;
    el.bPotencia.dataset.potencia = encendido ? "on" : "off";
    el.bPotencia.setAttribute("aria-pressed", String(encendido));
    el.bPotencia.querySelector("span").textContent = encendido ? "Encendido" : "Apagado";
    el.bPotencia.title = `Encender / apagar · código 10 (${encendido ? "encendido" : "apagado"}${real ? "" : ", simulador"})`;
    el.modoTxt.textContent = real
      ? (this.#armado ? "Las órdenes salen por REST; el modelo se mueve con los eventos WSS." : "Desarmado: el modelo solo sigue los eventos WSS (también los del joystick de CONTROL).")
      : "Simulador local: ninguna orden sale hacia el carrito.";
    el.vehiculo.textContent = `Unidad: ${s.vehiculo?.nombre || "—"} · ID ${contexto.actual()}`;
    el.insModo.dataset.modo = real ? (this.#armado ? "ARMADO" : "REAL") : "DEMO";
    el.insModo.textContent = real ? (this.#armado ? "REAL · armado" : "REAL · desarmado") : "DEMO · simulador";
    const desconocida = real && this.#sync.estado.pose === "desconocida";
    el.insPose.textContent = desconocida ? "Pose desconocida" : "Pose estimada (sin sensores)";
    el.insPose.dataset.tono = desconocida ? "mal" : "";

    const estadoChip = (chipEl, valor, okValor, detalle) => {
      chipEl.dataset.estado = valor === okValor ? "ok" : (valor === "sin_verificar" || valor === "comprobando" || valor === "conectando" || valor === "reconectando") ? "espera" : "mal";
      chipEl.title = detalle || valor;
    };
    estadoChip(el.chips.api, s.api, "disponible", s.apiDetalle);
    estadoChip(el.chips.wss, s.ws, "en_linea", s.wsDetalle);
    estadoChip(el.chips.rds, s.rds, "disponible", s.rds === "sin_verificar" ? "Sin verificar" : s.rdsDetalle);
    el.chips.rds.textContent = s.rds === "sin_verificar" ? "RDS · sin verificar" : "RDS";

    const d = el.datos;
    d.fuente.textContent = this.#entradas.fuenteActiva || "ninguna";
    const o = this.#ultimaOrden;
    d.ultimo.textContent = o ? `${Dom.nombreLegible(o.nombre)}${o.codigo != null ? ` (${o.codigo})` : ""} · ${o.fuente} → ${o.destino}` : "—";
    // Solicitado / aceptado: lo que registró el coordinador real de CONTROL
    const r = s.acciones[0];
    d.solicitado.textContent = real && r ? `${Dom.nombreLegible(r.nombre)}: ${ETAPAS[r.fase] || r.fase}${r.http ? ` (HTTP ${r.http})` : ""}`
      : (o?.destino === "simulador" ? "simulado (sin REST)" : "—");
    const u = this.#sync.estado.ultimo;
    d.reportado.textContent = real && u ? `${Dom.nombreLegible(u.nombre)} · ${u.evento} · ${Dom.hora(new Date(u.recibido))}` : (real ? "esperando evento" : "no aplica en DEMO");
    const lat = [];
    if (real && u?.latenciaRestMs != null) lat.push(`REST→WSS ${u.latenciaRestMs} ms`);
    if (real && this.#latRenderMs != null) lat.push(`WSS→pantalla ${this.#latRenderMs} ms`);
    d.latencia.textContent = lat.join(" · ") || "—";
    const enCurso = this.#cinematica.activo;
    el.ultimoLinea.textContent = o
      ? `${enCurso ? "▶ " : ""}${Dom.nombreLegible(o.nombre)} → ${o.destino === "simulador" ? "simulador" : "carrito"}${lat.length ? ` · ${lat[lat.length - 1]}` : ""}`
      : "Último comando: —";
    const g = this.#sync.estado.guardado;
    d.guardado.textContent = g ? `${g.nombre ? Dom.nombreLegible(g.nombre) : "—"} (no se reproduce)` : "—";
    const p = this.#cinematica.pose;
    const act = this.#cinematica.activo;
    d.pose.textContent = `x ${(p.x * 100).toFixed(1)} cm · z ${(p.z * 100).toFixed(1)} cm · rumbo ${(p.rumbo * 180 / Math.PI).toFixed(0)}° · ` +
      `plataforma ${p.juntas.turret.toFixed(0)}° · brazo ${p.juntas.boom.toFixed(0)}°${act ? ` · moviendo: ${Dom.nombreLegible(act.nombre)}` : ""}`;
    d.fps.textContent = `${this.#visor?.fps ?? 0} FPS · ${(this.#visor?.triangulos ?? 0).toLocaleString("es-MX")} triángulos`;

    const supuestas = medidasSupuestas();
    el.aviso.textContent = supuestas.length
      ? `Medidas supuestas (${supuestas.length}): falta medir la excavadora física. Ver docs/gemelo/MEDIDAS.md.`
      : "Medidas tomadas de la unidad física.";
    el.aviso.dataset.tono = supuestas.length ? "aviso" : "ok";

    if (!el.jer.childElementCount && this.#modelo) {
      for (const j of this.#modelo.jerarquia()) {
        el.jer.append(Dom.crear("li", { texto: `${j.nombre} ← ${j.padre}${j.existe ? "" : " (FALTA)"}` }));
      }
      for (const a of Object.values(ARTICULACIONES)) {
        el.jer.append(Dom.crear("li", { clase: "gem-art",
          texto: `${a.nodo}: eje ${a.eje}, inicial ${a.inicial}°, ${a.min === null ? "giro continuo" : `${a.min}° a ${a.max}°`}, ${a.motor ? `${a.velocidad}°/s` : "sin motor (fijo)"}` }));
      }
    }
  }
}
