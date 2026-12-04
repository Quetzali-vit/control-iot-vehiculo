// Control con GIROSCOPIO (sensores del teléfono) dentro de CONTROL (integración de la práctica 5.2).
//
// · Usa la sesión, el vehículo y el catálogo que ya tiene CONTROL: no pide login.
// · Los comandos salen por el MISMO coordinador que usan el joystick y los gestos
//   (POST /vehiculos/{id}/movimientos): quedan en el registro de acciones, se
//   correlacionan con el WebSocket y respetan DETENER prioritario.
// · Fuente exclusiva: la ventana tapa el joystick mientras está abierta; al
//   cerrarla se apagan los sensores y se pide DETENER si algo estaba en marcha.
// · Sin botón para mover: con sensores activos, calibrado y teléfono horizontal,
//   el árbitro obedece al teléfono. Fuera de horizontal → DETENER.
//
// Composición (cada clase con una sola tarea):
//   SensorManager / SimulatedSensorSource → VolanteEngine + GravityProjector + ShakeEngine
//   → CommandController (árbitro) → AdaptadorCoordinador → coordinador de CONTROL
//   y VistaGiroscopio solo pinta.

import { CONFIG } from "./config.js";
import { SensorManager, SimulatedSensorSource, ESTADO_SENSOR } from "./sensor-manager.js";
import { VolanteEngine } from "./volante-engine.js";
import { GravityProjector, ShakeEngine } from "./shake-engine.js";
import { CommandController, GESTO_SACUDIDA } from "./command-controller.js";
import { VistaGiroscopio } from "./vista-giroscopio.js";
import { PantallaActiva } from "./pantalla-activa.js";
import { AdaptadorCoordinador } from "../control/adaptador-coordinador.js";
import { Dom } from "../utils/dom.js";

const TEXTO_SENSOR = {
  [ESTADO_SENSOR.DESACTIVADO]: "Apagados",
  [ESTADO_SENSOR.ACTIVO]: "Activos",
  [ESTADO_SENSOR.SIN_API]: "Este navegador no tiene sensores de movimiento",
  [ESTADO_SENSOR.DENEGADO]: "Permiso denegado",
  [ESTADO_SENSOR.NO_HTTPS]: "Requiere HTTPS",
  [ESTADO_SENSOR.SIN_DATOS]: "No llegan lecturas",
};

export class PanelGiroscopio {
  #store;
  #adaptador;
  #pulsarBoton;
  #vista;
  #sensores;
  #simulador;
  #fuente = null;              // SensorManager o SimulatedSensorSource activo
  #volante = new VolanteEngine();
  #gravedad = new GravityProjector();
  #sacudida = new ShakeEngine();
  #arbitro;
  #envio = false;              // «Mover el carrito»: solo así salen órdenes reales
  #ultimaMuestra = 0;
  #ultimaGravedad = null;
  #ultimoDetener = 0;
  #sinGravedadAvisado = false;
  #errorHasta = 0;
  #pantalla = new PantallaActiva();  // la pantalla no se apaga mientras se maneja

