// Control por GESTOS dentro de CONTROL (integración de la práctica 5.1).
//
// · Usa la sesión, el vehículo y el catálogo que ya tiene CONTROL: no pide login.
// · Los comandos salen por el MISMO coordinador que usa el joystick
//   (POST /vehiculos/{id}/movimientos), así quedan en el registro de acciones,
//   se correlacionan con el WebSocket y respetan DETENER prioritario.
// · Fuente exclusiva: la ventana tapa el joystick mientras está abierta; al
//   cerrarla se pide DETENER si había algo en marcha.
// · La imagen se procesa solo en el navegador: no se graba ni se envía.

import { CONFIG, UMBRALES } from "./config.js";
import { Camara } from "./camera.js";
import { DetectorManos } from "./hand-tracker.js";
import { MotorGestos } from "./gesture-engine.js";
import { ControladorComandos, ESTADOS } from "./command-controller.js";
import { Leyenda } from "./leyenda.js";

const CLAVE_CALIBRACION = "control-iot:cv-calibracion-v2"; // v2: lateralidad por posición
const COLOR = { Izquierda: "#38bdf8", Derecha: "#f472b6" };
const NOMBRE_ESTADO = {
  DESARMADO: "Apagado", LOCAL: "Simulación (no envía)", ARMADO: "Enviando al carrito",
  ENVIANDO: "Enviando al carrito", ERROR: "Error: vuelve a habilitar el envío",
};

/**
 * Adaptador: el controlador de gestos pide «enviar(AVANZAR)» y esto lo manda
 * por el coordinador de CONTROL. No duplica contratos ni clientes REST.
 */
export class AdaptadorCoordinador {
  constructor(coordinador, store) {
    this.coordinador = coordinador;
    this.store = store;
  }

  disponible() {
    const s = this.store.get();
    return s.catalogoListo && !s.soloMonitoreo;
  }

  tiene(nombre) {
    return Boolean(this.coordinador.porNombre(nombre));
  }

  async enviar(nombre) {
    const r = nombre === "DETENER"
      ? await this.coordinador.detener("gestos")
      : await this.coordinador.solicitarPorNombre(nombre, "gestos");
    if (r.ok) return { status: 201, comando: nombre };
    // Reemplazado o superado por un DETENER: no es un error del envío
    if (["superado", "descartado", "reemplazado", "duplicado", "ya_detenido"].includes(r.motivo)) {
      return { status: null, comando: nombre, nota: r.motivo };
    }
    const textos = { demo: "Hay una DEMO en curso", sin_comando: `${nombre} no está en el catálogo`, sin_clave: "Sin sesión" };
    throw r.error || new Error(textos[r.motivo] || r.motivo || "No se pudo enviar");
  }
}

/** Avisa si la imagen está casi negra o no aparecen manos. */
class DiagnosticoEscena {
  constructor(video) {
    this.video = video;
    this.sinManosDesde = null;
    this.ultimaMedicion = -Infinity;
    this.brillo = null;
    this.muestra = document.createElement("canvas");
    this.muestra.width = 32;
    this.muestra.height = 24;
    this.ctx = this.muestra.getContext("2d", { willReadFrequently: true });
  }

  revisar(numManos, t) {
    if (numManos > 0) {
      this.sinManosDesde = null;
      return "";
    }
    if (this.sinManosDesde === null) this.sinManosDesde = t;
    if (t - this.sinManosDesde < CONFIG.AVISO_SIN_MANOS_MS) return "";
    if (t - this.ultimaMedicion > 1500) {
      this.ultimaMedicion = t;
      try {
        this.ctx.drawImage(this.video, 0, 0, 32, 24);
        const { data } = this.ctx.getImageData(0, 0, 32, 24);
        let suma = 0;
        for (let i = 0; i < data.length; i += 4) suma += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        this.brillo = Math.round(suma / (data.length / 4));
      } catch {
        this.brillo = null;
      }
    }
    if (this.brillo !== null && this.brillo < CONFIG.BRILLO_MINIMO) {
      return `Imagen casi negra (brillo ${this.brillo}/255): abre la tapa de la cámara o pulsa su tecla (F8 en muchas Lenovo).`;
    }
    return "No se detectan manos: muestra la palma a la cámara, a 40–70 cm y con buena luz.";
  }
}

