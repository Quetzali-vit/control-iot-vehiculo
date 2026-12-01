// Leyenda de gestos con el dibujo de cada mano (copiado de la práctica 5.1).
import { CONFIG } from "./config.js";
import { ManoSintetica } from "./mano-sintetica.js";

const COLOR = { Izquierda: "#38bdf8", Derecha: "#f472b6" };

/**
 * Tabla de gestos de la leyenda. «ejemplo» describe la mano que se dibuja:
 * forma (atajo de ManoSintetica), lado e inclinación en grados.
 */
const LEYENDA = Object.freeze([
  { mano: "izq", texto: "Izquierda", gesto: "Mano abierta, dedos hacia arriba", comando: "AVANZAR",
    ejemplo: [{ forma: "abierta", lado: "Izquierda", inclinacion: 0 }] },
  { mano: "izq", texto: "Izquierda", gesto: "Mano abierta inclinada a tu izquierda (≈45°)", comando: "GIRAR_IZQUIERDA",
    ejemplo: [{ forma: "abierta", lado: "Izquierda", inclinacion: 45 }] },
  { mano: "izq", texto: "Izquierda", gesto: "Mano abierta inclinada a tu derecha (≈45°)", comando: "GIRAR_DERECHA",
    ejemplo: [{ forma: "abierta", lado: "Izquierda", inclinacion: -45 }] },
  { mano: "izq", texto: "Izquierda", gesto: "Dos dedos arriba (índice y medio)", comando: "RETROCEDER",
    ejemplo: [{ forma: "ve", lado: "Izquierda" }] },
  { mano: "der", texto: "Derecha", gesto: "Un dedo arriba (índice)", comando: "SUBIR_BRAZO",
    ejemplo: [{ forma: "indice", lado: "Derecha" }] },
  { mano: "der", texto: "Derecha", gesto: "Dos dedos arriba (índice y medio)", comando: "BAJAR_BRAZO",
    ejemplo: [{ forma: "ve", lado: "Derecha" }] },
  { mano: "der", texto: "Derecha", gesto: "«L»: pulgar e índice bien separados", comando: "GIRAR_DERECHA",
    ejemplo: [{ forma: "ele", lado: "Derecha" }] },
  { mano: "der", texto: "Derecha", gesto: "«OK»: la punta del pulgar toca la del índice", comando: "GIRAR_IZQUIERDA",
    ejemplo: [{ forma: "ok", lado: "Derecha" }] },
  { mano: "der", texto: "Derecha", gesto: "Tres dedos arriba (índice, medio y anular)", comando: "SONIDO",
    ejemplo: [{ forma: "tres", lado: "Derecha" }] },
  { mano: "der", texto: "Derecha", gesto: "Pulgar arriba (puño con el pulgar levantado)", comando: "ENCENDER_APAGAR",
    ejemplo: [{ forma: "pulgarArriba", lado: "Derecha" }] },
  { mano: "ambas", texto: "Ambas", gesto: "Ambos puños: detiene y sirve para empezar o reanudar", comando: "DETENER",
    ejemplo: [{ forma: "puno", lado: "Izquierda" }, { forma: "puno", lado: "Derecha" }] },
]);

export class Leyenda {
  static FILAS = LEYENDA;

  /**
   * Dibuja la mano de ejemplo de una fila de la leyenda (21 puntos y conexiones),
   * vista como en el espejo de la cámara: la mano izquierda queda a tu izquierda.
   */
  static dibujarEjemplo(fila) {
    const lado = 84;
    const lienzo = document.createElement("canvas");
    lienzo.width = lado * 2; // nitidez en pantallas de alta densidad
    lienzo.height = lado * 2;
    lienzo.style.width = `${lado}px`;
    lienzo.style.height = `${lado}px`;
    lienzo.setAttribute("role", "img");
    lienzo.setAttribute("aria-label", `Ejemplo: ${fila.texto}, ${fila.gesto}`);
    const ctx = lienzo.getContext("2d");

    // En la imagen cruda de la cámara la mano izquierda de la persona sale a la derecha
    const manos = fila.ejemplo.map((e) => ({
      lado: e.lado,
      puntos: ManoSintetica[e.forma]({
        inclinacion: e.inclinacion ?? 0,
        espejo: e.lado === "Izquierda",
        centro: { x: fila.ejemplo.length > 1 ? (e.lado === "Izquierda" ? 0.72 : 0.28) : 0.5, y: 0.5 },
      }).map((p) => ({ x: CONFIG.VISTA_ESPEJO ? 1 - p.x : p.x, y: p.y })),
    }));

    // Encajar todas las manos en el lienzo conservando proporciones
    const todos = manos.flatMap((m) => m.puntos);
    const minX = Math.min(...todos.map((p) => p.x));
    const maxX = Math.max(...todos.map((p) => p.x));
    const minY = Math.min(...todos.map((p) => p.y));
    const maxY = Math.max(...todos.map((p) => p.y));
    const margen = 14;
    const escala = (lienzo.width - margen * 2) / Math.max(maxX - minX, maxY - minY);
    const dx = (lienzo.width - (maxX - minX) * escala) / 2;
    const dy = (lienzo.height - (maxY - minY) * escala) / 2;
    const px = (p) => ({ x: dx + (p.x - minX) * escala, y: dy + (p.y - minY) * escala });

    ctx.fillStyle = "#070c17";
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    for (const mano of manos) {
      const pts = mano.puntos.map(px);
      ctx.strokeStyle = COLOR[mano.lado];
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const [a, b] of ManoSintetica.CONEXIONES) {
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
      }
      ctx.stroke();
      pts.forEach((p, i) => {
        ctx.beginPath();
        ctx.fillStyle = i === 0 || i === 9 ? "#fde047" : "#ffffff";
        ctx.arc(p.x, p.y, i === 0 ? 5 : 3.2, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    return lienzo;
  }
}
