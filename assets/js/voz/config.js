// Ajustes del control por VOZ dentro de CONTROL (integración de la práctica 5.3).
// La IA vive en el servicio de voz (FastAPI en el mismo servidor de la API): aquí no hay claves.

export const CONFIG_VOZ = Object.freeze({
  URL_SERVICIO: "https://quetzali-iot.duckdns.org/voice/interpret",
  PROVEEDOR: "groq",                    // Groq (Whisper + chat): el recomendado en la práctica 5.3
  PALABRA_CLAVE: "carrito",             // el servicio solo atiende lo que va después de esta palabra
  IDIOMA: "es-MX",
  IA_TIMEOUT_MS: 25000,
  GRABACION_MAX_MS: 8000,
  GRABACION_MIN_MS: 400,
  PROPUESTA_CADUCA_MS: 30000,           // una propuesta sin confirmar se descarta sola

  // Rutinas fijas (bailar, saludar, cuadrado…): el mismo archivo que usa el servicio de voz
  URL_RUTINAS: "https://quetzali-vit.github.io/practica-5-3-ia-iot/frontend/rutinas.json",

  // Pasos: el tiempo que diga la IA se ACOTA a este rango (no se rechaza la orden por eso)
  PASO_MIN_MS: 300,
  PASO_MAX_MS: 3500,
  PASOS_MAX: 40,
  PAUSA_ENTRE_MOVIMIENTOS_MS: 300,

  // Giros en grados → milisegundos con la calibración «Tiempo para girar 90°»
  GIRO_90_MS_POR_DEFECTO: 1600,
  GIRO_90_MS_MIN: 300,
  GIRO_90_MS_MAX: 6000,
  CLAVE_GIRO_90: "control-iot:voz-giro90",

  DETENER: "DETENER",
  CODIGO_SECUENCIA: "SECUENCIA",
  // Se accionan como el botón de CONTROL (encender/apagar, sonido): no llevan tiempo ni DETENER
  COMANDOS_FUNCION: Object.freeze(["ENCENDER_APAGAR", "SONIDO"]),
  // La luz no funciona en el carrito: no se usa por voz
  COMANDOS_SIN_VOZ: Object.freeze(["LUZ"]),
});
