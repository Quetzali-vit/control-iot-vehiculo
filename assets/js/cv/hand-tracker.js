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
    this.ultimoLadoUnico = null;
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
    const listas = resultado.landmarks || [];
    // La lateralidad se decide por la POSICIÓN en la imagen: con algunas cámaras la
    // etiqueta de MediaPipe sale invertida y una mano derecha se tomaba por izquierda.
    const crudos = DetectorManos.ladosPorPosicion(listas, this.ultimoLadoUnico);
    if (listas.length === 1) this.ultimoLadoUnico = crudos[0];
    const manos = listas.map((landmarks, i) => {
      const categoria = resultado.handedness?.[i]?.[0];
      return {
        landmarks,
        ladoCrudo: crudos[i],                                  // por posición (cámara sin espejo)
        ladoMediaPipe: categoria?.categoryName || null,        // solo informativo
        lado: this.traducirLado(crudos[i]),
        // Confianza de la CLASIFICACIÓN de lateralidad de MediaPipe (no del gesto)
        confianzaLado: categoria?.score ?? 0,
      };
    });
    return { manos, timestamp };
  }

  /**
   * Lateralidad por posición. Con la cámara de frente y SIN espejo, la mano
   * izquierda de la persona aparece del lado DERECHO de la imagen (x mayor).
   * Es lo mismo que la persona ve en la vista espejo: su mano izquierda, a su izquierda.
   *   · Dos manos: la de x mayor es "Left" y la otra "Right".
   *   · Una mano: según la mitad de la imagen, con un margen central de ±0.08
   *     donde se conserva la etiqueta anterior (evita parpadeos al cruzar el centro).
   * Método estático PURO.
   * @returns {Array<"Left"|"Right">}
   */
  static ladosPorPosicion(listas, previoUnico = null) {
    const centro = (lm) => {
      const ids = [0, 5, 9, 13, 17];
      return ids.reduce((s, i) => s + lm[i].x, 0) / ids.length;
    };
    const xs = listas.map(centro);
    if (xs.length === 0) return [];
    if (xs.length === 1) {
      const x = xs[0];
      if (x > 0.58) return ["Left"];
      if (x < 0.42) return ["Right"];
      return [previoUnico || (x >= 0.5 ? "Left" : "Right")];
    }
    const orden = xs.map((x, i) => ({ x, i })).sort((a, b) => b.x - a.x);
    const lados = new Array(xs.length);
    orden.forEach(({ i, x }, k) => {
      if (k === 0) lados[i] = "Left";
      else if (k === 1) lados[i] = "Right";
      else lados[i] = x >= 0.5 ? "Left" : "Right";
    });
    return lados;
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
