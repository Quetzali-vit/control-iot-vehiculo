// Motor de gestos PURO: no usa DOM, red, reloj ni estado global.
// Entrada: 21 landmarks de una mano, su lateralidad, umbrales, calibración y el
// gesto previo (para la histéresis). Salida: un gesto candidato.
//
// Puntos de MediaPipe Hand Landmarker:
//   0 muñeca · 1–4 pulgar (CMC, MCP, IP, punta) · 5–8 índice · 9–12 medio
//   13–16 anular · 17–20 meñique. Cada punto trae x, y (0–1, relativos a la
//   imagen, y crece hacia abajo) y z (profundidad relativa a la muñeca).
//
// Geometría usada:
//   · Longitud de palma = |0→9| (muñeca a MCP del medio): normaliza todo para que
//     no importe la distancia a la cámara.
//   · Inclinación θ = ángulo del vector 0→9 respecto a la vertical. Con imagen NO
//     espejada, θ > 0 significa que la mano se inclina hacia la IZQUIERDA de la
//     persona.
//   · Flexión de cada dedo = 180° − ángulo en la articulación PIP (MCP–PIP–DIP).
//   · Pinza = |4→8| / palma.

import { GESTO_A_COMANDO, UMBRALES } from "./config.js";

export const PUNTO = Object.freeze({
  MUNECA: 0,
  PULGAR: [1, 2, 3, 4],
  INDICE: [5, 6, 7, 8],
  MEDIO: [9, 10, 11, 12],
  ANULAR: [13, 14, 15, 16],
  MENIQUE: [17, 18, 19, 20],
});

/** Gestos que no producen comando pero tampoco son ambiguos. */
export const NEUTROS = Object.freeze(["PUNO", "MANO_ABIERTA"]);

export class GeometriaMano {
  /** Convierte a un espacio con la misma escala en x y y (aspecto = ancho/alto). */
  static puntos(landmarks, aspecto = 1) {
    return landmarks.map((p) => ({ x: p.x * aspecto, y: p.y, z: (p.z ?? 0) * aspecto }));
  }

