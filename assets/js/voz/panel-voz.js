// Control por VOZ dentro de CONTROL (integración de la práctica 5.3).
//
// · Usa la sesión, el vehículo y el catálogo que ya tiene CONTROL: no pide login.
// · La IA (Groq: Whisper + chat) está en el servicio de voz del servidor; entiende frases
//   libres («haz un cuadrado», «gira 90 grados», «baila») y arma los pasos con el catálogo real.
// · Nada se mueve sin confirmar: la IA PROPONE, la persona pulsa «Mover el carrito».
//   «Detener» / «alto» por voz se obedece al momento.
// · Los comandos salen por el MISMO coordinador que el joystick, los gestos y el giroscopio:
//   quedan en el registro de acciones y respetan DETENER prioritario.

import { CONFIG_VOZ } from "./config.js";
import { Oyente, ErrorEscucha } from "./oyente.js";
import { ClienteVoz } from "./cliente-voz.js";
import { ArmadorPlan, Calibracion } from "./plan.js";
import { EjecutorVoz } from "./ejecutor.js";
import { AdaptadorCoordinador } from "../control/adaptador-coordinador.js";
import { contexto } from "../estado/contexto.js";
import { Dom } from "../utils/dom.js";

const EJEMPLOS = [
  ["avanza", "Avanza un momento"],
  ["gira a la derecha 90 grados", "Gira con la calibración de abajo"],
  ["sube el brazo", "Brazo arriba"],
  ["haz un cuadrado", "Rutina fija"],
  ["haz un pentágono", "La IA arma los pasos"],
  ["toca la bocina", "Sonido"],
  ["alto / detente", "Se detiene sin preguntar"],
];

export class PanelVoz {
  #store;
  #adaptador;
  #ejecutor;
  #oyente = new Oyente();
  #cliente;
  #armador = new ArmadorPlan();
  #el = {};
  #fase = "listo";          // listo | escuchando | pensando | propuesta | moviendo
  #propuesta = null;        // { plan, oido, caduca }
  #caduca = null;
  #peticion = null;         // AbortController de la consulta a la IA

