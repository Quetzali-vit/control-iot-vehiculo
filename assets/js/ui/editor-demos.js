// Editor de DEMO (4.3).
//
// Trabaja sobre la unidad seleccionada. Muestra las demos de fábrica y las
// propias (la API nunca devuelve las privadas de otra persona). Se edita un
// BORRADOR local: agregar, quitar, reordenar y cambiar comando, duración y
// pausa; «Guardar» lo persiste en Amazon RDS a través de la API y «Cancelar»
// lo descarta. El servidor vuelve a validar todo (dueño, comandos de ESA unidad
// y límites), así que el editor solo evita errores obvios.
import { CONFIG } from "../config.js";
import { contexto } from "../estado/contexto.js";
import { sesion } from "../estado/sesion.js";
import { Dom } from "../utils/dom.js";
import { Errores } from "../utils/errores.js";

export class EditorDemos {
  /** ¿Puede esta sesión modificar esa demo? (el servidor lo vuelve a decidir)
   *  Admin: cualquier demo de los carritos que gestiona (fábrica o del cliente).
   *  Comprador: solo sus demos privadas. Invitado: ninguna. */
  static editable(demo) {
    if (!demo || sesion.esInvitado()) return false;
    return sesion.esAdmin() ? true : demo.tipo === "PRIVADA";
  }

  #contenedor;
  #servicios;
  #store;
  #controlDemo;
  #avisar;
  #alCambiar;
  #demos;
  #comandos;
  #seleccion;
  #originales;
  #borrador;
  #cargando;
  #unidadCargada;
  #raiz;

  constructor({ contenedor, servicios, store, controlDemo, avisar, alCambiar }) {
    this.#contenedor = contenedor;
    this.#servicios = servicios;
    this.#store = store;
    this.#controlDemo = controlDemo;
    this.#avisar = avisar;
    this.#alCambiar = alCambiar;
    this.#demos = [];
    this.#comandos = [];
    this.#seleccion = null;      // demo abierta
    this.#originales = [];       // pasos guardados en RDS
    this.#borrador = [];         // pasos en edición: {id_comando, duracion_ms, pausa_ms}
    this.#cargando = false;
    this.#unidadCargada = null;

    this.#raiz = Dom.crear("div", { clase: "editor" });
    this.#contenedor.replaceChildren(this.#raiz);
  }

  /** ¿El borrador difiere de lo guardado en RDS? */
  #cambiado() {
    return JSON.stringify(this.#borrador) !== JSON.stringify(
      this.#originales.map((p) => ({ id_comando: p.id_comando, duracion_ms: p.duracion_ms, pausa_ms: p.pausa_ms })));
  }

  // =================================================================
  async refrescar() {
    const id = contexto.actual();
    this.#cargando = true;
    this.pintar();
    try {
      [this.#demos, this.#comandos] = await Promise.all([this.#servicios.demos(id), this.#servicios.comandos(id)]);
      this.#comandos = this.#comandos.filter((c) => c.activo !== false);
      this.#unidadCargada = id;
      if (this.#seleccion) {
        const sigue = this.#demos.find((d) => d.id_demo === this.#seleccion.id_demo);
        if (sigue) await this.#abrir(sigue, { silencioso: true });
        else this.#cerrar();
      }
    } catch (error) {
      this.#demos = [];
      this.#avisar(`Demos: ${Errores.mensaje(error)}`, "error");
    } finally {
      this.#cargando = false;
      this.pintar();
    }
  }

  async #abrir(demo, { silencioso = false } = {}) {
    this.#seleccion = demo;
    try {
      this.#originales = await this.#servicios.pasosDemo(this.#unidadCargada, demo.id_demo);
      this.#borrador = this.#originales.map((p) => ({ id_comando: p.id_comando, duracion_ms: p.duracion_ms, pausa_ms: p.pausa_ms }));
    } catch (error) {
      this.#originales = [];
      this.#borrador = [];
      if (!silencioso) this.#avisar(`No se pudieron leer los pasos: ${Errores.mensaje(error)}`, "error");
    }
    this.pintar();
  }

