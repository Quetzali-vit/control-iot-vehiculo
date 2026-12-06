// Configuración del módulo de GESTOS dentro de CONTROL (viene de la práctica 5.1).
//
// Solo tiempos, umbrales y MediaPipe: la API, la sesión y el vehículo son los
// de CONTROL. Los comandos salen por el mismo coordinador que usa el joystick.

export const CONFIG = Object.freeze({
  // ----- MediaPipe Hand Landmarker (versiones fijadas) -----
  MEDIAPIPE_VERSION: "1.2.3",
  MEDIAPIPE_BUNDLE: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs",
  MEDIAPIPE_WASM: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm",
  MEDIAPIPE_MODELO:
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  NUM_MANOS: 2,
  // MediaPipe 1.2.3 entrega Left/Right como la mano REAL de la persona cuando
  // la imagen NO está espejada. La calibración lo comprueba; si tu cámara ya
  // entrega la imagen espejada, la calibración lo invierte sola.
  INVERTIR_LATERALIDAD: false,
  // Vista tipo espejo (como selfie) para que mover la mano a la izquierda se vea
  // a la izquierda. Solo afecta al dibujo, NUNCA a la lateralidad.
  VISTA_ESPEJO: true,
  FPS_MAX_INFERENCIA: 30,

  // ----- Tiempos del control seguro (ms, ajustables) -----
  ESTABLE_MS: 250,        // un gesto debe mantenerse este tiempo para contar
  SUAVIZADO_MS: 150,      // la decisión es la MAYORÍA de los últimos 150 ms (quita parpadeos)
  PERDIDA_MS: 200,        // sin manos / ambiguo / conflicto este tiempo => DETENER
  DETENER_MIN_MS: 300,    // evita ráfagas de DETENER manual
  HTTP_TIMEOUT_MS: 6000,

  // Ayuda en pantalla cuando no se detectan manos
  AVISO_SIN_MANOS_MS: 2500,   // tiempo sin manos antes de mostrar el aviso
  BRILLO_MINIMO: 35,          // 0–255: por debajo, la imagen se considera «casi negra»
});

// Umbrales geométricos del motor de gestos (ver README, «Tabla de gestos»).
export const UMBRALES = Object.freeze({
  // Dedo extendido / doblado según la flexión en la articulación PIP (grados)
  flexionExtendido: 60,
  flexionDoblado: 72,
  // Pulgar: distancia 4–5 / longitud de palma (0–9)
  pulgarExtendido: 0.55,
  pulgarDoblado: 0.42,
  // Mano izquierda: inclinación del vector 0→9 respecto a la vertical (grados)
  inclinacionAvance: 15,      // |θ| ≤ 15 => AVANZAR
  inclinacionGiro: 28,        // θ ≥ 28 => GIRAR_IZQUIERDA, θ ≤ -28 => GIRAR_DERECHA
  histeresis: 8,              // grados extra para SALIR de la zona actual
  // Mano derecha
  pinzaAbierta: 0.85,         // distancia 4–8 / palma ≥ 0.85 => GIRAR_DERECHA («L»)
  pinzaCerrada: 0.3,          // distancia 4–8 / palma ≤ 0.30 => GIRAR_IZQUIERDA («OK»)
  pulgarVertical: 50,         // pulgar (2→4) a ≤ 50° de la vertical con puño => ENCENDER_APAGAR
});

// Gesto → nombre del comando en el catálogo real (GET /vehiculos/{id}/comandos).
// El código numérico NO se escribe aquí: se toma del catálogo de la unidad.
export const GESTO_A_COMANDO = Object.freeze({
  AVANZAR: "AVANZAR",
  RETROCEDER: "RETROCEDER",
  GIRAR_IZQUIERDA: "GIRAR_IZQUIERDA",
  GIRAR_DERECHA: "GIRAR_DERECHA",
  SUBIR_BRAZO: "SUBIR_BRAZO",
  BAJAR_BRAZO: "BAJAR_BRAZO",
  CABINA_DERECHA: "CABINA_DERECHA",
  CABINA_IZQUIERDA: "CABINA_IZQUIERDA",
  SONIDO: "SONIDO",
  ENCENDER_APAGAR: "ENCENDER_APAGAR",
  DETENER: "DETENER",
});