  /**
   * @param {{coordinador: object, store: object, obtenerToken: () => string,
   *          pulsarBoton: (nombre: string) => void}} deps
   */
  constructor({ coordinador, store, obtenerToken, pulsarBoton }) {
    this.#store = store;
    this.#adaptador = new AdaptadorCoordinador(coordinador, store, "voz");
    this.#ejecutor = new EjecutorVoz({ adaptador: this.#adaptador, pulsarBoton, store });
    this.#cliente = new ClienteVoz({ obtenerToken });
    this.#construir();
    this.#armador.cargarRutinas();
    store.subscribe(() => this.#pintarDisponible());
    this.#pintar();
  }

  abrir() {
    if (!this.#el.dialogo.open) this.#el.dialogo.showModal();
    this.#pintar();
  }

  cerrar() {
    this.#oyente.cancelar();
    this.#peticion?.abort();
    this.#descartarPropuesta();
    if (this.#ejecutor.ocupado) this.#detener("ventana de voz cerrada");
    this.#el.dialogo.close();
  }

  // =================================================================
  // Escuchar / escribir
  // =================================================================
  async #alternarMicrofono() {
    if (this.#oyente.escuchando) {
      this.#oyente.detener();
      return;
    }
    if (!this.#listo()) return;
    this.#descartarPropuesta();
    this.#fase = "escuchando";
    this.#oido("");
    this.#motivo("");
    this.#pintar();
    let captura;
    try {
      captura = await this.#oyente.escuchar({
        alParcial: (t) => this.#oido(t),
        alTiempo: (ms) => this.#oido(`Grabando… ${(ms / 1000).toFixed(1)} s (máx. ${CONFIG_VOZ.GRABACION_MAX_MS / 1000} s)`),
      });
    } catch (error) {
      this.#fase = "listo";
      this.#pintar();
      if (!(error instanceof ErrorEscucha && error.tipo === "cancelado")) this.#motivo(error.message, "error");
      return;
    }
    if (captura.texto !== undefined) this.#oido(captura.texto);
    else this.#oido("Audio grabado: la IA lo está escuchando…");
    await this.#interpretar(captura);
  }

  async #enviarTexto(evento) {
    evento.preventDefault();
    const texto = this.#el.texto.value.trim();
    if (!texto || !this.#listo()) return;
    this.#descartarPropuesta();
    this.#oido(texto);
    this.#el.texto.value = "";
    await this.#interpretar({ texto });
  }

  async #interpretar(captura) {
    this.#fase = "pensando";
    this.#motivo("");
    this.#pintar();
    this.#peticion?.abort();
    const peticion = new AbortController();
    this.#peticion = peticion;
    let respuesta;
    try {
      await this.#armador.cargarRutinas();
      respuesta = await this.#cliente.interpretar({ ...captura, idVehiculo: contexto.actual(), signal: peticion.signal });
    } catch (error) {
      if (this.#peticion !== peticion) return;          // ya la reemplazó otra orden
      this.#peticion = null;
      this.#fase = "listo";
      this.#pintar();
      if (error?.tipo !== "cancelado") this.#motivo(error.message, "error");
      return;
    }
    if (this.#peticion !== peticion) return;
    this.#peticion = null;
    // Con texto se muestra lo que dijo/escribió la persona (sin el «carrito» que se agrega por dentro)
    const oido = String(captura.texto ?? respuesta.transcripcion ?? "").trim();
    if (oido) this.#oido(oido);
    this.#el.ddIa.textContent = respuesta.latencia_ms ? `${respuesta.proveedor || "IA"} · ${(respuesta.latencia_ms / 1000).toFixed(1)} s` : "Respondió";

    const resultado = this.#armador.armar(respuesta, (nombre) => this.#adaptador.tiene(nombre));
    if (!resultado.ok) {
      this.#fase = "listo";
      this.#pintar();
      this.#motivo(`No se mueve: ${resultado.motivo}`, "aviso");
      return;
    }
    const { plan } = resultado;
    // «Alto» por voz no espera confirmación
    if (plan.tipo === "detener") {
      this.#fase = "listo";
      this.#pintar();
      await this.#detener("voz");
      return;
    }
    this.#proponer(plan, oido);
  }

  // =================================================================
  // Propuesta → confirmar
  // =================================================================
  #proponer(plan, oido) {
    this.#propuesta = { plan, oido };
    this.#fase = "propuesta";
    this.#el.propTitulo.textContent = plan.titulo;
    this.#el.propPasos.textContent = plan.descripcion;
    this.#el.propOido.textContent = oido ? `Escuché: «${oido}»` : "";
    clearTimeout(this.#caduca);
    this.#caduca = setTimeout(() => {
      if (this.#fase !== "propuesta") return;
      this.#descartarPropuesta();
      this.#motivo("La propuesta caducó sin confirmar. Vuelve a decir la orden.", "aviso");
    }, CONFIG_VOZ.PROPUESTA_CADUCA_MS);
    this.#pintar();
    this.#el.btnConfirmar.focus();
  }

  #descartarPropuesta() {
    clearTimeout(this.#caduca);
    this.#propuesta = null;
    if (this.#fase === "propuesta") this.#fase = "listo";
    this.#pintar();
  }

  async #confirmar() {
    const propuesta = this.#propuesta;
    if (!propuesta || !this.#listo()) return;
    clearTimeout(this.#caduca);
    this.#propuesta = null;
    this.#fase = "moviendo";
    this.#motivo("");
    this.#pintar();
    this.#el.ddComando.textContent = propuesta.plan.titulo;
    const r = await this.#ejecutor.ejecutar(propuesta.plan, (i, total, paso) => {
      this.#el.progreso.textContent = total > 1
        ? `Paso ${i + 1} de ${total}: ${Dom.nombreLegible(paso.comando)}`
        : `${Dom.nombreLegible(paso.comando)}…`;
    });
    this.#el.progreso.textContent = "";
    this.#fase = "listo";
    this.#pintar();
    if (r.ok) this.#motivo(`Listo: «${propuesta.plan.titulo}».`, "ok");
    else if (r.motivo === "DETENER") this.#motivo("Detenido.", "aviso");
    else this.#motivo(`Se cortó: ${r.motivo}`, "aviso");
  }

  async #detener(motivo = "botón DETENER") {
    this.#oyente.cancelar();
    this.#peticion?.abort();
    this.#peticion = null;
    this.#descartarPropuesta();
    this.#ejecutor.cancelar("DETENER");
    this.#fase = "listo";
    this.#pintar();
    this.#el.ddComando.textContent = `Detener (${motivo})`;
    try {
      await this.#adaptador.enviar(CONFIG_VOZ.DETENER);
      this.#motivo("Detenido.", "aviso");
    } catch (error) {
      this.#motivo(`Detener: ${error?.message || error}`, "error");
    }
  }

