// Botones del control para los comandos del catálogo que no maneja ningún joystick.
// Todos llaman al mismo coordinador que los joysticks.
import { CONFIG } from "../config.js";
import { Dom } from "../utils/dom.js";
import { NombresComando } from "../utils/nombres-comando.js";

export class Botones {
  // Iconos; un comando desconocido usa uno genérico
  static ICONOS = {
    ENCENDER_APAGAR: "bi-power",
    SONIDO: "bi-volume-up-fill",
    LUZ: "bi-lightbulb-fill",
    AVANZAR_GIRO_IZQUIERDA: "bi-arrow-up-left-circle-fill",
    RETROCEDER_GIRO_IZQ_PALA: "bi-arrow-down-left-circle-fill",
    AVANZAR_GIRO_IZQ_PALA: "bi-arrow-up-left-square-fill",
    SUBIR_BRAZO: "bi-chevron-double-up",
    BAJAR_BRAZO: "bi-chevron-double-down",
    ABRIR_PALA: "bi-arrows-angle-expand",
    CERRAR_PALA: "bi-arrows-angle-contract",
    CABINA_DERECHA: "bi-arrows-angle-expand",
    CABINA_IZQUIERDA: "bi-arrows-angle-contract",
  };

  // Textos más cortos para el botón (el nombre real sigue en el título y en el registro)
  static ETIQUETAS = {
    ENCENDER_APAGAR: "Encender / apagar",
    AVANZAR_GIRO_IZQUIERDA: "Avanzar + giro izq.",
    RETROCEDER_GIRO_IZQ_PALA: "Retroceder + giro izq. + pala",
    AVANZAR_GIRO_IZQ_PALA: "Avanzar + giro izq. + pala",
  };

  // Color de cada tecla (el resto usa el violeta por defecto)
  static TONOS = { ENCENDER_APAGAR: "verde", SONIDO: "cian", LUZ: "ambar" };

  // Funciones del control primero; después el resto por código
  static PRIORIDAD = ["ENCENDER_APAGAR", "SONIDO", "LUZ"];

  static NOMBRE_POTENCIA = "ENCENDER_APAGAR";
  static NOMBRE_SONIDO = "SONIDO";

  // Con los nombres equivalentes: un carrito con ABRIR_PALA tampoco lo dibuja como botón
  static NOMBRES_JOYSTICK = new Set([
    ...Object.values(CONFIG.JOYSTICK),
    ...Object.values(CONFIG.JOYSTICK_BRAZO),
    CONFIG.COMANDO_DETENER,
    ...CONFIG.COMANDOS_OCULTOS,
  ].flatMap((nombre) => NombresComando.variantes(nombre)));

  #store;
  #coordinador;
  #contenedor = Dom.$("#botones");
  #vacio = Dom.$("#botones-vacio");
  #firma = "";
  #temporizadorLiberar = null;

  constructor(store, coordinador) {
    this.#store = store;
    this.#coordinador = coordinador;
    store.subscribe((s) => this.#render(s));
    this.#render(store.get());
  }

  // Animación al aceptar el comando: onda verde al encender, onda roja al apagar, pulso para el resto
  static #reiniciarAnimacion(boton, clase) {
    boton.classList.remove("anim-on", "anim-off", "anim-sonido");
    void boton.offsetWidth; // reinicia la animación aunque se repita
    boton.classList.add(clase);
    setTimeout(() => boton.classList.remove(clase), 900);
  }