  static distancia(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  static distancia3d(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  /** Ángulo (grados) en el vértice b formado por a–b–c, en 3D. */
  static anguloEn(a, b, c) {
    const v1 = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
    const v2 = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
    const n1 = Math.hypot(v1.x, v1.y, v1.z);
    const n2 = Math.hypot(v2.x, v2.y, v2.z);
    if (n1 === 0 || n2 === 0) return 0;
    const cos = (v1.x * v2.x + v1.y * v2.y + v1.z * v2.z) / (n1 * n2);
    return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
  }

  /** Ángulo (grados, −180..180) del vector a→b respecto a «arriba» en la imagen. */
  static anguloDesdeVertical(a, b) {
    return (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
  }

  static normalizarAngulo(angulo) {
    let a = angulo;
    while (a > 180) a -= 360;
    while (a <= -180) a += 360;
    return a;
  }
}

/**
 * Motor de gestos. Todos sus métodos son ESTÁTICOS y PUROS: misma entrada → misma salida,
 * sin DOM, red, reloj ni estado. Se usa sin instanciar: MotorGestos.clasificar(...).
 */
export class MotorGestos {
  /**
   * Medidas de una mano (todas normalizadas por la longitud de la palma).
   * @returns {{palma:number, inclinacion:number, pinza:number, pulgar:object, dedos:object}}
   */
  static medir(landmarks, umbrales = UMBRALES, aspecto = 1) {
    const p = GeometriaMano.puntos(landmarks, aspecto);
    const palma = GeometriaMano.distancia(p[PUNTO.MUNECA], p[PUNTO.MEDIO[0]]);
    if (!(palma > 0)) {
      return { valida: false, palma: 0 };
    }

    const estadoDedo = ([mcp, pip, dip, punta]) => {
      const flexion = 180 - GeometriaMano.anguloEn(p[mcp], p[pip], p[dip]);
      // La punta debe quedar más lejos de la muñeca que la PIP para contar como extendido
      const masLejos = GeometriaMano.distancia(p[0], p[punta]) > GeometriaMano.distancia(p[0], p[pip]);
      let estado = "indeterminado";
      if (flexion <= umbrales.flexionExtendido && masLejos) estado = "extendido";
      else if (flexion >= umbrales.flexionDoblado || !masLejos) estado = "doblado";
      return { estado, flexion };
    };

    const separacionPulgar = GeometriaMano.distancia(p[PUNTO.PULGAR[3]], p[PUNTO.INDICE[0]]) / palma;
    let estadoPulgar = "indeterminado";
    if (separacionPulgar >= umbrales.pulgarExtendido) estadoPulgar = "extendido";
    else if (separacionPulgar <= umbrales.pulgarDoblado) estadoPulgar = "doblado";

    return {
      valida: true,
      palma,
      inclinacion: GeometriaMano.anguloDesdeVertical(p[PUNTO.MUNECA], p[PUNTO.MEDIO[0]]),
      direccionIndice: GeometriaMano.anguloDesdeVertical(p[PUNTO.INDICE[0]], p[PUNTO.INDICE[3]]),
      direccionPulgar: GeometriaMano.anguloDesdeVertical(p[PUNTO.PULGAR[1]], p[PUNTO.PULGAR[3]]),
      pinza: GeometriaMano.distancia(p[PUNTO.PULGAR[3]], p[PUNTO.INDICE[3]]) / palma,
      pulgar: { estado: estadoPulgar, separacion: separacionPulgar },
      dedos: {
        indice: estadoDedo(PUNTO.INDICE),
        medio: estadoDedo(PUNTO.MEDIO),
        anular: estadoDedo(PUNTO.ANULAR),
        menique: estadoDedo(PUNTO.MENIQUE),
      },
    };
  }

  static #resultado(gesto, { comando = null, ambiguo = false, mantener = false, score = 0, detalle = "" } = {}) {
    return { gesto, comando, ambiguo, mantener, score: Number(score.toFixed(2)), detalle };
  }

  /** Margen normalizado 0..1 a partir de qué tan lejos está un valor de su umbral (score HEURÍSTICO). */
  static #margen(valor, umbral, escala) {
    return Math.max(0, Math.min(1, Math.abs(valor - umbral) / escala));
  }

  /**
   * Clasifica UNA mano. Método estático PURO (no usa estado ni efectos).
   * @param {Array<{x:number,y:number,z:number}>} landmarks 21 puntos
   * @param {"Izquierda"|"Derecha"} lado lateralidad REAL de la persona
   * @param {object} opciones { umbrales, calibracion: {inclinacionNeutra}, previo: gesto anterior, aspecto }
   * @returns {{gesto:string, comando:string|null, ambiguo:boolean, mantener:boolean, score:number, detalle:string}}
   */
  static clasificar(landmarks, lado, opciones = {}) {
    const umbrales = opciones.umbrales || UMBRALES;
    const calibracion = opciones.calibracion || {};
    const previo = opciones.previo || null;
    if (!Array.isArray(landmarks) || landmarks.length !== 21) {
      return MotorGestos.#resultado("SIN_DATOS", { ambiguo: true, detalle: "Se esperaban 21 puntos" });
    }
    const m = MotorGestos.medir(landmarks, umbrales, opciones.aspecto || 1);
    if (!m.valida) return MotorGestos.#resultado("SIN_DATOS", { ambiguo: true, detalle: "Palma de longitud cero" });

    const { indice, medio, anular, menique } = m.dedos;
    const cuatro = [indice, medio, anular, menique];
    const extendidos = cuatro.filter((d) => d.estado === "extendido").length;
    const doblados = cuatro.filter((d) => d.estado === "doblado").length;
    const forma = (...estados) => cuatro.every((d, i) => d.estado === estados[i]);
    const E = "extendido";
    const D = "doblado";

    // ---------- Mano DERECHA: mecanismos (todo con la mano hacia arriba) ----------
    if (lado === "Derecha") {
      // «OK» (pinza cerrada): el índice queda a medio doblar, por eso va primero
      if (m.pinza <= umbrales.pinzaCerrada && [medio, anular, menique].every((d) => d.estado === E)) {
        return MotorGestos.#resultado("PINZA_CERRADA", {
          comando: GESTO_A_COMANDO.GIRAR_IZQUIERDA, score: MotorGestos.#margen(m.pinza, umbrales.pinzaCerrada, 0.3),
          detalle: `pinza ${m.pinza.toFixed(2)}`,
        });
      }
      if (doblados === 4) {
        // «Pulgar arriba»: puño con el pulgar extendido y apuntando hacia arriba
        if (m.pulgar.estado === "extendido" && Math.abs(m.direccionPulgar) <= umbrales.pulgarVertical) {
          return MotorGestos.#resultado("PULGAR_ARRIBA", {
            comando: GESTO_A_COMANDO.ENCENDER_APAGAR,
            score: MotorGestos.#margen(Math.abs(m.direccionPulgar), umbrales.pulgarVertical, 45),
            detalle: `pulgar ${m.direccionPulgar.toFixed(0)}°`,
          });
        }
        return MotorGestos.#resultado("PUNO", { score: 1 });
      }
      if (extendidos === 4) return MotorGestos.#resultado("MANO_ABIERTA", { score: 1 });
      if (forma(E, D, D, D)) {
        // Un dedo: con el pulgar bien separado es «L» (cabina derecha); si no, subir brazo
        if (m.pulgar.estado === "extendido" && m.pinza >= umbrales.pinzaAbierta) {
          return MotorGestos.#resultado("PINZA_ABIERTA", {
            comando: GESTO_A_COMANDO.GIRAR_DERECHA, score: MotorGestos.#margen(m.pinza, umbrales.pinzaAbierta, 0.4),
            detalle: `pinza ${m.pinza.toFixed(2)}`,
          });
        }
        return MotorGestos.#resultado("UN_DEDO", { comando: GESTO_A_COMANDO.SUBIR_BRAZO, score: 0.9, detalle: "índice" });
      }
      if (forma(E, E, D, D)) {
        return MotorGestos.#resultado("DOS_DEDOS", { comando: GESTO_A_COMANDO.BAJAR_BRAZO, score: 0.9, detalle: "índice y medio" });
      }
      if (forma(E, E, E, D)) {
        return MotorGestos.#resultado("TRES_DEDOS", { comando: GESTO_A_COMANDO.SONIDO, score: 0.9, detalle: "índice, medio y anular" });
      }
      return MotorGestos.#resultado("AMBIGUO", { ambiguo: true, detalle: "Forma dudosa o fuera de la tabla" });
    }

    // ---------- Mano IZQUIERDA: desplazamiento ----------
    // Tolera UN dedo dudoso: al inclinar la mano MediaPipe a veces ve un dedo a medias
    if (doblados === 4 || (doblados === 3 && extendidos === 0)) return MotorGestos.#resultado("PUNO", { score: 1 });
    if (forma(E, E, D, D)) {
      return MotorGestos.#resultado("DOS_DEDOS", { comando: GESTO_A_COMANDO.RETROCEDER, score: 0.9, detalle: "índice y medio" });
    }
    if (extendidos < 3) {
      return MotorGestos.#resultado("AMBIGUO", { ambiguo: true, detalle: "Abre la mano, haz puño o levanta dos dedos" });
    }

    // Mano abierta: la inclinación del vector 0→9 decide avanzar o girar
    const theta = GeometriaMano.normalizarAngulo(m.inclinacion - (calibracion.inclinacionNeutra || 0));
    const absT = Math.abs(theta);
    // Histéresis: para SEGUIR en la zona previa basta con un umbral más laxo
    const h = (zona) => (previo === zona ? umbrales.histeresis : 0);
    const det = `θ ${theta.toFixed(0)}°`;

    if (theta >= umbrales.inclinacionGiro - h("GIRAR_IZQUIERDA")) {
      return MotorGestos.#resultado("GIRAR_IZQUIERDA", { comando: GESTO_A_COMANDO.GIRAR_IZQUIERDA, score: MotorGestos.#margen(theta, umbrales.inclinacionGiro, 45), detalle: det });
    }
    if (theta <= -(umbrales.inclinacionGiro - h("GIRAR_DERECHA"))) {
      return MotorGestos.#resultado("GIRAR_DERECHA", { comando: GESTO_A_COMANDO.GIRAR_DERECHA, score: MotorGestos.#margen(-theta, umbrales.inclinacionGiro, 45), detalle: det });
    }
    if (absT <= umbrales.inclinacionAvance + h("AVANZAR")) {
      return MotorGestos.#resultado("AVANZAR", { comando: GESTO_A_COMANDO.AVANZAR, score: MotorGestos.#margen(absT, umbrales.inclinacionAvance, 20), detalle: det });
    }
    // Entre zonas: zona muerta. No cambia nada ni cuenta como pérdida.
    return MotorGestos.#resultado("ZONA_MUERTA", { mantener: true, detalle: det });
  }

  /**
   * Clasifica todas las manos de un fotograma. Método estático PURO (no usa estado ni efectos).
   * @param {Array<{landmarks, lado}>} manos
   * @param {object} opciones { umbrales, calibracion: {Izquierda:{}, Derecha:{}}, previos: {Izquierda, Derecha}, aspecto }
   * @returns {{Izquierda: object|null, Derecha: object|null, duplicada: boolean}}
   */
  static interpretar(manos, opciones = {}) {
    const salida = { Izquierda: null, Derecha: null, duplicada: false };
    for (const mano of manos || []) {
      if (salida[mano.lado]) {
        // Dos manos con la misma lateralidad: no se puede saber cuál es cuál
        salida.duplicada = true;
        continue;
      }
      salida[mano.lado] = MotorGestos.clasificar(mano.landmarks, mano.lado, {
        umbrales: opciones.umbrales,
        calibracion: opciones.calibracion?.[mano.lado],
        previo: opciones.previos?.[mano.lado],
        aspecto: opciones.aspecto,
      });
    }
    return salida;
  }

  /** Inclinación de una mano abierta, para calibrar la posición neutra. Método estático PURO (no usa estado ni efectos). */
  static inclinacion(landmarks, aspecto = 1) {
    const m = MotorGestos.medir(landmarks, UMBRALES, aspecto);
    return m.valida ? m.inclinacion : null;
  }

  /** PURO. Copia espejada (x → 1 − x) de unos landmarks, para pruebas de «mano invertida». */
  static espejar(landmarks) {
    return landmarks.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
  }
}
