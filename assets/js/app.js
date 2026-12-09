// Punto de entrada: decide qué ver según la sesión y conecta los módulos.
//
// 4.1 CONTROL · 4.2 MONITOREO · 4.3 ADMINISTRACIÓN, en un único sitio.
// Sin sesión se muestra el acceso (login o prueba de invitado). Con sesión se
// arma la plataforma según el rol que confirma la API (/auth/yo), nunca según
// lo que diga el navegador: el menú por rol es comodidad, la seguridad real son
// las respuestas 401/403/404 del servidor.
import { CONFIG } from "./config.js";
import { servicios } from "./api/servicios.js";
import { EVENTO_SESION_VENCIDA } from "./api/cliente-http.js";
import { Store, ESTADO_INICIAL } from "./estado/store.js";
import { sesion } from "./estado/sesion.js";
import { contexto } from "./estado/contexto.js";
import { MonitorSalud } from "./estado/salud.js";
import { ClienteWs } from "./ws/cliente-ws.js";
import { CoordinadorComandos } from "./control/comandos.js";
import { ControlDemo } from "./control/demo.js";
import { Joystick, TECLAS_TRACCION, TECLAS_BRAZO } from "./control/joystick.js";
import { Monitor } from "./monitoreo/monitor.js";
import { Indicadores } from "./ui/indicadores.js";
import { VistaMonitoreo } from "./ui/monitoreo.js";
import { Botones } from "./ui/botones.js";
import { PanelDemo } from "./ui/demo.js";
import { Mensajes } from "./ui/mensajes.js";
import { PantallaAcceso } from "./ui/acceso.js";
import { Cuenta } from "./ui/cuenta.js";
import { VistaAdmin } from "./ui/admin.js";
import { MisVehiculos } from "./ui/mis-vehiculos.js";
import { EditorDemos } from "./ui/editor-demos.js";
import { PanelGestos } from "./cv/panel-gestos.js";
import { PanelGiroscopio } from "./sensores/panel-giroscopio.js";
import { PanelVoz } from "./voz/panel-voz.js";
import { Dom } from "./utils/dom.js";
import { NombresComando } from "./utils/nombres-comando.js";
import { Errores } from "./utils/errores.js";

// =====================================================================
// Joystick de la plataforma: une el componente Joystick con su lectura,
// sus marcas de dirección y el coordinador de comandos.
// =====================================================================
class JoystickPlataforma {
  #mapa;
  #base;

  constructor({ id, base, lectura, mapa, teclas, store, coordinador }) {
    this.id = id;
    this.#mapa = mapa;
    this.#base = base;
    const estado = Dom.$(lectura);
    this.joystick = new Joystick(Dom.$(base), {
      teclas,
      onDireccion: (direccion) => {
        store.set({ activo: id });
        coordinador.solicitarPorNombre(mapa[direccion], "joystick");
      },
      onDetener: () => {
        if (store.get().activo !== id) return;
        store.set({ activo: null });
        coordinador.detener("joystick");
      },
      onCambioVisual: (direccion) => {
        estado.textContent = direccion ? Dom.nombreLegible(mapa[direccion]) : "En el centro";
        estado.dataset.activo = direccion ? "si" : "";
      },
    });
  }

  /** Marca qué direcciones tienen comando en el catálogo y las devuelve. */
  etiquetar(catalogo) {
    const disponibles = [];
    for (const [direccion, nombre] of Object.entries(this.#mapa)) {
      const marca = Dom.$(`${this.#base} .joy-marca[data-dir="${direccion}"]`);
      const comando = NombresComando.buscar(catalogo, nombre);
      marca.title = comando ? `${Dom.nombreLegible(comando.nombre)} (código ${comando.codigo})` : "Sin comando en el catálogo";
      marca.classList.toggle("ausente", !comando);
      if (comando) disponibles.push(direccion);
    }
    return disponibles;
  }
}

// =====================================================================
// Plataforma con sesión: CONTROL, MONITOREO y la vista según el rol.
// =====================================================================
class Plataforma {
  static ETAPAS = { en_cola: "en cola", solicitado: "solicitado", aceptado: "aceptado por API",
    superado: "superado por DETENER", descartado: "descartado", error: "error" };
  static COMANDOS_FUNCION = new Set(["ENCENDER_APAGAR", "SONIDO", "LUZ"]);

