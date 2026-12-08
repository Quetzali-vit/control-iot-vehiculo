// Escucha UNA orden con el micrófono.
//  · Si el navegador tiene reconocimiento de voz (Chrome, Edge, Safari): devuelve el TEXTO.
//    Así la persona solo dice la orden («avanza») y aquí se le antepone «carrito».
//  · Si no lo tiene (Firefox…): graba el AUDIO (máx. 8 s) y lo transcribe Whisper en el servidor;
//    en ese caso hay que decir «carrito» antes de la orden.

import { CONFIG_VOZ } from "./config.js";

export class ErrorEscucha extends Error {
  /** @param {"permiso"|"sin_microfono"|"silencio"|"red"|"no_soportado"|"cancelado"} tipo */
  constructor(tipo, mensaje) {
    super(mensaje);
    this.name = "ErrorEscucha";
    this.tipo = tipo;
  }
}

export class Oyente {
  #activo = null;   // { detener: () => void, cancelar: () => void }

  static get Reconocedor() {
    return globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
  }

  /** "texto" (reconocimiento del navegador), "audio" (grabación) o null (no se puede escuchar). */
  static modo() {
    if (Oyente.Reconocedor) return "texto";
    if (globalThis.MediaRecorder && navigator.mediaDevices?.getUserMedia) return "audio";
    return null;
  }

  get escuchando() {
    return this.#activo !== null;
  }

  /**
   * @param {{alParcial?: (texto: string) => void, alTiempo?: (ms: number) => void}} [avisos]
   * @returns {Promise<{texto: string} | {audio: {blob: Blob, mime: string, duracionMs: number}}>}
   */
  escuchar(avisos = {}) {
    if (this.#activo) return Promise.reject(new ErrorEscucha("cancelado", "Ya estoy escuchando"));
    const modo = Oyente.modo();
    if (modo === "texto") return this.#reconocer(avisos);
    if (modo === "audio") return this.#grabar(avisos);
    return Promise.reject(new ErrorEscucha("no_soportado", "Este navegador no puede usar el micrófono"));
  }

  /** Termina de escuchar y entrega lo que haya. */
  detener() {
    this.#activo?.detener();
  }

  /** Corta sin entregar nada. */
  cancelar() {
    this.#activo?.cancelar();
  }

  // ----- Reconocimiento del navegador -----
  #reconocer({ alParcial = () => {} }) {
    return new Promise((resolver, rechazar) => {
      const r = new Oyente.Reconocedor();
      r.lang = CONFIG_VOZ.IDIOMA;
      r.interimResults = true;
      r.continuous = false;
      r.maxAlternatives = 1;
      let final = "";
      let parcial = "";
      let cancelado = false;
      let error = null;
      r.onresult = (evento) => {
        parcial = "";
        for (let i = evento.resultIndex; i < evento.results.length; i += 1) {
          const t = evento.results[i][0]?.transcript ?? "";
          if (evento.results[i].isFinal) final += t;
          else parcial += t;
        }
        alParcial((final + " " + parcial).trim());
      };
      r.onerror = (evento) => {
        const tipos = {
          "not-allowed": ["permiso", "Permiso del micrófono denegado"],
          "service-not-allowed": ["permiso", "El navegador no permite el reconocimiento de voz"],
          "audio-capture": ["sin_microfono", "No se encontró un micrófono"],
          "no-speech": ["silencio", "No escuché nada. Vuelve a intentarlo."],
          network: ["red", "Sin conexión para reconocer la voz"],
          aborted: ["cancelado", "Escucha cancelada"],
        };
        const [tipo, mensaje] = tipos[evento.error] ?? ["red", `Error del reconocimiento: ${evento.error}`];
        error = new ErrorEscucha(tipo, mensaje);
      };
      r.onend = () => {
        this.#activo = null;
        const texto = (final || parcial).trim();
        if (cancelado) return rechazar(new ErrorEscucha("cancelado", "Escucha cancelada"));
        if (texto) return resolver({ texto });
        rechazar(error ?? new ErrorEscucha("silencio", "No escuché nada. Vuelve a intentarlo."));
      };
      this.#activo = {
        detener: () => r.stop(),
        cancelar: () => { cancelado = true; r.abort(); },
      };
      try {
        r.start();
      } catch (e) {
        this.#activo = null;
        rechazar(new ErrorEscucha("red", `No se pudo iniciar el micrófono: ${e.message}`));
      }
    });
  }

  // ----- Grabación (sin reconocimiento del navegador) -----
  async #grabar({ alTiempo = () => {} }) {
    let flujo;
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const tipo = e?.name === "NotAllowedError" ? "permiso" : "sin_microfono";
      throw new ErrorEscucha(tipo, tipo === "permiso" ? "Permiso del micrófono denegado" : "No se encontró un micrófono");
    }
    return new Promise((resolver, rechazar) => {
      const tipos = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
      const mime = tipos.find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
      const grabadora = new MediaRecorder(flujo, mime ? { mimeType: mime } : undefined);
      const trozos = [];
      const inicio = performance.now();
      let cancelado = false;
      const reloj = setInterval(() => alTiempo(performance.now() - inicio), 100);
      const tope = setTimeout(() => grabadora.state !== "inactive" && grabadora.stop(), CONFIG_VOZ.GRABACION_MAX_MS);
      grabadora.ondataavailable = (e) => e.data?.size && trozos.push(e.data);
      grabadora.onstop = () => {
        clearInterval(reloj);
        clearTimeout(tope);
        for (const pista of flujo.getTracks()) pista.stop();
        this.#activo = null;
        const duracionMs = performance.now() - inicio;
        if (cancelado) return rechazar(new ErrorEscucha("cancelado", "Grabación cancelada"));
        if (duracionMs < CONFIG_VOZ.GRABACION_MIN_MS || !trozos.length) {
          return rechazar(new ErrorEscucha("silencio", "La grabación fue muy corta. Vuelve a intentarlo."));
        }
        const tipo = (grabadora.mimeType || mime || "audio/webm").split(";")[0];
        resolver({ audio: { blob: new Blob(trozos, { type: tipo }), mime: tipo, duracionMs } });
      };
      this.#activo = {
        detener: () => grabadora.state !== "inactive" && grabadora.stop(),
        cancelar: () => { cancelado = true; if (grabadora.state !== "inactive") grabadora.stop(); },
      };
      grabadora.start();
    });
  }
}
