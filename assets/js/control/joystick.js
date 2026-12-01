// Joystick circular con Pointer Events (mouse y touch) y teclado.
// Solo avisa cuando cambia la dirección efectiva; nunca por cada píxel.

// Teclas por defecto (joystick de tracción). El segundo joystick usa IJKL.
export const TECLAS_TRACCION = {
  ArrowUp: "arriba", KeyW: "arriba",
  ArrowDown: "abajo", KeyS: "abajo",
  ArrowLeft: "izquierda", KeyA: "izquierda",
  ArrowRight: "derecha", KeyD: "derecha",
};
export const TECLAS_BRAZO = {
  KeyI: "arriba", KeyK: "abajo", KeyJ: "izquierda", KeyL: "derecha",
};

export class Joystick {
  #base;
  #perilla;
  #onDireccion;
  #onDetener;
  #onCambioVisual;
  #zonaMuerta;
  #teclas;
  #habilitado = false;
  #direcciones = new Set();   // direcciones con comando en el catálogo
  #punteroId = null;
  #actual = null;             // dirección visible ahora (null = centro)
  #ultimoEmitido = null;      // última orden enviada: dirección o "detener"
  #teclaActiva = null;

  /**
   * @param {HTMLElement} base       contenedor circular (debe contener .joy-perilla)
   * @param {{
   *   onDireccion: (direccion: "arriba"|"abajo"|"izquierda"|"derecha") => void,
   *   onDetener: (motivo: "centro"|"soltar") => void,
   *   onCambioVisual?: (direccion: string|null) => void,
   *   zonaMuerta?: number,
   *   teclas?: Record<string, string>,
   * }} opciones
   */
  constructor(base, { onDireccion, onDetener, onCambioVisual, zonaMuerta = 0.3, teclas = TECLAS_TRACCION }) {
    this.#base = base;
    this.#perilla = base.querySelector(".joy-perilla");
    this.#onDireccion = onDireccion;
    this.#onDetener = onDetener;
    this.#onCambioVisual = onCambioVisual;
    this.#zonaMuerta = zonaMuerta;
    this.#teclas = teclas;
    this.#escuchar();
  }

  /** Indica qué direcciones existen en el catálogo y si el joystick acepta gestos. */
  configurar({ habilitar, disponibles }) {
    const base = this.#base;
    if (disponibles) this.#direcciones = new Set(disponibles);
    const antes = this.#habilitado;
    this.#habilitado = Boolean(habilitar) && this.#direcciones.size > 0;
    base.setAttribute("aria-disabled", String(!this.#habilitado));
    base.classList.toggle("deshabilitado", !this.#habilitado);
    // Si se deshabilita a medio gesto (por ejemplo, empieza una DEMO), vuelve al centro sin enviar nada
    if (antes && !this.#habilitado && (this.#punteroId !== null || this.#teclaActiva)) {
      if (this.#punteroId !== null && base.hasPointerCapture(this.#punteroId)) base.releasePointerCapture(this.#punteroId);
      this.#punteroId = null;
      this.#teclaActiva = null;
      this.#ultimoEmitido = null;
      this.#actual = null;
      base.dataset.direccion = "centro";
      this.#onCambioVisual?.(null);
      this.#centrar();
    }
  }

  // =================================================================
  // Interno
  // =================================================================
  #moverPerilla(x, y) {
    this.#perilla.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  }

  #centrar() {
    this.#base.classList.remove("arrastrando");
    this.#moverPerilla(0, 0);
  }

  #fijarDireccion(direccion) {
    if (direccion && !this.#direcciones.has(direccion)) direccion = null; // dirección sin comando = centro
    if (direccion === this.#actual) return;
    this.#actual = direccion;
    this.#base.dataset.direccion = direccion ?? "centro";
    this.#onCambioVisual?.(direccion);

    if (direccion) {
      this.#ultimoEmitido = direccion;
      this.#onDireccion(direccion);
    } else if (this.#ultimoEmitido && this.#ultimoEmitido !== "detener") {
      this.#ultimoEmitido = "detener";
      this.#onDetener("centro");
    }
  }

  #calcular(evento) {
    const rect = this.#base.getBoundingClientRect();
    const radio = rect.width / 2;
    let dx = evento.clientX - (rect.left + radio);
    let dy = evento.clientY - (rect.top + radio);
    const distancia = Math.hypot(dx, dy);
    const limite = radio * 0.62;
    if (distancia > limite) {
      dx = (dx / distancia) * limite;
      dy = (dy / distancia) * limite;
    }
    this.#moverPerilla(dx, dy);

    if (distancia < radio * this.#zonaMuerta) return null;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "derecha" : "izquierda";
    return dy > 0 ? "abajo" : "arriba";
  }

  #soltar() {
    this.#punteroId = null;
    this.#teclaActiva = null;
    this.#centrar();
    const habiaOrden = this.#ultimoEmitido && this.#ultimoEmitido !== "detener";
    this.#actual = null;
    this.#base.dataset.direccion = "centro";
    this.#onCambioVisual?.(null);
    if (habiaOrden) {
      this.#ultimoEmitido = "detener";
      this.#onDetener("soltar");
    }
    this.#ultimoEmitido = null;
  }

  #escuchar() {
    const base = this.#base;
    base.addEventListener("pointerdown", (evento) => {
      if (!this.#habilitado || this.#punteroId !== null) return;
      evento.preventDefault();
      this.#punteroId = evento.pointerId;
      base.setPointerCapture(evento.pointerId);
      base.classList.add("arrastrando");
      base.focus({ preventScroll: true });
      this.#fijarDireccion(this.#calcular(evento));
    });

    base.addEventListener("pointermove", (evento) => {
      if (evento.pointerId !== this.#punteroId) return;
      this.#fijarDireccion(this.#calcular(evento));
    });

    const terminar = (evento) => {
      if (evento.pointerId !== this.#punteroId) return;
      this.#soltar();
    };
    base.addEventListener("pointerup", terminar);
    base.addEventListener("pointercancel", terminar);
    base.addEventListener("lostpointercapture", terminar);
    base.addEventListener("contextmenu", (evento) => evento.preventDefault());

    base.addEventListener("keydown", (evento) => {
      if (!this.#habilitado) return;
      const direccion = this.#teclas[evento.code];
      if (!direccion) return;
      evento.preventDefault();
      if (evento.repeat || this.#teclaActiva === evento.code) return;
      this.#teclaActiva = evento.code;
      const desplazamiento = base.getBoundingClientRect().width * 0.3;
      const vector = { arriba: [0, -1], abajo: [0, 1], izquierda: [-1, 0], derecha: [1, 0] }[direccion];
      this.#moverPerilla(vector[0] * desplazamiento, vector[1] * desplazamiento);
      this.#fijarDireccion(direccion);
    });

    base.addEventListener("keyup", (evento) => {
      if (evento.code === this.#teclaActiva) this.#soltar();
    });

    base.addEventListener("blur", () => {
      if (this.#teclaActiva) this.#soltar();
    });
  }
}