  #app;
  #yo;
  #rol;
  #store;
  #avisar;
  #coordinador;
  #controlDemo;
  #salud;
  #monitor;
  #cuenta;
  #ws;
  #joysticks;
  #firmaJoysticks = "";
  #ultimoDetener = 0;
  #panelGestos = null;
  #panelGiroscopio = null;
  #panelVoz = null;
  #gemelo = null;            // práctica 5.4: se carga solo al abrir la pestaña «Gemelo 3D»
  #cargandoGemelo = false;
  #botones;
  #editores = {};
  #vistaAdmin = null;
  #misVehiculos = null;
  #cajaEditorMis = Dom.crear("div");
  #temporizadorEstado = null;
  #unidadesAdmin = [];
  #temporizadorSoporte = null;
  #cargaVigente = 0;

  /**
   * @param {AplicacionControl} app  para cerrar la sesión con un motivo
   * @param {object|null} yo         respuesta de /auth/yo (null sin red)
   */
  constructor(app, yo) {
    this.#app = app;
    this.#yo = yo;
    this.#rol = sesion.rol();
    this.#mostrarMarco();

    const store = new Store({ ...ESTADO_INICIAL, soloMonitoreo: false });
    this.#store = store;
    const mensajes = new Mensajes(store);
    const avisar = (mensaje, tipo) => mensajes.avisar(mensaje, tipo);
    this.#avisar = avisar;

    const deps = {
      servicios,
      store,
      obtenerClave: () => sesion.token(),
      // 401 → la sesión terminó; 403 → sí hay sesión, pero no hay permiso para eso
      pedirClave: (mensaje, prohibido = false) => {
        if (prohibido) avisar(mensaje, "error");
        else app.salirCon(mensaje || "Tu sesión terminó. Vuelve a iniciar sesión.");
      },
      avisar,
    };
    this.#coordinador = new CoordinadorComandos(deps);
    this.#controlDemo = new ControlDemo(deps);
    this.#salud = new MonitorSalud({ servicios, store });
    this.#monitor = new Monitor({ servicios, store, avisar });
    this.#cuenta = new Cuenta({ avisar, alTerminarPrueba: (motivo) => app.salirCon(motivo) });
    this.#ws = this.#crearWebSocket();

    new Indicadores(store, {
      onReconectarWs: () => this.#ws.reconectarAhora(),
      onComprobarApi: () => this.#salud.comprobar(),
    });
    this.#botones = new Botones(store, this.#coordinador);
    new PanelDemo(store, this.#controlDemo);
    new VistaMonitoreo(store);

    this.#montarJoysticks();
    this.#montarDetener();
    this.#montarGestos();
    this.#montarGiroscopio();
    this.#montarVoz();
    this.#montarGemelo();
    this.#montarVistasPorRol();
    this.#montarNavegacion();
    this.#montarEstado();

    Dom.$("#btn-reintentar").addEventListener("click", () => this.#cargarDatos());
    contexto.alCambiar(() => this.#alCambiarUnidad());
  }

  /** Arranca la comprobación de salud, elige la unidad y carga sus datos. */
  async iniciar() {
    const rol = this.#rol;
    this.#salud.iniciar();
    const hay = await this.#prepararUnidades();
    if (!hay) {
      this.#store.set({ catalogoListo: false });
      Dom.$("#estado-carga").textContent = rol === "USUARIO" ? "Aún no tienes unidades asignadas" : "No hay unidades registradas";
      Dom.$("#vehiculo-nombre").textContent = rol === "USUARIO" ? "Sin unidades" : "Sin inventario";
      if (rol === "USUARIO") this.#mostrarVista("mis");
      if (rol === "ADMIN") this.#mostrarVista("admin");
      return;
    }
    this.#ws.conectar();
    this.#cargarDatos();
    if (rol === "ADMIN") this.#mostrarVista("admin");
  }

  // =================================================================
  // Montaje
  // =================================================================
  #mostrarMarco() {
    Dom.$("#acceso").hidden = true;
    Dom.$("#app").hidden = false;
    Dom.$("#nav").hidden = false;
    for (const item of document.querySelectorAll(".nav-item[data-solo]")) item.hidden = item.dataset.solo !== this.#rol;
  }

  // ----- WebSocket del navegador (uno solo, compartido por todas las vistas) -----
  #crearWebSocket() {
    const store = this.#store;
    return new ClienteWs({
      onEstado: (estado, detalle = "") => {
        const anterior = store.get().ws;
        store.set({ ws: estado, wsDetalle: detalle });
        if (estado === "en_linea" && anterior !== "en_linea" && store.get().catalogoListo) {
          this.#controlDemo.sincronizar();
          if (anterior === "desconectado" || anterior === "reconectando") this.#monitor.onReconexionWs();
        }
        if (estado !== anterior) this.#gemelo?.onEstadoWs(estado);
      },
      onMensaje: (mensaje) => {
        if (mensaje.id_vehiculo !== undefined && mensaje.id_vehiculo !== contexto.actual()) return;
        if (mensaje.evento !== "pong") store.set({ ultimoEvento: mensaje });
        this.#coordinador.registrarEventoWs(mensaje);
        this.#controlDemo.onEventoWs(mensaje);
        this.#monitor.onEventoWs(mensaje);
        this.#gemelo?.onEventoWs(mensaje);
        if (mensaje.evento === "error" && typeof mensaje.mensaje === "string") this.#avisar(`WebSocket: ${mensaje.mensaje}`, "error");
      },
      onSinSesion: () => this.#app.salirCon(sesion.esInvitado()
        ? "Tu prueba de exhibición terminó. La unidad se detuvo y quedó libre."
        : "Tu sesión terminó. Vuelve a iniciar sesión."),
    });
  }

