// Detector de manos con MediaPipe Tasks Vision (Hand Landmarker, modo VIDEO).
//
// - Carga asíncrona del WASM y del modelo oficial con versiones fijadas.
// - Solo procesa fotogramas NUEVOS (si video.currentTime no cambió, no infiere)
//   y con tiempo monotónico (performance.now()), como exige detectForVideo.
// - Limita la inferencia a FPS_MAX para no bloquear la interfaz.
// - Devuelve los 21 landmarks por mano y la lateralidad REAL de la persona.

import { CONFIG } from "./config.js";

export class DetectorManos {
  constructor({ config = CONFIG } = {}) {
    this.config = config;
    this.landmarker = null;
    this.conexiones = [];
    this.delegado = null;
    this.ultimoTiempoVideo = -1;
    this.ultimoTimestamp = 0;
    this.invertirLado = config.INVERTIR_LATERALIDAD;
  }

  get listo() {
    return this.landmarker !== null;
  }

  /** Descarga el WASM y el modelo. Intenta GPU y, si falla, CPU. */
  async inicializar() {
    if (this.landmarker) return;
    const { FilesetResolver, HandLandmarker } = await import(this.config.MEDIAPIPE_BUNDLE);
    const archivos = await FilesetResolver.forVisionTasks(this.config.MEDIAPIPE_WASM);
    const opciones = (delegate) => ({
      baseOptions: { modelAssetPath: this.config.MEDIAPIPE_MODELO, delegate },
      runningMode: "VIDEO",
      numHands: this.config.NUM_MANOS,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this.landmarker = await HandLandmarker.createFromOptions(archivos, opciones("GPU"));
      this.delegado = "GPU";
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(archivos, opciones("CPU"));
      this.delegado = "CPU";
    }
    this.conexiones = HandLandmarker.HAND_CONNECTIONS.map((c) => [c.start, c.end]);
  }

  /**
   * Procesa el fotograma actual si es nuevo.
   * @returns {null | {manos: Array<{landmarks: Array<{x:number,y:number,z:number}>, lado: "Izquierda"|"Derecha", confianzaLado: number}>, timestamp: number}}
   */
  detectar(video) {
    if (!this.landmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    if (video.currentTime === this.ultimoTiempoVideo) return null; // mismo fotograma: no repetir inferencia

    const ahora = performance.now();
    if (ahora - this.ultimoTimestamp < 1000 / this.config.FPS_MAX_INFERENCIA) return null;
    // detectForVideo exige timestamps estrictamente crecientes
    const timestamp = Math.max(ahora, this.ultimoTimestamp + 1);
    this.ultimoTiempoVideo = video.currentTime;
    this.ultimoTimestamp = timestamp;

    const resultado = this.landmarker.detectForVideo(video, timestamp);
    const manos = (resultado.landmarks || []).map((landmarks, i) => {
      const categoria = resultado.handedness?.[i]?.[0];
      return {
        landmarks,
        ladoCrudo: categoria?.categoryName || null, // "Left"/"Right" tal como lo entrega MediaPipe
        lado: this.traducirLado(categoria?.categoryName),
        // Confianza de la CLASIFICACIÓN de lateralidad (no del gesto)
        confianzaLado: categoria?.score ?? 0,
      };
    });
    return { manos, timestamp };
  }

  traducirLado(nombre) {
    const izquierda = nombre === "Left";
    const real = this.invertirLado ? !izquierda : izquierda;
    return real ? "Izquierda" : "Derecha";
  }

  cerrar() {
    this.landmarker?.close();
    this.landmarker = null;
    this.ultimoTiempoVideo = -1;
  }
}
