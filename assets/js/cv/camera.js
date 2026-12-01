// Cámara: pide permiso explícito, vincula el MediaStream al <video> y libera
// los tracks al cerrar. No graba ni transmite video: todo se queda en el navegador.

export class ErrorCamara extends Error {
  constructor(tipo, mensaje) {
    super(mensaje);
    this.name = "ErrorCamara";
    this.tipo = tipo;
  }
}

export class Camara {
  /** @param {HTMLVideoElement} video */
  constructor(video) {
    this.video = video;
    this.stream = null;
  }

  get activa() {
    return Boolean(this.stream && this.stream.active);
  }

  /** Comprueba contexto seguro (HTTPS o localhost) y soporte de getUserMedia. */
  static compatibilidad() {
    if (!window.isSecureContext) {
      return { ok: false, motivo: "La cámara solo funciona en HTTPS o en localhost (contexto seguro)." };
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      return { ok: false, motivo: "Este navegador no permite usar la cámara (getUserMedia)." };
    }
    return { ok: true, motivo: "" };
  }

  async iniciar() {
    const compat = Camara.compatibilidad();
    if (!compat.ok) throw new ErrorCamara("incompatible", compat.motivo);
    if (this.activa) return this.dimensiones();

    try {
      // Permiso explícito: el navegador muestra su diálogo. Sin audio.
      this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    } catch (error) {
      throw new ErrorCamara(error?.name || "desconocido", Camara.mensajeDeError(error));
    }

    this.video.srcObject = this.stream;
    // Esperar metadatos: hasta entonces videoWidth/videoHeight valen 0
    await new Promise((resolver, rechazar) => {
      if (this.video.readyState >= HTMLMediaElement.HAVE_METADATA) return resolver();
      const limite = setTimeout(() => rechazar(new ErrorCamara("metadatos", "La cámara no entregó imagen a tiempo.")), 8000);
      this.video.addEventListener("loadedmetadata", () => { clearTimeout(limite); resolver(); }, { once: true });
    });
    await this.video.play();
    return this.dimensiones();
  }

  dimensiones() {
    return { ancho: this.video.videoWidth, alto: this.video.videoHeight };
  }

  /** Libera la cámara (el indicador del navegador se apaga). */
  cerrar() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
    }
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
  }

  static mensajeDeError(error) {
    switch (error?.name) {
      case "NotAllowedError":
      case "SecurityError":
        return "Permiso de cámara denegado. Actívalo en el candado de la barra de direcciones.";
      case "NotFoundError":
      case "OverconstrainedError":
        return "No se encontró una cámara disponible.";
      case "NotReadableError":
        return "La cámara está ocupada por otra aplicación.";
      default:
        return `No se pudo abrir la cámara (${error?.name || "error desconocido"}).`;
    }
  }
}