  /**
   * @param {{coordinador: object, store: object, avisar: Function, pulsarBoton: (nombre: string) => void}} deps
   *   pulsarBoton: acciona el botón de CONTROL con ese nombre (encender/apagar, sonido),
   *   así el estado y la animación de CONTROL siguen siendo los mismos.
   */
  constructor({ coordinador, store, pulsarBoton }) {
    this.#store = store;
    this.#adaptador = new AdaptadorCoordinador(coordinador, store, "giroscopio");
    this.#pulsarBoton = pulsarBoton;
    this.#vista = new VistaGiroscopio({
      onCerrar: () => this.cerrar(),
      onActivar: () => this.#alternarSensores(),
      onSimulador: () => this.#alternarSimulador(),
      onCalibrar: () => this.#calibrar(),
      onEnvio: (activar) => this.#alternarEnvio(activar),
      onDetener: () => this.#detenerManual(),
      onBoton: (nombre) => this.#botonUnico(nombre),
      onSimFijar: (campo, valor) => this.#simulador.fijar(campo, valor),
      onSacudir: (sentido) => this.#simulador.sacudir(sentido),
    });
    this.#sensores = new SensorManager({
      onMuestra: (m) => this.#procesarMuestra(m),
      onEstado: (estado, detalle) => this.#sensorCambio(estado, detalle),
    });
    this.#simulador = new SimulatedSensorSource({
      onMuestra: (m) => this.#procesarMuestra(m),
      onEstado: (estado) => this.#sensorCambio(estado),
    });
    this.#arbitro = new CommandController({
      comandos: CONFIG.COMANDOS,
      onComando: (nombre, gesto) => this.#enviar(nombre, gesto),
      onDetener: (motivo) => this.#emitirDetener(motivo),
    });

    this.#vista.permitirSimulador(globalThis.matchMedia?.("(pointer: fine)").matches ?? false);
    this.#vista.pintarSensores(TEXTO_SENSOR[ESTADO_SENSOR.DESACTIVADO]);
    this.#vigilarCanales();
    this.#pintar();
  }

  // =================================================================
  // Abrir / cerrar
  // =================================================================
  abrir() {
    this.#vista.abrir();
    this.#pintar();
  }

  cerrar() {
    this.#apagarSensores("ventana del giroscopio cerrada");
    this.#vista.motivo("");
    this.#vista.cerrar();
  }

  // =================================================================
  // Sensores
  // =================================================================
  async #alternarSensores() {
    if (this.#fuente === this.#sensores) return this.#apagarSensores("sensores apagados");
    if (!SensorManager.disponible() || !SensorManager.contextoSeguro()) {
      return this.#sensorCambio(SensorManager.contextoSeguro() ? ESTADO_SENSOR.SIN_API : ESTADO_SENSOR.NO_HTTPS);
    }
    // iOS: el permiso debe pedirse dentro del clic, antes de cualquier otra espera
    let permiso;
    try {
      permiso = await this.#sensores.pedirPermiso();
    } catch {
      permiso = "denegado";
    }
    if (permiso === "denegado") return this.#sensorCambio(ESTADO_SENSOR.DENEGADO);
    if (this.#fuente) this.#apagarSensores("cambio de fuente");
    this.#fuente = this.#sensores;
    this.#sensores.start();
    this.#pantalla.activar();     // sin await: el permiso de iOS ya se pidió
    this.#vigilarDatos();
    this.#vista.motivo("Sensores activos. Pon el teléfono horizontal, recto y quieto, y pulsa «Calibrar».");
    this.#pintar();
  }

  #alternarSimulador() {
    if (this.#fuente === this.#simulador) return this.#apagarSensores("simulador apagado");
    if (this.#fuente) this.#apagarSensores("cambio de fuente");
    this.#fuente = this.#simulador;
    this.#simulador.fijar("giro", 0);
    this.#simulador.fijar("inclinacion", 0);
    this.#vista.reiniciarSimulador();
    this.#simulador.start();
    this.#vista.motivo("Simulador activo (no son sensores reales). Pulsa «Calibrar» con los deslizadores en el centro.");
    this.#pintar();
  }

  /** Apaga la fuente, desarma (DETENER si había movimiento) y deja todo en cero. */
  #apagarSensores(motivo) {
    this.#arbitro.desarmar(motivo);
    this.#fuente?.stop();
    this.#pantalla.liberar();
    this.#fuente = null;
    this.#envio = false;
    this.#volante.reiniciar();
    this.#gravedad.reiniciar();
    this.#sacudida.reiniciar();
    this.#sinGravedadAvisado = false;
    this.#ultimaGravedad = null;
    this.#vista.pintarVolante(null);
    this.#vista.pintarGesto(null);
    this.#pintar();
  }

  #sensorCambio(estado, detalle = "") {
    this.#vista.pintarSensores(`${TEXTO_SENSOR[estado] ?? estado}${detalle ? ` (${detalle})` : ""}`);
    if (estado === ESTADO_SENSOR.DENEGADO) this.#vista.motivo("Permiso de sensores denegado. Revisa la configuración del navegador.");
    if (estado === ESTADO_SENSOR.SIN_API) this.#vista.motivo("Este navegador no tiene sensores de movimiento. Abre CONTROL en tu teléfono.");
    if (estado === ESTADO_SENSOR.NO_HTTPS) this.#vista.motivo("Los sensores solo funcionan en HTTPS (la página publicada).");
    if (estado === ESTADO_SENSOR.SIN_DATOS) this.#vista.motivo("No llegan lecturas: en computadora usa el simulador; en el teléfono revisa el permiso.");
    this.#pintar();
  }

  /** Si no llegan lecturas en 3 s, se avisa en vez de quedarse en silencio. */
  #vigilarDatos() {
    const inicio = performance.now();
    setTimeout(() => {
      if (this.#fuente === this.#sensores && this.#ultimaMuestra < inicio) {
        this.#sensorCambio(ESTADO_SENSOR.SIN_DATOS);
      }
    }, CONFIG.AVISO_SIN_DATOS_MS);
  }

  /** Captura el neutral: teléfono horizontal, recto y quieto. */
  #calibrar() {
    const gravedad = this.#ultimaGravedad;
    if (!gravedad) return this.#vista.motivo("Aún no hay lecturas. Espera un segundo.");
    if (!this.#volante.calibrar(gravedad)) {
      return this.#vista.motivo("Pon el teléfono horizontal, como volante, quieto, y vuelve a calibrar.");
    }
    this.#vista.motivo("Calibrado. Activa «Mover el carrito» y mueve el teléfono.");
    this.#pintar();
  }

  // =================================================================
  // Cada muestra del sensor (el «bucle» de la ventana)
  // =================================================================
  #procesarMuestra(m) {
    this.#ultimaMuestra = m.t;

    const proyeccion = this.#gravedad.procesar(m);
    if (proyeccion === null && !this.#sinGravedadAvisado) {
      this.#sinGravedadAvisado = true;
      this.#vista.motivo("Sin aceleración fiable: no se puede mover el carrito con este teléfono.");
    }

    const habilitado = Boolean(this.#fuente?.activo) && this.#volante.calibrado;
    this.#arbitro.setHabilitado(habilitado);
    const gravedad = PanelGiroscopio.#gravedadVolante(m, this.#gravedad.estimacion);
    this.#ultimaGravedad = gravedad;
    this.#vista.pintarVolante(habilitado && gravedad ? this.#volante.relativo(gravedad) : null);

    const sacudida = proyeccion === null ? null : this.#sacudida.procesar({
      t: m.t, vertical: proyeccion.vertical, lateral: proyeccion.lateral,
    });
    if (sacudida) {
      this.#vista.pintarGesto(GESTO_SACUDIDA[sacudida]);
      this.#arbitro.procesarSacudida(sacudida, m.t);
    } else if (habilitado && !this.#sacudida.ocupado(m.t)) {
      // El volante se suspende mientras se reconoce o bloquea una sacudida
      const gesto = this.#volante.procesar(gravedad, m.t);
      this.#vista.pintarGesto(gesto);
      this.#arbitro.procesarGesto(gesto, m.t);
    }

    if (habilitado) this.#arbitro.armar();
    this.#arbitro.tick(m.t);
    this.#pintar();
  }

  /** Gravedad para el volante: la del instante si es de reposo (sin retraso); si no, la filtrada. */
  static #gravedadVolante(m, estimacion) {
    const g = m.incluyeGravedad;
    if (g && [g.x, g.y, g.z].every(Number.isFinite)) {
      const mod = Math.hypot(g.x, g.y, g.z);
      if (mod >= 7 && mod <= 12) return g;
    }
    return estimacion;
  }

  // =================================================================
  // Envío por el coordinador de CONTROL
  // =================================================================
  async #enviar(nombre, gesto) {
    const legible = Dom.nombreLegible(nombre);
    if (!this.#envio) {
      this.#vista.pintarComando(`${legible} (simulado, no se envía)`);
      return;
    }
    if (!this.#adaptador.tiene(nombre)) {
      this.#vista.motivo(`${legible} no está en el catálogo de este carrito.`);
      this.#arbitro.desarmar("sin comando");
      return;
    }
    this.#vista.pintarComando(`${legible} → enviado (${gesto === "boton" ? "botón" : "giroscopio"})`);
    try {
      const r = await this.#adaptador.enviar(nombre);
      if (r.nota) this.#vista.pintarComando(`${legible} · ${r.nota}`);
    } catch (error) {
      this.#fallo(`${legible}: ${error?.message || error}`);
    }
  }

  /** DETENER automático (neutral, conflicto, fin de pulso…), como máximo uno cada 300 ms. */
  async #emitirDetener(motivo) {
    const ahora = performance.now();
    if (ahora - this.#ultimoDetener < CONFIG.DETENER_MIN_MS) return;
    this.#ultimoDetener = ahora;
    if (!this.#envio) {
      this.#vista.pintarComando(`Detener (${motivo}, simulado)`);
      return;
    }
    this.#vista.pintarComando(`Detener → enviado (${motivo})`);
    try {
      await this.#adaptador.enviar(CONFIG.COMANDOS.detener);
    } catch (error) {
      this.#fallo(`Detener: ${error?.message || error}`);
    }
  }

  /** DETENER manual: siempre se pide, aunque el envío esté apagado. */
  async #detenerManual() {
    // El desarme pediría su propio DETENER automático: se marca para que salga uno solo
    this.#ultimoDetener = performance.now();
    this.#arbitro.desarmar("botón DETENER");
    this.#vista.pintarComando("Detener → enviado (botón)");
    try {
      await this.#adaptador.enviar(CONFIG.COMANDOS.detener);
    } catch (error) {
      this.#vista.motivo(`Detener: ${error?.message || error}`);
    }
  }

  #fallo(texto) {
    this.#envio = false;
    this.#arbitro.desarmar("error de envío");
    this.#errorHasta = performance.now() + 4000;
    this.#vista.motivo(`${texto}. Se apagó «Mover el carrito»: vuelve a activarlo.`);
    this.#pintar();
  }

  /** Encender/apagar y sonido: usa el botón de CONTROL para conservar su estado y animación. */
  #botonUnico(nombre) {
    if (!this.#envio) {
      this.#vista.motivo("Activa «Mover el carrito» para enviar este botón.");
      return;
    }
    this.#vista.pintarComando(`${Dom.nombreLegible(nombre)} → enviado (botón)`);
    this.#pulsarBoton(nombre);
  }

  // =================================================================
  // «Mover el carrito»: solo con todo listo
  // =================================================================
  #razonesParaNoEnviar() {
    const s = this.#store.get();
    const r = [];
    if (!this.#fuente?.activo) r.push("activa los sensores");
    if (!this.#volante.calibrado) r.push("calibra el teléfono");
    if (s.soloMonitoreo) r.push("esta unidad es de un comprador y no hay soporte autorizado");
    else if (!s.catalogoListo) r.push("el catálogo del carrito no está listo");
    if (s.ws !== "en_linea") r.push("el WebSocket no está en línea");
    if (s.demoActiva) r.push("hay una DEMO en curso");
    return r;
  }

  #alternarEnvio(activar) {
    if (!activar) {
      this.#arbitro.desarmar("envío apagado por el usuario");
      this.#envio = false;
      this.#vista.motivo("Envío apagado: los movimientos se muestran pero no se mandan.");
      this.#pintar();
      return;
    }
    const razones = this.#razonesParaNoEnviar();
    if (razones.length) {
      this.#vista.motivo(`Aún no: ${razones.join(", ")}.`);
      this.#envio = false;
      this.#pintar();
      return;
    }
    // Se arranca desarmado: el árbitro se arma al ver el teléfono recto (neutral)
    this.#arbitro.desarmar("inicio del envío");
    this.#envio = true;
    this.#vista.motivo("Listo: pon el teléfono recto un momento y luego muévelo.");
    this.#pintar();
  }

  /** Si se cae el WebSocket, empieza una DEMO, se pierde el permiso o se oculta la página: DETENER. */
  #vigilarCanales() {
    this.#store.subscribe((s) => {
      if (!this.#envio) return;
      let motivo = "";
      if (s.ws !== "en_linea") motivo = "WebSocket desconectado";
      else if (s.demoActiva) motivo = "empezó una DEMO";
      else if (s.soloMonitoreo || !s.catalogoListo) motivo = "la unidad dejó de estar disponible";
      if (motivo) this.#fallo(`Se detuvo el envío: ${motivo}`);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.#fuente) this.#apagarSensores("página oculta");
    });
  }

  // =================================================================
  // Pintado del estado
  // =================================================================
  #pintar() {
    const activa = Boolean(this.#fuente?.activo);
    let estado = "DESARMADO";
    let texto = "Apagado";
    if (activa && !this.#volante.calibrado) texto = "Sin calibrar";
    else if (activa && !this.#envio) { estado = "LOCAL"; texto = "Simulación (no envía)"; }
    else if (activa && this.#arbitro.armado) { estado = "ARMADO"; texto = "Moviendo el carrito con el giroscopio"; }
    else if (activa) { estado = "LOCAL"; texto = "Pon el teléfono recto para empezar"; }
    if (performance.now() < this.#errorHasta) { estado = "ERROR"; texto = "Error: vuelve a activar «Mover el carrito»"; }
    this.#vista.pintarModo(estado, texto);
    this.#vista.pintarControles({
      sensoresActivos: activa,
      simuladorActivo: this.#fuente === this.#simulador && activa,
      calibrable: activa && !this.#envio,
      envio: this.#envio,
      envioPosible: activa && this.#volante.calibrado,
    });
    this.#vista.pintarBotones(CONFIG.BOTONES_UNICOS.map((b) => ({ ...b, disponible: this.#adaptador.tiene(b.nombre) })));
  }
}