  // ----- Joysticks -----
  #montarJoysticks() {
    const comunes = { store: this.#store, coordinador: this.#coordinador };
    this.#joysticks = [
      new JoystickPlataforma({ id: "traccion", base: "#joystick", lectura: "#joy-estado", mapa: CONFIG.JOYSTICK, teclas: TECLAS_TRACCION, ...comunes }),
      new JoystickPlataforma({ id: "brazo", base: "#joystick-brazo", lectura: "#joy-estado-brazo", mapa: CONFIG.JOYSTICK_BRAZO, teclas: TECLAS_BRAZO, ...comunes }),
    ];
    this.#store.subscribe((s) => {
      const firma = s.catalogo.map((c) => c.nombre).join("|");
      const cambio = firma !== this.#firmaJoysticks;
      this.#firmaJoysticks = firma;
      for (const j of this.#joysticks) {
        const libre = s.activo === null || s.activo === j.id;
        j.joystick.configurar({ habilitar: s.catalogoListo && !s.demoActiva && libre, disponibles: cambio ? j.etiquetar(s.catalogo) : undefined });
      }
      Dom.$("#joy-bloqueo").hidden = !s.demoActiva;
    });
  }

  // ----- DETENER: prioridad absoluta -----
  #montarDetener() {
    Dom.$("#btn-detener").addEventListener("click", () => this.#pedirDetener("detener"));
    for (const boton of document.querySelectorAll("[data-detener]")) boton.addEventListener("click", () => this.#pedirDetener("detener"));
    document.addEventListener("keydown", (evento) => {
      if (evento.key === "Escape" && !evento.repeat && !evento.target.closest?.("input,select,textarea")) this.#pedirDetener("teclado");
    });
  }

  #pedirDetener(fuente) {
    const store = this.#store;
    const ahora = Date.now();
    if (ahora - this.#ultimoDetener < 250) return;
    this.#ultimoDetener = ahora;
    const principal = Dom.$("#btn-detener");
    principal.classList.add("pulsado");
    setTimeout(() => principal.classList.remove("pulsado"), 300);
    if (store.get().activo !== null) store.set({ activo: null });
    if (store.get().soloMonitoreo) {
      this.#avisar("Esta unidad pertenece a un comprador: necesitas que el dueño autorice soporte para operarla.", "aviso");
      return;
    }
    this.#coordinador.detener(fuente);
  }

  // ----- Gestos (práctica 5.1): misma sesión, mismo carrito, mismo coordinador -----
  #montarGestos() {
    Dom.$("#btn-gestos").addEventListener("click", () => {
      if (!this.#panelGestos) this.#panelGestos = new PanelGestos({ coordinador: this.#coordinador, store: this.#store, avisar: this.#avisar });
      this.#panelGestos.abrir();
    });
  }

  // ----- Giroscopio: el teléfono como volante (práctica 5.2): misma sesión, mismo carrito, mismo coordinador -----
  #montarGiroscopio() {
    Dom.$("#btn-giroscopio").addEventListener("click", () => {
      if (!this.#panelGiroscopio) {
        this.#panelGiroscopio = new PanelGiroscopio({
          coordinador: this.#coordinador,
          store: this.#store,
          pulsarBoton: (nombre) => {
            if (!this.#botones.pulsarPorNombre(nombre)) this.#avisar(`${Dom.nombreLegible(nombre)} no está disponible ahora.`, "aviso");
          },
        });
      }
      this.#panelGiroscopio.abrir();
    });
  }

  // ----- Voz con IA (práctica 5.3): misma sesión, mismo carrito, mismo coordinador -----
  #montarVoz() {
    Dom.$("#btn-voz").addEventListener("click", () => {
      if (!this.#panelVoz) {
        this.#panelVoz = new PanelVoz({
          coordinador: this.#coordinador,
          store: this.#store,
          obtenerToken: () => sesion.token(),
          pulsarBoton: (nombre) => {
            if (!this.#botones.pulsarPorNombre(nombre)) this.#avisar(`${Dom.nombreLegible(nombre)} no está disponible ahora.`, "aviso");
          },
        });
      }
      this.#panelVoz.abrir();
    });
  }

  // ----- Gemelo digital 3D (práctica 5.4): misma sesión, mismo WebSocket, mismo coordinador -----
  // Three.js se descarga solo al abrir la pestaña: si falla, CONTROL sigue igual.
  #montarGemelo() {
    Dom.$('.nav-item[data-ir="gemelo"]').addEventListener("click", async () => {
      if (this.#gemelo || this.#cargandoGemelo) return;
      this.#cargandoGemelo = true;
      const caja = Dom.$("#gemelo-contenedor");
      try {
        const { PanelGemelo } = await import("./gemelo/twin-panel.js");
        this.#gemelo = new PanelGemelo({
          contenedor: caja, coordinador: this.#coordinador, store: this.#store, avisar: this.#avisar,
          ws: this.#ws, obtenerToken: () => sesion.token(),
        });
      } catch (error) {
        caja.replaceChildren(Dom.crear("p", { clase: "vacio", texto: `No se pudo cargar el gemelo 3D: ${error?.message || error}` }));
      } finally {
        this.#cargandoGemelo = false;
      }
    });
  }

  // ----- Editores de demos (uno por vista que lo usa) -----
  #editor(nombre, contenedor) {
    if (!this.#editores[nombre]) {
      this.#editores[nombre] = new EditorDemos({
        contenedor, servicios, store: this.#store, controlDemo: this.#controlDemo, avisar: this.#avisar,
        alCambiar: () => this.#recargarDemos(),
      });
    }
    return this.#editores[nombre];
  }

  // ----- Vistas de 4.3 -----
  #montarVistasPorRol() {
    if (this.#rol === "ADMIN") {
      this.#vistaAdmin = new VistaAdmin({
        contenedor: Dom.$("#admin-contenedor"), servicios, avisar: this.#avisar,
        editorEnPestana: (caja) => this.#editor("admin", caja).refrescar(),
        alCambiarInventario: () => this.#cargarOpcionesAdmin(),
        irAControl: (vista) => this.#mostrarVista(vista),
      });
    }
    if (this.#rol === "USUARIO") {
      this.#misVehiculos = new MisVehiculos({
        contenedor: Dom.$("#mis-contenedor"), servicios, avisar: this.#avisar, cajaEditor: this.#cajaEditorMis,
        irA: (vista) => this.#mostrarVista(vista),
      });
    }
  }

  // ----- Navegación -----
  #montarNavegacion() {
    for (const item of document.querySelectorAll(".nav-item[data-ir]")) {
      item.addEventListener("click", () => this.#mostrarVista(item.dataset.ir));
    }
  }

  #mostrarVista(nombre) {
    document.body.dataset.vista = nombre;
    for (const vista of document.querySelectorAll(".vista")) vista.hidden = vista.id !== `vista-${nombre}`;
    for (const item of document.querySelectorAll(".nav-item[data-ir]")) {
      if (item.dataset.ir === nombre) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    if (nombre === "admin") this.#vistaAdmin?.abrir();
    // El comprador pudo autorizar (o revocar) soporte mientras tanto: se relee el inventario
    if (nombre === "control" && this.#rol === "ADMIN") this.#cargarOpcionesAdmin();
    if (nombre === "mis") {
      this.#misVehiculos?.cargar().then((lista) => {
        if (lista.length) this.#editor("mis", this.#cajaEditorMis).refrescar();
      });
    }
    window.scrollTo({ top: 0 });
  }

  // ----- Estado grande, chip de energía y última acción -----
  #montarEstado() {
    const chipEnergia = Dom.$("#chip-energia");
    this.#store.subscribe((s) => {
      const estado = s.encendido ? "on" : "off";
      if (chipEnergia.dataset.estado === estado) return;
      chipEnergia.dataset.estado = estado;
      chipEnergia.querySelector("span").textContent = s.encendido ? "Encendido" : "Apagado";
    });
    this.#store.subscribe(() => this.#pintarEstado());
  }

  #pintarEstado() {
    const ultimaAccion = Dom.$("#ultima-accion");
    const estadoGrande = Dom.$("#estado-grande");
    clearTimeout(this.#temporizadorEstado);
    const s = this.#store.get();
    const r = s.acciones[0];
    if (!r) {
      ultimaAccion.textContent = s.soloMonitoreo ? "Unidad vendida: solo monitoreo hasta que el dueño autorice soporte" : "Sin acciones todavía";
      ultimaAccion.dataset.fase = "";
    } else {
      const wsTxt = r.ws ? ", evento WS" : "";
      ultimaAccion.textContent = `${Dom.nombreLegible(r.nombre)} (${r.codigo}): ${Plataforma.ETAPAS[r.fase]}${wsTxt}`;
      ultimaAccion.dataset.fase = r.ws ? "evento" : r.fase;
    }
    let texto = "Detenido";
    let tono = "detenido";
    const edad = r ? Date.now() - new Date(r.hora).getTime() : Infinity;
    if (s.demoActiva) {
      texto = "DEMO en curso";
      tono = "demo";
    } else if (r && r.fase === "error") {
      texto = "Error";
      tono = "error";
    } else if (r && r.nombre !== CONFIG.COMANDO_DETENER && !Plataforma.COMANDOS_FUNCION.has(r.nombre)
               && ["solicitado", "aceptado", "en_cola"].includes(r.fase)
               && edad < CONFIG.MOVIMIENTO_VISUAL_MS) {
      texto = Dom.nombreLegible(r.nombre);
      tono = "mueve";
      this.#temporizadorEstado = setTimeout(() => this.#pintarEstado(), CONFIG.MOVIMIENTO_VISUAL_MS - edad + 20);
    }
    if (estadoGrande.textContent !== texto) estadoGrande.textContent = texto;
    estadoGrande.dataset.tono = tono;
  }

  // =================================================================
  // Unidades disponibles según el rol
  // =================================================================
  async #cargarOpcionesAdmin() {
    try {
      this.#unidadesAdmin = (await servicios.unidades()).filter((u) => u.activo);
    } catch (error) {
      this.#avisar(`Inventario: ${Errores.mensaje(error)}`, "error");
      return;
    }
    const unidades = this.#unidadesAdmin;
    this.#cuenta.fijarOpciones(unidades.map((u) => ({
      id_vehiculo: u.id_vehiculo,
      nombre: u.nombre,
      etiqueta: `${u.nombre} · ID ${u.id_vehiculo}${u.id_propietario
        ? (u.soporte_segundos > 0 ? " · vendida · soporte autorizado" : " · vendida (solo monitoreo)")
        : u.estado_comercial === "EXHIBICION" ? " · exhibición" : ""}`,
    })));
    if (!unidades.some((u) => u.id_vehiculo === contexto.actual())) {
      const preferida = unidades.find((u) => !u.id_propietario) || unidades[0];
      if (preferida) contexto.fijar(preferida.id_vehiculo);
    }
    this.#marcarSoloMonitoreo();
  }

  // Cuando vence el soporte autorizado, se vuelve a leer el inventario para
  // apagar los controles (el servidor ya rechaza con 403 desde ese momento).
  #marcarSoloMonitoreo() {
    const rol = this.#rol;
    const store = this.#store;
    const u = this.#unidadesAdmin.find((x) => x.id_vehiculo === contexto.actual());
    const solo = rol === "ADMIN" && Boolean(u?.id_propietario) && !(u?.soporte_segundos > 0);
    clearTimeout(this.#temporizadorSoporte);
    if (rol === "ADMIN" && u?.id_propietario && u.soporte_segundos > 0) {
      this.#temporizadorSoporte = setTimeout(async () => {
        await this.#cargarOpcionesAdmin();
        this.#cargarDatos();
      }, u.soporte_segundos * 1000 + 1500);
    }
    const anterior = store.get().soloMonitoreo;
    if (anterior !== solo) store.set({ soloMonitoreo: solo, catalogoListo: !solo && store.get().catalogo.length > 0 });
    document.body.dataset.soloMonitoreo = solo ? "si" : "";
  }

  async #prepararUnidades() {
    const rol = this.#rol;
    const yo = this.#yo;
    if (rol === "INVITADO") {
      const idPrueba = yo?.id_vehiculo_invitado ?? sesion.get()?.prueba?.id_vehiculo;
      if (idPrueba) contexto.fijar(idPrueba, { recordar: false });
      this.#cuenta.mostrarFijo(`Unidad de exhibición · ID ${contexto.actual()}`);
      this.#cuenta.iniciarCuenta(yo?.segundos_restantes ?? 300);
      return true;
    }
    if (rol === "ADMIN") {
      await this.#cargarOpcionesAdmin();
      return this.#unidadesAdmin.length > 0;
    }
    // USUARIO
    let propias = [];
    try {
      propias = await servicios.misVehiculos();
    } catch (error) {
      this.#avisar(`Mis vehículos: ${Errores.mensaje(error)}`, "error");
    }
    this.#cuenta.fijarOpciones(propias.map((u) => ({ id_vehiculo: u.id_vehiculo, nombre: u.nombre, etiqueta: `${u.nombre} · ${u.modelo || "sin modelo"}` })));
    if (propias.length === 0) return false;
    if (!propias.some((u) => u.id_vehiculo === contexto.actual())) contexto.fijar(propias[0].id_vehiculo);
    return true;
  }

  // =================================================================
  // Datos del vehículo seleccionado
  // =================================================================
  async #cargarDatos() {
    const store = this.#store;
    const turno = ++this.#cargaVigente;
    const reintentar = Dom.$("#btn-reintentar");
    const estadoCarga = Dom.$("#estado-carga");
    reintentar.hidden = true;
    estadoCarga.textContent = "Cargando vehículo, comandos y DEMO…";
    estadoCarga.hidden = false;

    const [vehiculo, comandos, demos] = await Promise.allSettled([
      servicios.vehiculo(), servicios.comandos(), servicios.demos(),
    ]);
    if (turno !== this.#cargaVigente) return; // llegó tarde: ya se eligió otra unidad

    if (vehiculo.status === "fulfilled") {
      const v = vehiculo.value;
      store.set({ vehiculo: v });
      Dom.$("#vehiculo-nombre").textContent = v.nombre;
      Dom.$("#vehiculo-detalle").textContent = [`ID ${v.id_vehiculo}`, v.microcontrolador].filter(Boolean).join(", ");
    } else {
      Dom.$("#vehiculo-nombre").textContent = `Vehículo ${contexto.actual()}`;
    }

    if (demos.status === "fulfilled") store.set({ demos: demos.value.filter((d) => d.activo !== false) });

    if (comandos.status === "fulfilled") {
      let catalogo = comandos.value.filter((c) => c.activo !== false);
      // Invitado: solo la lista corta que autorizó el servidor para su prueba
      const permitidos = sesion.get()?.prueba?.comandos_permitidos;
      if (this.#rol === "INVITADO" && Array.isArray(permitidos)) catalogo = catalogo.filter((c) => permitidos.includes(c.nombre));
      store.set({ catalogo, catalogoListo: !store.get().soloMonitoreo });
      estadoCarga.hidden = !store.get().soloMonitoreo;
      if (store.get().soloMonitoreo) estadoCarga.textContent = "Vendida: solo monitoreo (sin soporte autorizado)";
      if (catalogo.length === 0) {
        estadoCarga.hidden = false;
        estadoCarga.textContent = "Esta unidad no tiene comandos configurados";
      }
      this.#controlDemo.sincronizar();
      this.#monitor.sincronizar({ motivo: "carga" });
    } else {
      estadoCarga.textContent = `No se pudo cargar el catálogo: ${Errores.mensaje(comandos.reason)}`;
      reintentar.hidden = false;
      this.#monitor.sincronizar({ motivo: "carga" });
    }
  }

  async #recargarDemos() {
    try {
      this.#store.set({ demos: (await servicios.demos()).filter((d) => d.activo !== false) });
    } catch {
      // se queda la lista anterior
    }
  }

  // ----- Cambio de unidad: se cancela todo lo de la anterior -----
  #alCambiarUnidad() {
    this.#store.set({
      vehiculo: null, catalogo: [], catalogoListo: false, demos: [], demoActiva: null,
      activo: null, acciones: [], ultimoEvento: null, encendido: false, sonido: true,
    });
    this.#marcarSoloMonitoreo();
    this.#monitor.reiniciar();
    this.#gemelo?.alCambiarUnidad();
    this.#ws.reabrir();
    this.#cargarDatos();
    for (const e of Object.values(this.#editores)) e.refrescar();
  }
}

