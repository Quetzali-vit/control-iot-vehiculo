// Mantiene encendida la pantalla del teléfono mientras se maneja con el giroscopio
// (Screen Wake Lock API). Si el navegador no lo permite, no pasa nada: es una ayuda.

export class PantallaActiva {
  #bloqueo = null;

  static disponible() {
    return typeof globalThis.navigator?.wakeLock?.request === "function";
  }

  get activa() {
    return this.#bloqueo !== null && !this.#bloqueo.released;
  }

  async activar() {
    if (!PantallaActiva.disponible() || this.activa) return;
    try {
      this.#bloqueo = await navigator.wakeLock.request("screen");
      this.#bloqueo.addEventListener?.("release", () => { this.#bloqueo = null; });
    } catch {
      this.#bloqueo = null; // sin permiso o pestaña oculta: la pantalla se apaga como siempre
    }
  }

  async liberar() {
    const bloqueo = this.#bloqueo;
    this.#bloqueo = null;
    try {
      await bloqueo?.release();
    } catch {
      /* ya estaba liberado */
    }
  }
}
