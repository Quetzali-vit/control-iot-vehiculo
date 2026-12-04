// Vista de la ventana «Control con giroscopio». Solo construye el DOM, pinta lo
// que recibe y reenvía los clics a callbacks: no decide nada.
// Todo texto variable entra con textContent; el único innerHTML es el dibujo fijo de la guía.

import { Dom } from "../utils/dom.js";
import { LEYENDA, NOMBRES_GESTO } from "./config.js";

// Dibujo fijo (sin datos): cómo sostener el teléfono, horizontal como volante
const GUIA_SVG = `
<svg viewBox="0 0 260 190" role="img" aria-labelledby="tel-guia-t tel-guia-d" class="tel-guia-svg">
  <title id="tel-guia-t">Cómo sostener el teléfono</title>
  <desc id="tel-guia-d">Teléfono horizontal sostenido con las dos manos a los lados, pantalla hacia ti, como un volante.</desc>
  <defs>
    <marker id="tel-punta" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor"/>
    </marker>
  </defs>
  <rect x="45" y="62" width="170" height="92" rx="14" fill="#0f172a" stroke="currentColor" stroke-width="3"/>
  <rect x="54" y="70" width="152" height="76" rx="8" fill="#020617"/>
  <ellipse cx="32" cy="108" rx="16" ry="24" fill="#22d3ee" opacity=".85"/>
  <ellipse cx="228" cy="108" rx="16" ry="24" fill="#22d3ee" opacity=".85"/>
  <path d="M 98 40 A 32 32 0 0 1 162 40" fill="none" stroke="currentColor" stroke-width="2.5" marker-end="url(#tel-punta)"/>
  <text x="130" y="28" text-anchor="middle" font-size="12" fill="currentColor">giro (volante)</text>
  <path d="M 252 40 L 252 14" stroke="currentColor" stroke-width="2.5" marker-end="url(#tel-punta)"/>
  <text x="130" y="176" text-anchor="middle" font-size="11" fill="currentColor">Arriba del teléfono lejos de ti = adelante · hacia ti = atrás</text>
  <text x="130" y="188" text-anchor="middle" font-size="11" fill="currentColor">Sacudir arriba/abajo = brazo · a los lados = cabina</text>
</svg>`;

export class VistaGiroscopio {
  #el = {};
  #ultimoModo = "";
  #ultimoGesto = "";
  #callbacks = null;

  /**
   * @param {{
   *   onCerrar: () => void, onActivar: () => void, onSimulador: () => void, onCalibrar: () => void,
   *   onEnvio: (activar: boolean) => void, onDetener: () => void, onBoton: (nombre: string) => void,
   *   onSimFijar: (campo: string, valor: number) => void, onSacudir: (sentido: string) => void,
   * }} callbacks
   */
  constructor(callbacks) {
    this.#construir(callbacks);
  }

  get abierta() {
    return this.#el.dialogo.open;
  }