  #guardarGiro(evento) {
    evento.preventDefault();
    const ok = Calibracion.fijar(this.#el.giro90.value);
    this.#el.giro90.value = String(Calibracion.giro90());
    this.#motivo(ok
      ? `Guardado: girar 90° tarda ${Calibracion.giro90()} ms.`
      : `Escribe un tiempo entre ${CONFIG_VOZ.GIRO_90_MS_MIN} y ${CONFIG_VOZ.GIRO_90_MS_MAX} ms.`, ok ? "ok" : "aviso");
  }

  // =================================================================
  // Pintado
  // =================================================================
  #listo() {
    if (!this.#adaptador.disponible()) {
      this.#motivo("El carrito todavía no está listo (catálogo sin cargar o unidad de solo monitoreo).", "aviso");
      return false;
    }
    return true;
  }

  #pintarDisponible() {
    if (!this.#el.dialogo?.open) return;
    const libre = this.#adaptador.disponible();
    this.#el.btnMic.disabled = !libre || ["pensando", "moviendo"].includes(this.#fase) || !Oyente.modo();
    this.#el.btnEnviar.disabled = !libre || ["pensando", "moviendo"].includes(this.#fase);
  }

  #pintar() {
    const f = this.#fase;
    const textos = {
      listo: ["LISTO", "Listo: toca el micrófono y di la orden"],
      escuchando: ["ESCUCHANDO", "Escuchando… toca otra vez para terminar"],
      pensando: ["PENSANDO", "La IA está pensando…"],
      propuesta: ["PROPUESTA", "Revisa la propuesta y confirma"],
      moviendo: ["MOVIENDO", "Moviendo el carrito"],
    };
    const [estado, texto] = textos[f];
    this.#el.ddModo.textContent = texto;
    this.#el.ddModo.dataset.estado = estado;
    this.#el.btnMic.dataset.estado = f;
    this.#el.btnMic.setAttribute("aria-pressed", String(f === "escuchando"));
    this.#el.micTexto.textContent = f === "escuchando" ? "Terminar" : f === "pensando" ? "Pensando…" : "Hablar";
    this.#el.propuesta.hidden = f !== "propuesta";
    this.#pintarDisponible();
  }

  #oido(texto) {
    this.#el.oido.textContent = texto || "…";
  }

  #motivo(texto, tono = "aviso") {
    this.#el.motivo.textContent = texto;
    this.#el.motivo.dataset.tono = tono;
  }

  // =================================================================
  // DOM
  // =================================================================
  #construir() {
    const boton = (clase, texto, icono) => Dom.crear("button", { clase, atributos: { type: "button" } }, [
      Dom.icono(icono), Dom.crear("span", { texto }),
    ]);
    const dialogo = Dom.crear("dialog", { clase: "gestos-ventana voz-ventana", atributos: { "aria-labelledby": "voz-titulo" } });

    // Cabecera
    const titulo = Dom.crear("h2", { texto: "Control por voz", atributos: { id: "voz-titulo" } });
    const sub = Dom.crear("p", {
      clase: "gestos-sub",
      texto: "Usa tu sesión y el carrito elegido en CONTROL. Di la orden con tus palabras; la IA propone y tú confirmas.",
    });
    const cerrar = boton("gestos-cerrar", "Cerrar", "bi-x-lg");
    const cabeza = Dom.crear("header", { clase: "gestos-cabeza" }, [Dom.crear("div", {}, [titulo, sub]), cerrar]);

    // Micrófono y lo que se oye
    const micTexto = Dom.crear("span", { texto: "Hablar" });
    const btnMic = Dom.crear("button", { clase: "voz-mic", atributos: { type: "button", "aria-pressed": "false", "aria-label": "Micrófono: hablar" } }, [
      Dom.icono("bi-mic-fill"), micTexto,
    ]);
    const oido = Dom.crear("p", { clase: "voz-oido", texto: "…", atributos: { "aria-live": "polite" } });
    const pista = Dom.crear("p", {
      clase: "voz-pista",
      texto: Oyente.modo() === "audio"
        ? "Este navegador graba el audio: di «carrito» y luego la orden (ej. «carrito, avanza»)."
        : Oyente.modo() ? "Solo di la orden (ej. «avanza», «haz un cuadrado»)." : "Este navegador no puede usar el micrófono: escribe la orden.",
    });
    const escenario = Dom.crear("div", { clase: "voz-escenario" }, [btnMic, Dom.crear("div", { clase: "voz-oido-caja" }, [
      Dom.crear("span", { clase: "voz-et", texto: "Lo que escuché" }), oido, pista,
    ])]);

    // Escribir la orden
    const texto = Dom.crear("input", { clase: "form-control voz-texto", atributos: {
      type: "text", maxlength: "160", autocomplete: "off", placeholder: "O escribe la orden: «gira a la izquierda»", "aria-label": "Escribe la orden",
    } });
    const btnEnviar = Dom.crear("button", { clase: "btn-gesto", atributos: { type: "submit" } }, [Dom.icono("bi-send"), Dom.crear("span", { texto: "Enviar" })]);
    const formulario = Dom.crear("form", { clase: "voz-escribir" }, [texto, btnEnviar]);

    // Propuesta de la IA
    const propOido = Dom.crear("p", { clase: "voz-prop-oido" });
    const propTitulo = Dom.crear("p", { clase: "voz-prop-titulo" });
    const propPasos = Dom.crear("p", { clase: "voz-prop-pasos" });
    const btnConfirmar = boton("btn-gesto primario", "Mover el carrito", "bi-check2-circle");
    const btnCancelar = boton("btn-gesto", "Cancelar", "bi-x-circle");
    const propuesta = Dom.crear("section", { clase: "voz-propuesta", atributos: { "aria-label": "Propuesta de la IA" } }, [
      Dom.crear("span", { clase: "voz-et", texto: "La IA propone" }), propTitulo, propPasos, propOido,
      Dom.crear("div", { clase: "voz-prop-botones" }, [btnConfirmar, btnCancelar]),
    ]);
    propuesta.hidden = true;

    const progreso = Dom.crear("p", { clase: "voz-progreso", atributos: { role: "status" } });
    const btnDetener = boton("btn-gesto detener", "DETENER", "bi-stop-fill");
    const controles = Dom.crear("div", { clase: "gestos-controles" }, [btnDetener]);
    const motivo = Dom.crear("p", { clase: "gestos-motivo voz-motivo", atributos: { role: "status" } });

    const izquierda = Dom.crear("div", { clase: "gestos-izq" }, [escenario, formulario, propuesta, progreso, controles, motivo]);

    // Estado, ejemplos y calibración
    const estado = Dom.crear("dl", { clase: "gestos-estado" });
    const fila = (t) => {
      const dd = Dom.crear("dd", { texto: "—" });
      estado.append(Dom.crear("dt", { texto: t }), dd);
      return dd;
    };
    const ddModo = fila("Estado");
    const ddIa = fila("IA");
    const ddComando = fila("Última orden");

    const tabla = Dom.crear("table", { clase: "gestos-leyenda voz-leyenda" });
    for (const [frase, que] of EJEMPLOS) {
      const tr = tabla.insertRow();
      tr.insertCell().textContent = `«${frase}»`;
      tr.insertCell().textContent = que;
    }
    const ayuda = Dom.crear("details", { clase: "tel-ayuda voz-ayuda" }, [
      Dom.crear("summary", { texto: "¿Qué le puedo decir?" }),
      Dom.crear("p", { clase: "gestos-ayuda", texto: "Habla normal. Si pides algo que no está en los botones (un triángulo, un ocho), la IA lo arma con los movimientos del carrito. Esc o DETENER paran todo." }),
      tabla,
    ]);
    ayuda.open = globalThis.matchMedia?.("(pointer: fine) and (min-width: 900px)").matches ?? false;

    const giro90 = Dom.crear("input", { clase: "form-control", atributos: {
      type: "number", min: String(CONFIG_VOZ.GIRO_90_MS_MIN), max: String(CONFIG_VOZ.GIRO_90_MS_MAX), step: "50",
      inputmode: "numeric", "aria-label": "Tiempo para girar 90 grados, en milisegundos",
    } });
    giro90.value = String(Calibracion.giro90());
    const formGiro = Dom.crear("form", { clase: "voz-giro" }, [
      Dom.crear("label", { texto: "Tiempo para girar 90° (ms)" }), giro90,
      Dom.crear("button", { clase: "btn-gesto", atributos: { type: "submit" } }, [Dom.crear("span", { texto: "Guardar" })]),
    ]);
    const ajustes = Dom.crear("details", { clase: "tel-ayuda voz-ajustes" }, [
      Dom.crear("summary", { texto: "Ajustar los giros" }),
      Dom.crear("p", { clase: "gestos-ayuda", texto: "Si «gira 90 grados» se queda corto o se pasa, cambia este tiempo." }),
      formGiro,
    ]);

    const derecha = Dom.crear("div", { clase: "gestos-der" }, [estado, ayuda, ajustes]);
    dialogo.append(cabeza, Dom.crear("div", { clase: "gestos-cuerpo" }, [izquierda, derecha]));
    document.body.append(dialogo);

    this.#el = {
      dialogo, btnMic, micTexto, oido, texto, btnEnviar, propuesta, propOido, propTitulo, propPasos,
      btnConfirmar, progreso, motivo, ddModo, ddIa, ddComando, giro90,
    };

    cerrar.addEventListener("click", () => this.cerrar());
    btnMic.addEventListener("click", () => this.#alternarMicrofono());
    formulario.addEventListener("submit", (e) => this.#enviarTexto(e));
    btnConfirmar.addEventListener("click", () => this.#confirmar());
    btnCancelar.addEventListener("click", () => {
      this.#descartarPropuesta();
      this.#motivo("Cancelado: no se movió nada.", "aviso");
    });
    btnDetener.addEventListener("click", () => this.#detener());
    formGiro.addEventListener("submit", (e) => this.#guardarGiro(e));
    // Esc dentro de la ventana = DETENER (no la cierra)
    dialogo.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.#detener("Esc");
      }
    });
    dialogo.addEventListener("cancel", (e) => e.preventDefault());
  }
}