  #cerrar() {
    this.#seleccion = null;
    this.#originales = [];
    this.#borrador = [];
    this.pintar();
  }

  // =================================================================
  async #crearDemo(nombre, descripcion) {
    try {
      const { id_demo } = await this.#servicios.crearDemo(contexto.actual(), nombre, descripcion);
      this.#avisar(`DEMO «${nombre}» creada. Agrega sus pasos.`, "ok");
      await this.refrescar();
      const nueva = this.#demos.find((d) => d.id_demo === id_demo);
      if (nueva) await this.#abrir(nueva);
      this.#alCambiar?.();
    } catch (error) {
      this.#avisar(`Crear DEMO: ${Errores.mensaje(error)}`, "error");
    }
  }

  async #guardar() {
    if (!this.#seleccion) return;
    const problema = this.#validar();
    if (problema) {
      this.#avisar(problema, "aviso");
      return;
    }
    const id = this.#unidadCargada;
    const idDemo = this.#seleccion.id_demo;
    try {
      // Se reemplaza la secuencia completa: primero se quitan los pasos guardados
      // y luego se insertan los del this.#borrador en orden 1..N.
      for (const paso of this.#originales) await this.#servicios.eliminarPaso(id, idDemo, paso.id_demo_movimiento);
      for (const [i, paso] of this.#borrador.entries()) {
        await this.#servicios.agregarPaso(id, idDemo, { ...paso, orden: i + 1 });
      }
      this.#avisar(`DEMO «${this.#seleccion.nombre}» guardada en Amazon RDS (${this.#borrador.length} pasos).`, "ok");
      await this.refrescar(); // vuelve a leer la lista (con su conteo de pasos) y reabre la demo
      this.#alCambiar?.();
    } catch (error) {
      this.#avisar(`Guardar DEMO: ${Errores.mensaje(error)}. Se recargó lo que quedó guardado.`, "error");
      await this.#abrir(this.#seleccion, { silencioso: true });
    }
  }

  async #eliminarDemo() {
    if (!this.#seleccion) return;
    if (!window.confirm(`¿Eliminar la DEMO «${this.#seleccion.nombre}» y sus pasos? No se puede deshacer.`)) return;
    try {
      await this.#servicios.eliminarDemo(this.#unidadCargada, this.#seleccion.id_demo);
      this.#avisar(`DEMO «${this.#seleccion.nombre}» eliminada.`, "ok");
      this.#cerrar();
      await this.refrescar();
      this.#alCambiar?.();
    } catch (error) {
      this.#avisar(`Eliminar DEMO: ${Errores.mensaje(error)}`, "error");
    }
  }

  #validar() {
    if (this.#borrador.length === 0) return "Agrega al menos un paso antes de guardar.";
    if (this.#borrador.length > CONFIG.DEMO_MAX_PASOS) return `Una DEMO admite hasta ${CONFIG.DEMO_MAX_PASOS} pasos.`;
    for (const [i, p] of this.#borrador.entries()) {
      if (!this.#comandos.some((c) => c.id_comando === p.id_comando)) return `Paso ${i + 1}: elige un comando de esta unidad.`;
      if (!(p.duracion_ms >= CONFIG.DEMO_PASO_MIN_MS && p.duracion_ms <= CONFIG.DEMO_PASO_MAX_MS)) {
        return `Paso ${i + 1}: la duración debe estar entre ${CONFIG.DEMO_PASO_MIN_MS} y ${CONFIG.DEMO_PASO_MAX_MS} ms.`;
      }
      if (!(p.pausa_ms >= 0 && p.pausa_ms <= CONFIG.DEMO_PAUSA_MAX_MS)) {
        return `Paso ${i + 1}: la pausa debe estar entre 0 y ${CONFIG.DEMO_PAUSA_MAX_MS} ms.`;
      }
    }
    return "";
  }

  // =================================================================
  // Vista
  // =================================================================
  pintar() {
    const partes = [];

    // ----- Encabezado y creación -----
    const titulo = Dom.crear("div", { clase: "editor-cabeza" }, [
      Dom.crear("h3", { texto: "Demos de la unidad" }),
      Dom.crear("button", { clase: "btn-sec", atributos: { type: "button" } }, [Dom.icono("bi-arrow-clockwise"), Dom.crear("span", { texto: "Actualizar" })]),
    ]);
    titulo.querySelector("button").addEventListener("click", () => this.refrescar());
    partes.push(titulo);

    if (!sesion.esInvitado()) {
      const nombre = Dom.crear("input", { clase: "form-control", atributos: { placeholder: "Nombre de la nueva demo", maxlength: "80", "aria-label": "Nombre de la nueva demo" } });
      const desc = Dom.crear("input", { clase: "form-control", atributos: { placeholder: "Descripción (opcional)", maxlength: "255", "aria-label": "Descripción" } });
      const crearBtn = Dom.crear("button", { clase: "btn-prim", atributos: { type: "submit" } }, [Dom.icono("bi-plus-lg"), Dom.crear("span", { texto: "Nueva demo" })]);
      const form = Dom.crear("form", { clase: "editor-nueva" }, [nombre, desc, crearBtn]);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!nombre.value.trim()) {
          nombre.focus();
          return;
        }
        this.#crearDemo(nombre.value.trim(), desc.value.trim());
      });
      partes.push(form);
      partes.push(Dom.crear("p", { clase: "nota-suave", texto: sesion.esAdmin()
        ? "En un carrito libre la demo es de fábrica (la ven todos); en uno vendido es privada del cliente."
        : "Las demos que crees son privadas: solo tú las ves y las editas. Las de fábrica puedes ejecutarlas, no modificarlas." }));
    }

    // ----- Lista de this.#demos -----
    if (this.#cargando && this.#demos.length === 0) {
      partes.push(Dom.crear("p", { clase: "vacio", texto: "Cargando demos…" }));
    } else if (this.#demos.length === 0) {
      partes.push(Dom.crear("p", { clase: "vacio", texto: "Esta unidad todavía no tiene demos." }));
    } else {
      const lista = Dom.crear("ul", { clase: "demo-lista" }, this.#demos.map((d) => {
        const boton = Dom.crear("button", { clase: "demo-item", atributos: { type: "button", "aria-pressed": String(this.#seleccion?.id_demo === d.id_demo) } }, [
          Dom.crear("span", { clase: "demo-item-nombre", texto: d.nombre }),
          Dom.crear("span", { clase: `insignia insignia-${(d.tipo || "FABRICA").toLowerCase()}`, texto: d.tipo === "PRIVADA" ? "Privada" : "Fábrica" }),
          Dom.crear("span", { clase: "demo-item-pasos", texto: `${d.total_movimientos ?? "?"} pasos` }),
        ]);
        boton.addEventListener("click", () => this.#abrir(d));
        return Dom.crear("li", {}, [boton]);
      }));
      partes.push(lista);
    }

    // ----- Demo abierta -----
    if (this.#seleccion) partes.push(this.#pintarSeleccion());

    this.#raiz.replaceChildren(...partes);
  }

  #pintarSeleccion() {
    const puede = EditorDemos.editable(this.#seleccion);
    const total = this.#borrador.reduce((s, p) => s + (Number(p.duracion_ms) || 0) + (Number(p.pausa_ms) || 0), 0);

    const filas = this.#borrador.map((p, i) => {
      const comando = Dom.crear("select", { clase: "form-select", atributos: { "aria-label": `Comando del paso ${i + 1}` } },
        this.#comandos.map((c) => Dom.crear("option", { texto: `${Dom.nombreLegible(c.nombre)} (${c.codigo})`, atributos: { value: String(c.id_comando) } })));
      comando.value = String(p.id_comando);
      comando.disabled = !puede;
      comando.addEventListener("change", () => { p.id_comando = Number(comando.value); this.pintar(); });

      const dur = this.#numero(p.duracion_ms, CONFIG.DEMO_PASO_MIN_MS, CONFIG.DEMO_PASO_MAX_MS, `Duración del paso ${i + 1} en ms`, !puede,
        (v) => { p.duracion_ms = v; this.pintar(); });
      const pausa = this.#numero(p.pausa_ms, 0, CONFIG.DEMO_PAUSA_MAX_MS, `Pausa del paso ${i + 1} en ms`, !puede,
        (v) => { p.pausa_ms = v; this.pintar(); });

      const acciones = Dom.crear("div", { clase: "paso-acciones" }, [
        this.#boton("bi-arrow-up", `Subir paso ${i + 1}`, i === 0 || !puede, () => this.#mover(i, -1)),
        this.#boton("bi-arrow-down", `Bajar paso ${i + 1}`, i === this.#borrador.length - 1 || !puede, () => this.#mover(i, 1)),
        this.#boton("bi-x-lg", `Quitar paso ${i + 1}`, !puede, () => { this.#borrador.splice(i, 1); this.pintar(); }, "peligro"),
      ]);
      return Dom.crear("tr", {}, [
        Dom.crear("td", { clase: "mon-num", texto: String(i + 1) }),
        Dom.crear("td", {}, [comando]),
        Dom.crear("td", {}, [dur]),
        Dom.crear("td", {}, [pausa]),
        Dom.crear("td", {}, [acciones]),
      ]);
    });

    const tabla = Dom.crear("div", { clase: "tabla-caja" }, [
      Dom.crear("table", { clase: "tabla" }, [
        Dom.crear("caption", { clase: "visually-hidden", texto: `Pasos de la demo ${this.#seleccion.nombre}` }),
        Dom.crear("thead", {}, [Dom.crear("tr", {}, [
          Dom.crear("th", { texto: "#", atributos: { scope: "col" } }),
          Dom.crear("th", { texto: "Comando", atributos: { scope: "col" } }),
          Dom.crear("th", { texto: "Duración (ms)", atributos: { scope: "col" } }),
          Dom.crear("th", { texto: "Pausa (ms)", atributos: { scope: "col" } }),
          Dom.crear("th", { texto: "Orden", atributos: { scope: "col" } }),
        ])]),
        Dom.crear("tbody", {}, filas),
      ]),
      ...(this.#borrador.length === 0 ? [Dom.crear("p", { clase: "vacio", texto: "Sin pasos todavía." })] : []),
    ]);

    const agregar = Dom.crear("button", { clase: "btn-sec", atributos: { type: "button" } }, [Dom.icono("bi-plus-lg"), Dom.crear("span", { texto: "Agregar paso" })]);
    agregar.disabled = !puede || this.#borrador.length >= CONFIG.DEMO_MAX_PASOS || this.#comandos.length === 0;
    agregar.addEventListener("click", () => {
      const base = this.#comandos.find((c) => c.nombre === "AVANZAR") || this.#comandos[0];
      this.#borrador.push({ id_comando: base.id_comando, duracion_ms: 1000, pausa_ms: 200 });
      this.pintar();
    });

    const guardarBtn = Dom.crear("button", { clase: "btn-prim", atributos: { type: "button" } }, [Dom.icono("bi-cloud-check"), Dom.crear("span", { texto: "Guardar" })]);
    guardarBtn.disabled = !puede || !this.#cambiado();
    guardarBtn.addEventListener("click", () => this.#guardar());

    const cancelarBtn = Dom.crear("button", { clase: "btn-sec", atributos: { type: "button" } }, [Dom.icono("bi-arrow-counterclockwise"), Dom.crear("span", { texto: "Cancelar cambios" })]);
    cancelarBtn.disabled = !this.#cambiado();
    cancelarBtn.addEventListener("click", () => this.#abrir(this.#seleccion));

    const ejecutar = Dom.crear("button", { clase: "btn-prim btn-ejecutar", atributos: { type: "button" } }, [Dom.icono("bi-play-fill"), Dom.crear("span", { texto: "Ejecutar en CONTROL" })]);
    ejecutar.disabled = this.#cambiado() || this.#borrador.length === 0 || Boolean(this.#store.get().demoActiva) || sesion.esInvitado();
    ejecutar.addEventListener("click", () => this.#controlDemo.iniciar(this.#seleccion.id_demo));

    const eliminar = Dom.crear("button", { clase: "btn-sec peligro", atributos: { type: "button" } }, [Dom.icono("bi-trash"), Dom.crear("span", { texto: "Eliminar demo" })]);
    eliminar.hidden = !puede;
    eliminar.addEventListener("click", () => this.#eliminarDemo());

    return Dom.crear("section", { clase: "editor-demo", atributos: { "aria-label": `Demo ${this.#seleccion.nombre}` } }, [
      Dom.crear("div", { clase: "editor-demo-cabeza" }, [
        Dom.crear("h4", { texto: this.#seleccion.nombre }),
        Dom.crear("span", { clase: `insignia insignia-${(this.#seleccion.tipo || "FABRICA").toLowerCase()}`, texto: this.#seleccion.tipo === "PRIVADA" ? "Privada" : "Fábrica" }),
      ]),
      ...(this.#seleccion.descripcion ? [Dom.crear("p", { clase: "nota-suave", texto: this.#seleccion.descripcion })] : []),
      ...(!puede ? [Dom.crear("p", { clase: "nota-suave", texto: "Es una demo de fábrica: puedes ejecutarla, pero no modificarla." })] : []),
      tabla,
      Dom.crear("p", { clase: "editor-total" }, [
        Dom.icono("bi-stopwatch"),
        Dom.crear("span", { texto: `Duración total: ${(total / 1000).toFixed(1)} s · ${this.#borrador.length} paso(s)` }),
        ...(this.#cambiado() ? [Dom.crear("strong", { clase: "sin-guardar", texto: " · Cambios sin guardar" })] : []),
      ]),
      Dom.crear("div", { clase: "editor-botones" }, [agregar, cancelarBtn, guardarBtn, ejecutar, eliminar]),
    ]);
  }

  #mover(i, delta) {
    const j = i + delta;
    if (j < 0 || j >= this.#borrador.length) return;
    [this.#borrador[i], this.#borrador[j]] = [this.#borrador[j], this.#borrador[i]];
    this.pintar();
  }

  #numero(valor, min, max, etiqueta, deshabilitado, alCambiarValor) {
    const entrada = Dom.crear("input", { clase: "form-control", atributos: {
      type: "number", inputmode: "numeric", min: String(min), max: String(max), step: "100", "aria-label": etiqueta,
    } });
    entrada.value = String(valor);
    entrada.disabled = deshabilitado;
    entrada.addEventListener("change", () => {
      const v = Number.parseInt(entrada.value, 10);
      alCambiarValor(Number.isFinite(v) ? Math.min(Math.max(v, min), max) : min);
    });
    return entrada;
  }

  #boton(nombreIcono, etiqueta, deshabilitado, accion, extra = "") {
    const b = Dom.crear("button", { clase: `btn-icono ${extra}`, atributos: { type: "button", "aria-label": etiqueta, title: etiqueta } }, [Dom.icono(nombreIcono)]);
    b.disabled = deshabilitado;
    b.addEventListener("click", accion);
    return b;
  }
}
