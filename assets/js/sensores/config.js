// Configuración del control con el TELÉFONO dentro de CONTROL (práctica 5.2 integrada).
//
// Mismos umbrales que la práctica 5.2. Aquí no hay URL de API ni de WebSocket:
// la ventana usa la sesión, el carrito y el coordinador que ya tiene CONTROL.
// Los códigos tampoco se escriben aquí: se buscan por nombre en el catálogo real.

export const CONFIG = Object.freeze({
  // Movimiento del teléfono horizontal (volante) → nombre del comando en el catálogo
  COMANDOS: Object.freeze({
    adelante: "AVANZAR",            // parte de arriba del teléfono lejos de ti
    atras: "RETROCEDER",            // parte de arriba hacia ti
    izquierda: "GIRAR_IZQUIERDA",   // girar el volante a la izquierda
    derecha: "GIRAR_DERECHA",       // girar el volante a la derecha
    sacudirArriba: "SUBIR_BRAZO",   // sacudir hacia arriba
    sacudirAbajo: "BAJAR_BRAZO",    // sacudir hacia abajo
    cabinaDerecha: "CABINA_DERECHA",     // sacudir a la derecha (en carritos viejos: ABRIR_PALA)
    cabinaIzquierda: "CABINA_IZQUIERDA", // sacudir a la izquierda (en carritos viejos: CERRAR_PALA)
    detener: "DETENER",
  }),

  // Botones de un toque dentro de la ventana (no son movimiento)
  BOTONES_UNICOS: Object.freeze([
    { nombre: "ENCENDER_APAGAR", etiqueta: "Encender / apagar", icono: "bi-power" },
    { nombre: "SONIDO", etiqueta: "Sonido", icono: "bi-volume-up-fill" },
  ]),

  // Umbrales (los mismos de la práctica 5.2)
  ZONA_VOLANTE_GRADOS: 15,
  ZONA_INCLINACION_GRADOS: 20,
  HISTERESIS_GRADOS: 3,
  ESTABILIDAD_MS: 250,
  UMBRAL_SACUDIDA_MS2: 3.5,
  BLOQUEO_SACUDIDA_MS: 800,
  PULSO_SIMULADO_MS: 500,
  FILTRO_GRAVEDAD: 0.9,
  // Si al probar en el teléfono un sentido sale al revés, se cambia aquí
  INVERTIR_GIRO: false,
  INVERTIR_INCLINACION: false,
  INVERTIR_CABINA: false,

  DETENER_MIN_MS: 300,            // un DETENER automático como máximo cada 300 ms
  AVISO_SIN_DATOS_MS: 3000,       // si no llegan lecturas en 3 s, se avisa
});

/** Texto de cada gesto para la ventana. */
export const NOMBRES_GESTO = Object.freeze({
  neutral: "Neutral (recto)",
  adelante: "Adelante",
  atras: "Atrás",
  izquierda: "Volante a la izquierda",
  derecha: "Volante a la derecha",
  sacudirArriba: "Sacudida arriba (brazo)",
  sacudirAbajo: "Sacudida abajo (brazo)",
  cabinaDerecha: "Sacudida derecha (cabina derecha)",
  cabinaIzquierda: "Sacudida izquierda (cabina izquierda)",
  conflicto: "Conflicto (giro e inclinación a la vez)",
  invalido: "No está horizontal",
});

/** Filas de la leyenda: movimiento del teléfono → comando del catálogo. */
export const LEYENDA = Object.freeze([
  { movimiento: "Girar como volante a la izquierda / derecha", comandos: ["GIRAR_IZQUIERDA", "GIRAR_DERECHA"] },
  { movimiento: "Arriba del teléfono lejos de ti / hacia ti", comandos: ["AVANZAR", "RETROCEDER"] },
  { movimiento: "Sacudir hacia arriba / abajo", comandos: ["SUBIR_BRAZO", "BAJAR_BRAZO"] },
  { movimiento: "Sacudir a la derecha / izquierda", comandos: ["CABINA_DERECHA", "CABINA_IZQUIERDA"] },
  { movimiento: "Teléfono recto o fuera de horizontal", comandos: ["DETENER"] },
]);