export class PanelGestos {
  /**
   * @param {{coordinador: object, store: object, avisar: Function}} deps
   */
  constructor({ coordinador, store, avisar }) {
    this.store = store;
    this.avisar = avisar;
    this.adaptador = new AdaptadorCoordinador(coordinador, store);
    this.camara = null;
    this.detector = new DetectorManos({ config: CONFIG });
    this.controlador = new ControladorComandos({
      adaptador: this.adaptador, config: CONFIG, alEvento: (e) => this.alEventoControl(e),
    });
    this.calibracion = PanelGestos.cargarCalibracion();
    this.detector.invertirLado = this.calibracion.invertirLado ?? CONFIG.INVERTIR_LATERALIDAD;
    this.previos = { Izquierda: null, Derecha: null };
    this.calibrando = null;
    this.rafId = null;
    this.ultimaDecision = "";

    this.construir();
    this.camara = new Camara(this.el.video);
    this.escena = new DiagnosticoEscena(this.el.video);
    this.vigilarCanales();
  }

  // =================================================================
  // DOM de la ventana (sin innerHTML con datos)
  // =================================================================
  construir() {
    const crear = (tag, clase, texto) => {
      const e = document.createElement(tag);
      if (clase) e.className = clase;
      if (texto !== undefined) e.textContent = texto;
      return e;
    };
    const boton = (clase, texto, icono) => {
      const b = crear("button", clase);
      b.type = "button";
      if (icono) {
        const i = crear("i", `bi ${icono}`);
        i.setAttribute("aria-hidden", "true");
        b.append(i);
      }
      b.append(crear("span", "", texto));
      return b;
    };

    const dialogo = crear("dialog", "gestos-ventana");
    dialogo.setAttribute("aria-labelledby", "gestos-titulo");

    const cabeza = crear("header", "gestos-cabeza");
    const titulo = crear("h2", "", "Control por gestos");
    titulo.id = "gestos-titulo";
    const sub = crear("p", "gestos-sub", "Usa tu sesión y el carrito elegido en CONTROL. La imagen no sale de tu navegador.");
    const cerrar = boton("gestos-cerrar", "Cerrar", "bi-x-lg");
    cabeza.append(crear("div", "", ""), cerrar);
    cabeza.firstChild.append(titulo, sub);

    const escenario = crear("div", "gestos-escenario espejo");
    const video = crear("video");
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("aria-label", "Vista de la cámara");
    const lienzo = crear("canvas");
    lienzo.setAttribute("aria-hidden", "true");
    const vacio = crear("p", "gestos-vacio", "Pulsa «Iniciar cámara».");
    const aviso = crear("p", "gestos-aviso");
    aviso.setAttribute("role", "status");
    aviso.hidden = true;
    escenario.append(video, lienzo, vacio, aviso);

    const btnCamara = boton("btn-gesto primario", "Iniciar cámara", "bi-camera-video");
    const btnCalibrar = boton("btn-gesto", "Calibrar", "bi-bullseye");
    const etiquetaEnvio = crear("label", "gestos-envio");
    const swEnvio = crear("input", "form-check-input");
    swEnvio.type = "checkbox";
    swEnvio.setAttribute("role", "switch");
    etiquetaEnvio.append(swEnvio, crear("span", "", "Mover el carrito"));
    const btnDetener = boton("btn-gesto detener", "DETENER", "bi-stop-fill");
    const controles = crear("div", "gestos-controles");
    controles.append(btnCamara, btnCalibrar, etiquetaEnvio, btnDetener);
    const motivo = crear("p", "gestos-motivo");
    motivo.setAttribute("role", "status");

    const izquierda = crear("div", "gestos-izq");
    izquierda.append(escenario, controles, motivo);

    const estado = crear("dl", "gestos-estado");
    const fila = (titulo_) => {
      estado.append(crear("dt", "", titulo_));
      const dd = crear("dd", "", "—");
      estado.append(dd);
      return dd;
    };
    const ddControl = fila("Modo");
    const ddIzq = fila("Mano izquierda");
    const ddDer = fila("Mano derecha");
    const ddDecision = fila("Decisión");
    const ddComando = fila("Último comando");

    const tabla = crear("table", "gestos-leyenda");
    for (const f of Leyenda.FILAS) {
      const tr = tabla.insertRow();
      const c1 = tr.insertCell();
      c1.append(Leyenda.dibujarEjemplo(f));
      const c2 = tr.insertCell();
      c2.append(crear("strong", `mano-${f.mano}`, f.texto), crear("span", "d-block", f.gesto));
      tr.insertCell().textContent = f.comando;
    }
    const ayuda = crear("p", "gestos-ayuda",
      "Para empezar o reanudar: ambos puños. Mantén cada gesto quieto medio segundo. Esc o DETENER paran el carrito.");

    const derecha = crear("div", "gestos-der");
    derecha.append(estado, ayuda, tabla);

    const cuerpo = crear("div", "gestos-cuerpo");
    cuerpo.append(izquierda, derecha);
    dialogo.append(cabeza, cuerpo);
    document.body.append(dialogo);

    this.el = {
      dialogo, video, lienzo, vacio, aviso, escenario, btnCamara, btnCalibrar, swEnvio, btnDetener, motivo,
      ddControl, ddIzq, ddDer, ddDecision, ddComando,
    };
    this.ctx = lienzo.getContext("2d");

    cerrar.addEventListener("click", () => this.cerrar());
    btnCamara.addEventListener("click", () => this.encenderCamara());
    btnCalibrar.addEventListener("click", () => this.calibrar());
    swEnvio.addEventListener("change", () => this.alternarEnvio(swEnvio.checked));
    btnDetener.addEventListener("click", () => this.controlador.detener("botón DETENER"));
    // Esc dentro de la ventana = DETENER (no cierra la ventana ni duplica el DETENER global)
    dialogo.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.controlador.detener("tecla Esc");
      }
    });
    dialogo.addEventListener("cancel", (e) => e.preventDefault());
    this.pintarModo();
  }

  // =================================================================
  // Abrir / cerrar
  // =================================================================
  abrir() {
    if (!this.el.dialogo.open) this.el.dialogo.showModal();
    this.pintarModo();
  }

  async cerrar() {
    await this.apagarCamara("ventana de gestos cerrada");
    this.el.dialogo.close();
  }

  // =================================================================
  // Cámara y ciclo
  // =================================================================
  async encenderCamara() {
    const { btnCamara } = this.el;
    btnCamara.disabled = true;
    try {
      if (!this.detector.listo) {
        this.mostrarMotivo("Cargando el modelo de manos (la primera vez tarda unos segundos)…");
        await this.detector.inicializar();
      }
      const { ancho, alto } = await this.camara.iniciar();
      this.el.lienzo.width = ancho;
      this.el.lienzo.height = alto;
      this.el.escenario.classList.add("activa");
      this.mostrarMotivo(this.calibracion.fecha ? "" : "Calibra tus manos antes de mover el carrito.");
      this.controlador.iniciar();
      this.ciclo();
    } catch (error) {
      this.mostrarMotivo(error.message || String(error));
      this.camara.cerrar();
      btnCamara.disabled = false;
    }
    this.pintarModo();
  }

  async apagarCamara(motivo) {
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.calibrando = null;
    await this.controlador.apagar(motivo);
    this.camara.cerrar();
    this.ctx.clearRect(0, 0, this.el.lienzo.width, this.el.lienzo.height);
    this.el.escenario.classList.remove("activa");
    this.el.btnCamara.disabled = false;
    this.aviso("");
    this.pintarModo();
  }

  ciclo() {
    const paso = () => {
      this.rafId = requestAnimationFrame(paso);
      const t = performance.now();
      let r = null;
      try {
        r = this.detector.detectar(this.el.video);
      } catch (error) {
        this.mostrarMotivo(`Fallo de detección: ${error.message}`);
        this.apagarCamara("fallo del detector");
        return;
      }
      if (r) this.procesar(r.manos, t);
      else this.controlador.vigilar(t);
    };
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(paso);
  }

  procesar(manos, t) {
    const aspecto = this.el.video.videoWidth / this.el.video.videoHeight || 1;
    if (this.calibrando) {
      this.recolectar(manos, t, aspecto);
      this.dibujar(manos, null);
      return;
    }
    const lectura = MotorGestos.interpretar(manos, {
      umbrales: UMBRALES, calibracion: this.calibracion, previos: this.previos, aspecto,
    });
    // Un gesto cuyo comando no existe en este carrito no ordena nada
    for (const lado of ["Izquierda", "Derecha"]) {
      const g = lectura[lado];
      if (g?.comando && !this.adaptador.tiene(g.comando)) lectura[lado] = { ...g, comando: null, detalle: "no está en el catálogo" };
    }
    this.previos = { Izquierda: lectura.Izquierda?.gesto ?? null, Derecha: lectura.Derecha?.gesto ?? null };
    this.dibujar(manos, lectura);
    this.aviso(this.escena.revisar(manos.length, t));
    this.controlador.actualizar(lectura, t);

    const describir = (g) => (g ? `${g.gesto}${g.comando ? " → " + g.comando : ""}` : "Sin detectar");
    this.el.ddIzq.textContent = describir(lectura.Izquierda);
    this.el.ddDer.textContent = describir(lectura.Derecha);
    const d = this.controlador.decisionEfectiva;
    const texto = d ? `${d.comando || d.tipo} · ${d.motivo}` : "—";
    if (texto !== this.ultimaDecision) {
      this.ultimaDecision = texto;
      this.el.ddDecision.textContent = texto;
    }
  }

  dibujar(manos, lectura) {
    const { ctx } = this;
    const w = this.el.lienzo.width;
    const h = this.el.lienzo.height;
    ctx.clearRect(0, 0, w, h);
    const px = (p) => ({ x: (CONFIG.VISTA_ESPEJO ? 1 - p.x : p.x) * w, y: p.y * h });
    const grosor = Math.max(2, w / 320);
    for (const mano of manos) {
      const color = COLOR[mano.lado] || "#fff";
      const pts = mano.landmarks.map(px);
      ctx.strokeStyle = color;
      ctx.lineWidth = grosor;
      ctx.beginPath();
      for (const [a, b] of this.detector.conexiones) {
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
      }
      ctx.stroke();
      for (const [i, p] of pts.entries()) {
        ctx.beginPath();
        ctx.fillStyle = i === 0 || i === 9 ? "#fde047" : "#fff";
        ctx.arc(p.x, p.y, grosor * (i === 0 ? 2.2 : 1.5), 0, Math.PI * 2);
        ctx.fill();
      }
      const g = lectura?.[mano.lado];
      const etiqueta = `${mano.lado}${g ? " · " + (g.comando || g.gesto) : ""}`;
      const fuente = Math.max(14, w / 40);
      ctx.font = `600 ${fuente}px system-ui, sans-serif`;
      const ancho = ctx.measureText(etiqueta).width + 12;
      const x = Math.min(Math.max(pts[0].x - ancho / 2, 4), w - ancho - 4);
      const y = Math.min(pts[0].y + fuente * 1.6, h - 6);
      ctx.fillStyle = "rgba(7,10,18,.85)";
      ctx.fillRect(x, y - fuente, ancho, fuente * 1.35);
      ctx.fillStyle = color;
      ctx.fillText(etiqueta, x + 6, y);
    }
  }

  // =================================================================
  // Calibración (lateralidad + inclinación neutra)
  // =================================================================
  calibrar() {
    if (!this.camara.activa || this.armado()) return;
    this.calibrando = {
      pasos: ["Muestra SOLO tu mano IZQUIERDA abierta, dedos arriba y quieta",
        "Ahora SOLO tu mano DERECHA abierta, dedos arriba y quieta"],
      indice: 0, inicio: performance.now(), muestras: [[], []],
    };
    this.pintarModo();
  }

  recolectar(manos, t, aspecto) {
    const c = this.calibrando;
    const transcurrido = t - c.inicio;
    this.aviso(`${c.pasos[c.indice]} · ${Math.max(0, Math.ceil((3000 - transcurrido) / 1000))} s`);
    if (transcurrido > 1000 && manos.length === 1) {
      const m = MotorGestos.medir(manos[0].landmarks, UMBRALES, aspecto);
      const abierta = m.valida && Object.values(m.dedos).filter((d) => d.estado === "extendido").length >= 3;
      if (abierta) c.muestras[c.indice].push({ crudo: manos[0].ladoCrudo, inclinacion: m.inclinacion });
    }
    if (transcurrido < 3000) return;
    if (c.indice === 0) {
      c.indice = 1;
      c.inicio = t;
      return;
    }
    this.terminarCalibracion();
  }

  terminarCalibracion() {
    const [izq, der] = this.calibrando.muestras;
    this.calibrando = null;
    this.aviso("");
    const mayoria = (l) => (l.filter((m) => m.crudo === "Left").length >= l.length / 2 ? "Left" : "Right");
    const mediana = (l) => l.map((m) => m.inclinacion).sort((a, b) => a - b)[Math.floor(l.length / 2)];
    if (izq.length < 8 || der.length < 8) {
      this.mostrarMotivo("Calibración fallida: pocas muestras con la mano abierta. Repite con buena luz.");
    } else if (mayoria(izq) === mayoria(der)) {
      this.mostrarMotivo("Calibración fallida: muestra una sola mano a la vez.");
    } else {
      this.calibracion = {
        invertirLado: mayoria(izq) !== "Left",
        Izquierda: { inclinacionNeutra: mediana(izq) },
        Derecha: { inclinacionNeutra: mediana(der) },
        fecha: Date.now(),
      };
      this.detector.invertirLado = this.calibracion.invertirLado;
      try {
        localStorage.setItem(CLAVE_CALIBRACION, JSON.stringify(this.calibracion));
      } catch {
        /* sin almacenamiento: dura lo que dure la pestaña */
      }
      this.mostrarMotivo("Calibración lista. Ya puedes activar «Mover el carrito».");
    }
    this.pintarModo();
  }

  static cargarCalibracion() {
    try {
      return JSON.parse(localStorage.getItem(CLAVE_CALIBRACION)) || {};
    } catch {
      return {};
    }
  }

  // =================================================================
  // Envío real: solo con todo listo
  // =================================================================
  armado() {
    return this.controlador.estado === ESTADOS.ARMADO || this.controlador.estado === ESTADOS.ENVIANDO;
  }

  razonesParaNoArmar() {
    const s = this.store.get();
    const r = [];
    if (!this.camara.activa) r.push("enciende la cámara");
    if (!this.calibracion.fecha) r.push("calibra las manos");
    if (s.soloMonitoreo) r.push("esta unidad es de un comprador y no hay soporte autorizado");
    else if (!s.catalogoListo) r.push("el catálogo del carrito no está listo");
    if (s.ws !== "en_linea") r.push("el WebSocket no está en línea");
    if (s.demoActiva) r.push("hay una DEMO en curso");
    return r;
  }

  async alternarEnvio(activar) {
    if (!activar) {
      await this.controlador.desarmar("envío apagado por el usuario");
      this.pintarModo();
      return;
    }
    const razones = this.razonesParaNoArmar();
    if (razones.length) {
      this.mostrarMotivo(`Aún no: ${razones.join(", ")}.`);
      this.el.swEnvio.checked = false;
      return;
    }
    this.controlador.armar();
    this.mostrarMotivo("Listo: haz ambos puños y luego el gesto.");
    this.pintarModo();
  }

  /** Si se cae el WebSocket, empieza una DEMO o se pierde el permiso: se desarma. */
  vigilarCanales() {
    this.store.subscribe((s) => {
      if (!this.armado()) return;
      let motivo = "";
      if (s.ws !== "en_linea") motivo = "WebSocket desconectado";
      else if (s.demoActiva) motivo = "empezó una DEMO";
      else if (s.soloMonitoreo || !s.catalogoListo) motivo = "la unidad dejó de estar disponible";
      if (motivo) {
        this.controlador.bajar(ESTADOS.ERROR, motivo);
        this.mostrarMotivo(`Se detuvo el envío: ${motivo}. Vuelve a activar «Mover el carrito».`);
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.armado()) this.controlador.desarmar("página oculta");
    });
  }

  // =================================================================
  // Eventos del controlador
  // =================================================================
  alEventoControl(e) {
    if (e.tipo === "estado") this.pintarModo();
    if (e.tipo === "solicitud") {
      this.el.ddComando.textContent = `${e.comando}${e.simulada ? " (simulado, no se envía)" : " → enviado"} · ${e.motivo}`;
    }
    if (e.tipo === "error") this.mostrarMotivo(`${e.comando}: ${e.mensaje || e.error?.message || "error"}`);
    if (e.tipo === "info") this.mostrarMotivo(e.mensaje);
  }

  pintarModo() {
    const estado = this.controlador.estado;
    const { ddControl, swEnvio, btnCalibrar, escenario } = this.el;
    ddControl.textContent = NOMBRE_ESTADO[estado] || estado;
    ddControl.dataset.estado = estado;
    swEnvio.checked = this.armado();
    swEnvio.disabled = !this.camara?.activa || Boolean(this.calibrando);
    btnCalibrar.disabled = !this.camara?.activa || Boolean(this.calibrando) || this.armado();
    this.el.vacio.hidden = escenario.classList.contains("activa");
  }

  mostrarMotivo(texto) {
    this.el.motivo.textContent = texto || "";
  }

  aviso(texto) {
    if (this.el.aviso.textContent === (texto || "") && this.el.aviso.hidden === !texto) return;
    this.el.aviso.hidden = !texto;
    this.el.aviso.textContent = texto || "";
  }
}