// =====================================================================
// Aplicación: acceso o plataforma, y cierre de sesión forzado.
// =====================================================================
class AplicacionControl {
  static LLAVE_MOTIVO = "control-iot:motivo";

  constructor() {
    window.addEventListener(EVENTO_SESION_VENCIDA, () => {
      if (sesion.token()) {
        this.salirCon(sesion.esInvitado()
          ? "Tu prueba de exhibición terminó. La unidad se detuvo y quedó libre."
          : "Tu sesión terminó o fue revocada. Vuelve a iniciar sesión.");
      }
    });
  }

  /** Cierre de sesión forzado (token vencido, revocado o prueba terminada). */
  salirCon(motivo) {
    try {
      sessionStorage.setItem(AplicacionControl.LLAVE_MOTIVO, motivo);
    } catch {
      // sin almacenamiento el motivo no se muestra; no pasa nada
    }
    sesion.borrar();
    location.reload();
  }

  async arrancar() {
    if (!sesion.token()) {
      new PantallaAcceso().mostrar(this.#motivoPendiente());
      return;
    }

    // La API confirma quién es; si el token ya no sirve, de vuelta al acceso
    let yo;
    try {
      yo = await servicios.yo();
    } catch (error) {
      if (error?.status === 401) {
        const eraInvitado = sesion.esInvitado();
        sesion.borrar();
        new PantallaAcceso().mostrar(eraInvitado ? "Tu prueba terminó. La unidad quedó libre." : "Tu sesión terminó. Vuelve a iniciar sesión.");
        return;
      }
      yo = null; // sin red: se arma la interfaz con lo guardado y los indicadores dirán qué falla
    }
    if (yo && !yo.invitado) sesion.actualizarUsuario({ nombre: yo.nombre, correo: yo.correo, rol: yo.rol });
    new Plataforma(this, yo).iniciar();
  }

  #motivoPendiente() {
    try {
      const motivo = sessionStorage.getItem(AplicacionControl.LLAVE_MOTIVO) || "";
      sessionStorage.removeItem(AplicacionControl.LLAVE_MOTIVO);
      return motivo;
    } catch {
      return "";
    }
  }
}

new AplicacionControl().arrancar();