  abrir() {
    if (!this.#el.dialogo.open) this.#el.dialogo.showModal();
  }

  cerrar() {
    this.#el.dialogo.close();
  }

  // =================================================================
  // Pintado
  // =================================================================
  /** Modo de la ventana: estado ARMADO | LOCAL | ERROR | DESARMADO y su texto. */
  pintarModo(estado, texto) {
    const clave = `${estado}|${texto}`;
    if (clave === this.#ultimoModo) return;
    this.#ultimoModo = clave;
    this.#el.ddModo.textContent = texto;
    this.#el.ddModo.dataset.estado = estado;
  }

  pintarSensores(texto) {
    this.#el.ddSensores.textContent = texto;
  }

  /** Ángulos relativos al neutral; null = sin datos. Gira el dibujo del teléfono. */
  pintarVolante(angulos) {
    const fmt = (v) => (typeof v === "number" && Number.isFinite(v) ? `${v.toFixed(0)}°` : "—");
    this.#el.ddGiro.textContent = fmt(angulos?.giro);
    this.#el.ddInclinacion.textContent = fmt(angulos?.inclinacion);
    if (!angulos) {
      this.#el.telefono.style.transform = "";
      return;
    }
    const giro = Math.max(-60, Math.min(60, angulos.giro));
    const incl = Math.max(-45, Math.min(45, angulos.inclinacion));
    this.#el.telefono.style.transform = `rotate(${giro}deg) rotateX(${incl}deg)`;
  }

  pintarGesto(gesto) {
    const nombre = gesto ? (NOMBRES_GESTO[gesto] ?? gesto) : "Sin lecturas";
    if (nombre === this.#ultimoGesto) return;
    this.#ultimoGesto = nombre;
    this.#el.ddGesto.textContent = nombre;
    this.#el.pantalla.textContent = nombre;
    this.#el.telefono.dataset.estado = gesto === "neutral" ? "neutro"
      : gesto === "conflicto" || gesto === "invalido" ? "error"
      : gesto ? "activo" : "neutro";
  }

  pintarComando(texto) {
    this.#el.ddComando.textContent = texto;
  }

  motivo(texto) {
    this.#el.motivo.textContent = texto || "";
  }

  /** Botones según el estado de los sensores y del envío. */
  pintarControles({ sensoresActivos, simuladorActivo, calibrable, envio, envioPosible }) {
    const e = this.#el;
    e.btnActivar.querySelector("span").textContent = sensoresActivos && !simuladorActivo ? "Apagar sensores" : "Activar sensores";
    e.btnSimulador.querySelector("span").textContent = simuladorActivo ? "Apagar simulador" : "Simulador (escritorio)";
    e.btnCalibrar.disabled = !calibrable;
    e.swEnvio.checked = envio;
    e.swEnvio.disabled = !envioPosible && !envio;
    e.simulador.hidden = !simuladorActivo;
  }

  /** Encender/apagar y sonido: un toque, solo si existen en el catálogo del carrito. */
  pintarBotones(botones) {
    const firma = botones.map((b) => `${b.nombre}:${b.disponible}`).join("|");
    if (firma === this.#el.botones.dataset.firma) return;
    this.#el.botones.dataset.firma = firma;
    this.#el.botones.replaceChildren(...botones.map((b) => {
      const boton = Dom.crear("button", { clase: "btn-gesto", atributos: { type: "button", "data-nombre": b.nombre } }, [
        Dom.icono(b.icono), Dom.crear("span", { texto: b.etiqueta }),
      ]);
      boton.disabled = !b.disponible;
      if (!b.disponible) boton.title = `${b.etiqueta}: no está en el catálogo de este carrito`;
      boton.addEventListener("click", () => this.#callbacks?.onBoton(b.nombre));
      return boton;
    }));
  }

  /** Muestra el botón del simulador solo en computadora (puntero fino). */
  permitirSimulador(visible) {
    this.#el.btnSimulador.hidden = !visible;
  }

  /** Regresa los deslizadores del simulador al centro. */
  reiniciarSimulador() {
    for (const input of this.#el.simulador.querySelectorAll("input[type=range]")) input.value = "0";
  }

  // =================================================================
  // DOM
  // =================================================================
  #construir(cb) {
    this.#callbacks = cb;
    const boton = (clase, texto, icono) => Dom.crear("button", { clase, atributos: { type: "button" } }, [
      Dom.icono(icono), Dom.crear("span", { texto }),
    ]);

    const dialogo = Dom.crear("dialog", { clase: "gestos-ventana giroscopio-ventana", atributos: { "aria-labelledby": "giroscopio-titulo" } });

    // Cabecera
    const titulo = Dom.crear("h2", { texto: "Control con giroscopio", atributos: { id: "giroscopio-titulo" } });
    const sub = Dom.crear("p", {
      clase: "gestos-sub",
      texto: "Usa tu sesión y el carrito elegido en CONTROL. Sostén el teléfono horizontal, como volante: no se toca ningún botón para mover.",
    });
    const cerrar = boton("gestos-cerrar", "Cerrar", "bi-x-lg");
    const cabeza = Dom.crear("header", { clase: "gestos-cabeza" }, [Dom.crear("div", {}, [titulo, sub]), cerrar]);
    // Con el celular en vertical: aviso para girarlo (solo se ve en vertical, por CSS)
    const girar = Dom.crear("p", { clase: "tel-girar" }, [
      Dom.icono("bi-phone-landscape"),
      Dom.crear("span", { texto: "Gira tu teléfono a horizontal (activa la rotación de pantalla)." }),
    ]);

    // Escena: teléfono que gira con las lecturas + guía de cómo sostenerlo
    const pantalla = Dom.crear("span", { texto: "Neutral" });
    const telefono = Dom.crear("div", { clase: "tel-telefono", atributos: { "data-estado": "neutro" } }, [
      Dom.crear("div", { clase: "tel-pantalla" }, [pantalla]),
    ]);
    const escena = Dom.crear("div", { clase: "tel-escena", atributos: { "aria-hidden": "true" } }, [telefono]);
    const guia = Dom.crear("figure", { clase: "tel-guia" });
    guia.innerHTML = GUIA_SVG; // dibujo fijo, sin datos externos
    guia.append(Dom.crear("figcaption", { texto: "Horizontal, con las dos manos a los lados y la pantalla hacia ti." }));
    const escenario = Dom.crear("div", { clase: "tel-escenario" }, [escena, guia]);

    // Controles
    const btnActivar = boton("btn-gesto primario", "Activar sensores", "bi-phone-vibrate");
    const btnSimulador = boton("btn-gesto", "Simulador (escritorio)", "bi-display");
    btnSimulador.hidden = true;
    const btnCalibrar = boton("btn-gesto", "Calibrar", "bi-bullseye");
    btnCalibrar.disabled = true;
    const swEnvio = Dom.crear("input", { clase: "form-check-input", atributos: { type: "checkbox", role: "switch" } });
    const etiquetaEnvio = Dom.crear("label", { clase: "gestos-envio" }, [swEnvio, Dom.crear("span", { texto: "Mover el carrito" })]);
    const btnDetener = boton("btn-gesto detener", "DETENER", "bi-stop-fill");
    const controles = Dom.crear("div", { clase: "gestos-controles" }, [btnActivar, btnSimulador, btnCalibrar, etiquetaEnvio, btnDetener]);
    const botones = Dom.crear("div", { clase: "tel-botones", atributos: { "aria-label": "Botones de un toque" } });
    const motivo = Dom.crear("p", { clase: "gestos-motivo", atributos: { role: "status" } });

    // Simulador de escritorio: mismas muestras que el teléfono
    const deslizador = (campo, texto) => {
      const input = Dom.crear("input", { clase: "form-range", atributos: { type: "range", min: "-60", max: "60", step: "1", value: "0", "data-campo": campo } });
      input.addEventListener("input", () => cb.onSimFijar(campo, Number(input.value)));
      return Dom.crear("label", { clase: "tel-sim-campo" }, [Dom.crear("span", { texto }), input]);
    };
    const sacudir = (sentido, texto, icono) => {
      const b = boton("btn-gesto", texto, icono);
      b.addEventListener("click", () => cb.onSacudir(sentido));
      return b;
    };
    const simulador = Dom.crear("fieldset", { clase: "tel-sim" }, [
      Dom.crear("legend", { texto: "Simulador (solo para probar en computadora)" }),
      deslizador("giro", "Giro del volante"),
      deslizador("inclinacion", "Inclinación (adelante +)"),
      Dom.crear("div", { clase: "tel-sim-sacudidas" }, [
        sacudir("arriba", "Sacudir arriba", "bi-arrow-up"),
        sacudir("abajo", "Sacudir abajo", "bi-arrow-down"),
        sacudir("izquierda", "Sacudir izquierda", "bi-arrow-left"),
        sacudir("derecha", "Sacudir derecha", "bi-arrow-right"),
      ]),
    ]);
    simulador.hidden = true;

    const izquierda = Dom.crear("div", { clase: "gestos-izq" }, [escenario, controles, botones, simulador]);

    // Estado y leyenda
    const estado = Dom.crear("dl", { clase: "gestos-estado" });
    const fila = (t) => {
      const dd = Dom.crear("dd", { texto: "—" });
      estado.append(Dom.crear("dt", { texto: t }), dd);
      return dd;
    };
    const ddModo = fila("Modo");
    const ddSensores = fila("Sensores");
    const ddGiro = fila("Giro del volante");
    const ddInclinacion = fila("Inclinación");
    const ddGesto = fila("Movimiento");
    const ddComando = fila("Último comando");

    const ayuda = Dom.crear("p", {
      clase: "gestos-ayuda",
      texto: "1) Activa los sensores. 2) Teléfono horizontal, recto y quieto: Calibrar. 3) Activa «Mover el carrito». "
        + "Regresa a recto para detener. Si lo sacas de horizontal, el carrito se detiene. Esc o DETENER paran el carrito.",
    });
    const tabla = Dom.crear("table", { clase: "gestos-leyenda tel-leyenda" });
    for (const f of LEYENDA) {
      const tr = tabla.insertRow();
      tr.insertCell().textContent = f.movimiento;
      tr.insertCell().textContent = f.comandos.map((n) => Dom.nombreLegible(n)).join(" / ");
    }
    // Instrucciones plegables: en el celular no ocupan pantalla hasta que se piden
    const instrucciones = Dom.crear("details", { clase: "tel-ayuda" }, [
      Dom.crear("summary", { texto: "¿Cómo se mueve?" }), ayuda, tabla,
    ]);
    instrucciones.open = globalThis.matchMedia?.("(pointer: fine) and (min-width: 900px)").matches ?? false;
    const derecha = Dom.crear("div", { clase: "gestos-der" }, [estado, motivo, instrucciones]);

    dialogo.append(cabeza, girar, Dom.crear("div", { clase: "gestos-cuerpo" }, [izquierda, derecha]));
    document.body.append(dialogo);

    this.#el = {
      dialogo, telefono, pantalla, btnActivar, btnSimulador, btnCalibrar, swEnvio, btnDetener, botones, motivo, simulador,
      ddModo, ddSensores, ddGiro, ddInclinacion, ddGesto, ddComando,
    };

    cerrar.addEventListener("click", () => cb.onCerrar());
    btnActivar.addEventListener("click", () => cb.onActivar());
    btnSimulador.addEventListener("click", () => cb.onSimulador());
    btnCalibrar.addEventListener("click", () => cb.onCalibrar());
    swEnvio.addEventListener("change", () => cb.onEnvio(swEnvio.checked));
    btnDetener.addEventListener("click", () => cb.onDetener());
    // Esc dentro de la ventana = DETENER (no la cierra ni duplica el DETENER global)
    dialogo.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cb.onDetener();
      }
    });
    dialogo.addEventListener("cancel", (e) => e.preventDefault());
  }
}