  #animar(boton, comando) {
    const store = this.#store;
    if (comando.nombre === Botones.NOMBRE_POTENCIA) {
      const encendido = !store.get().encendido;
      // Al encender, el carrito arranca sonando, así que el sonido vuelve a "encendido"
      store.set({ encendido, sonido: true });
      Botones.#reiniciarAnimacion(boton, encendido ? "anim-on" : "anim-off");
    } else if (comando.nombre === Botones.NOMBRE_SONIDO) {
      const sonido = !store.get().sonido;
      store.set({ sonido });
      Botones.#reiniciarAnimacion(boton, sonido ? "anim-on" : "anim-off");
    } else {
      Botones.#reiniciarAnimacion(boton, "anim-sonido");
    }
  }

  async #pulsar(boton, comando) {
    const store = this.#store;
    if (boton.dataset.fase === "enviando") return;
    boton.dataset.fase = "enviando";
    boton.setAttribute("aria-busy", "true");
    // Mientras este botón actúa, todo lo demás se bloquea (hasta que termine o se pulse DETENER)
    const dueno = `boton:${comando.codigo}`;
    store.set({ activo: dueno });
    clearTimeout(this.#temporizadorLiberar);
    this.#temporizadorLiberar = setTimeout(() => {
      if (store.get().activo === dueno) store.set({ activo: null });
    }, CONFIG.MOVIMIENTO_VISUAL_MS);
    const resultado = await this.#coordinador.solicitar(comando, "boton");
    boton.removeAttribute("aria-busy");
    if (resultado.ok) this.#animar(boton, comando);
    if (!resultado.ok && store.get().activo === dueno) {
      clearTimeout(this.#temporizadorLiberar);
      store.set({ activo: null });
    }
    const fase = resultado.ok ? "aceptado" : (resultado.motivo === "error" ? "error" : "");
    boton.dataset.fase = fase;
    if (fase) {
      setTimeout(() => {
        if (boton.dataset.fase === fase) boton.dataset.fase = "";
      }, 1400);
    }
  }

  /**
   * Acciona el botón de un comando por su nombre, como si se tocara.
   * Lo usa el control con el teléfono para encender/apagar y sonido.
   * @returns {boolean} false si ese botón no existe o está deshabilitado
   */
  pulsarPorNombre(nombre) {
    const comando = NombresComando.buscar(this.#store.get().catalogo, nombre);
    const boton = comando && this.#contenedor.querySelector(`.boton-comando[data-codigo="${comando.codigo}"]`);
    if (!boton || boton.disabled) return false;
    this.#pulsar(boton, comando);
    return true;
  }

  #crearBoton(comando) {
    const etiqueta = Botones.ETIQUETAS[comando.nombre] ?? Dom.nombreLegible(comando.nombre);
    const boton = Dom.crear("button", { clase: "boton-comando boton-redondo", atributos: { type: "button" } }, [
      Dom.crear("span", { clase: "redondo-codigo", texto: String(comando.codigo), atributos: { "aria-hidden": "true" } }),
      Dom.crear("span", { clase: "redondo-cuerpo" }, [Dom.icono(Botones.ICONOS[comando.nombre] ?? "bi-record-circle")]),
      Dom.crear("span", { clase: "redondo-texto visually-hidden", texto: etiqueta }),
    ]);
    boton.dataset.codigo = String(comando.codigo);
    boton.dataset.tono = Botones.TONOS[comando.nombre] ?? "violeta";
    if (comando.nombre === Botones.NOMBRE_POTENCIA) boton.dataset.potencia = this.#store.get().encendido ? "on" : "off";
    if (comando.nombre === Botones.NOMBRE_SONIDO) boton.dataset.sonido = "off";
    boton.title = `${etiqueta} (código ${comando.codigo})`;
    let ultimoToque = 0;
    boton.addEventListener("click", () => {
      const ahora = Date.now();
      if (ahora - ultimoToque < CONFIG.BOTON_ENFRIAMIENTO_MS) return; // evita ráfagas
      ultimoToque = ahora;
      this.#pulsar(boton, comando);
    });
    return boton;
  }

  #construir(catalogo) {
    const prioridad = Botones.PRIORIDAD;
    const resto = catalogo
      .filter((c) => !Botones.NOMBRES_JOYSTICK.has(c.nombre))
      .sort((a, b) => {
        const pa = prioridad.indexOf(a.nombre);
        const pb = prioridad.indexOf(b.nombre);
        if (pa !== pb) return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
        return a.codigo - b.codigo;
      });
    this.#contenedor.replaceChildren(...resto.map((c) => this.#crearBoton(c)));
    this.#vacio.hidden = resto.length > 0;
  }

  #render(s) {
    const nueva = s.catalogo.map((c) => `${c.id_comando}:${c.codigo}:${c.nombre}`).join("|");
    if (nueva !== this.#firma) {
      this.#firma = nueva;
      this.#construir(s.catalogo);
    }
    const base = !s.catalogoListo || Boolean(s.demoActiva);
    for (const boton of document.querySelectorAll("#botones .boton-comando")) {
      const esDueno = s.activo === `boton:${boton.dataset.codigo}`;
      boton.disabled = base || (s.activo !== null && !esDueno);
      boton.dataset.activo = esDueno ? "si" : "";
      if (boton.dataset.potencia !== undefined) {
        boton.dataset.potencia = s.encendido ? "on" : "off";
        boton.setAttribute("aria-pressed", String(s.encendido));
        boton.title = `Encender / apagar (${s.encendido ? "encendido" : "apagado"}, código ${boton.dataset.codigo})`;
      }
      if (boton.dataset.sonido !== undefined) {
        const sonando = s.encendido && s.sonido;
        boton.dataset.sonido = sonando ? "on" : "off";
        boton.setAttribute("aria-pressed", String(sonando));
        const iconoSonido = boton.querySelector(".redondo-cuerpo .bi");
        if (iconoSonido) iconoSonido.className = `bi ${sonando ? "bi-volume-up-fill" : "bi-volume-mute-fill"}`;
        const detalle = sonando ? "sonando" : (s.encendido ? "silenciado" : "vehículo apagado");
        boton.title = `Sonido (${detalle}, código ${boton.dataset.codigo})`;
      }
    }
  }
}
