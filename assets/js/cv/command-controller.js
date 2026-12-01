// Controlador de comandos: filtro temporal + arbitraje + estados de seguridad.
//
// No usa DOM ni red directamente: recibe un ADAPTADOR con enviar(comando) y un
// reloj inyectable. Por eso se prueba con un reloj falso y se puede llevar a
// CONTROL tal cual, cambiando solo el adaptador.
//
// Reglas (valores iniciales ajustables en config.js):
//   · Suavizado: la decisión de cada fotograma es la MAYORÍA de los últimos
//     SUAVIZADO_MS (150 ms); un fotograma dudoso suelto ya no reinicia nada.
//   · Un gesto cuenta cuando se mantiene ESTABLE_MS (250 ms).
//   · Sin manos, gesto ambiguo, manos duplicadas o conflicto izquierda+derecha
//     durante PERDIDA_MS (200 ms) => DETENER si había movimiento.
//   · Ambos puños o botón DETENER => DETENER inmediato (prioridad máxima).
//   · Un solo movimiento activo. Cambio de dirección => DETENER y luego el nuevo.
//   · Solo se envía en TRANSICIONES estables, nunca por fotograma; sin duplicados.
//   · Tras un STOP de seguridad y al armar, hay que volver a una postura neutra
//     antes de mover (no se reanuda solo). Las respuestas tardías se ignoran.
//   · Un error HTTP/WSS desarma y exige rearme manual.
//   · Nada de esto confirma movimiento FÍSICO: la API solo registra y publica.

import { CONFIG, GESTO_A_COMANDO } from "./config.js";

export const ESTADOS = Object.freeze({
  DESARMADO: "DESARMADO", // control apagado (sin cámara o recién abierto)
  LOCAL: "LOCAL",         // interpreta gestos y SIMULA las solicitudes; no envía nada
  ARMADO: "ARMADO",       // envío real habilitado, esperando una transición estable
  ENVIANDO: "ENVIANDO",   // hay una solicitud HTTP en curso
  ERROR: "ERROR",         // falló algo: envío deshabilitado hasta rearmar
});

const DETENER = GESTO_A_COMANDO.DETENER;
// Alternadores: se envían una vez por aparición del gesto (no son movimientos continuos)
const ACCIONES_PUNTUALES = new Set([GESTO_A_COMANDO.SONIDO, GESTO_A_COMANDO.ENCENDER_APAGAR]);

export class ControladorComandos {
  /**
   * @param {object} p
   * @param {{enviar: (comando:string, opciones:{signal:AbortSignal}) => Promise<any>}} p.adaptador
   * @param {(evento:object) => void} [p.alEvento]
   * @param {() => number} [p.ahora] reloj en ms (monótono)
   * @param {object} [p.config]
   */
  constructor({ adaptador, alEvento = () => {}, ahora = () => performance.now(), config = CONFIG }) {
    this.adaptador = adaptador;
    this.alEvento = alEvento;
    this.ahora = ahora;
    this.config = config;
    this.estado = ESTADOS.DESARMADO;
    this.activo = null;            // último comando aceptado (o simulado)
    this.pendiente = null;         // { comando, seq, abortador }
    this.seq = 0;
    this.seqUltimoStop = 0;
    this.ultimoDetenerT = -Infinity;
    this.ultimaLecturaT = null;
    this.esperandoNeutro = true;
    this.candidato = null;         // { clave, tipo, comando, motivo, desde, consumido }
    this.historial = [];           // [{ t, clave, decision }] de los últimos SUAVIZADO_MS
    this.decisionEfectiva = null;  // la decisión ya suavizada (la que se muestra y se usa)
  }

  // ===================================================================
  // Ciclo de vida
  // ===================================================================
  /** Enciende la interpretación en modo LOCAL (simulación). */
  iniciar() {
    if (this.estado === ESTADOS.DESARMADO) {
      this.reiniciarSeguimiento(true);
      this.cambiarEstado(ESTADOS.LOCAL, "Interpretación local iniciada (simulación, sin envío)");
    }
  }

  /** Habilita el envío real. La app comprueba antes API, WSS, sesión y catálogo. */
  armar() {
    if (this.estado !== ESTADOS.LOCAL && this.estado !== ESTADOS.ERROR) {
      return { ok: false, motivo: `No se puede armar desde ${this.estado}` };
    }
    this.reiniciarSeguimiento(true);
    this.cambiarEstado(ESTADOS.ARMADO, "Envío habilitado: haz ambos puños (postura neutra) antes de mover");
    return { ok: true, motivo: "" };
  }

  /** Deshabilita el envío (pide STOP si había algo en marcha) y vuelve a LOCAL. */
  desarmar(motivo) {
    return this.bajar(ESTADOS.LOCAL, motivo);
  }

  /** Apaga todo (cámara cerrada, página oculta…): pide STOP si había canal y queda DESARMADO. */
  apagar(motivo) {
    return this.bajar(ESTADOS.DESARMADO, motivo);
  }

  /** Botón DETENER: prioridad máxima en cualquier estado. */
  detener(origen = "botón DETENER") {
    const t = this.ahora();
    if (t - this.ultimoDetenerT < this.config.DETENER_MIN_MS) {
      this.emitir({ tipo: "info", mensaje: "DETENER repetido demasiado rápido: se ignora la ráfaga" });
      return Promise.resolve();
    }
    this.esperandoNeutro = true;
    if (this.estado === ESTADOS.ARMADO || this.estado === ESTADOS.ENVIANDO) {
      return this.solicitar(DETENER, origen, { forzar: true });
    }
    if (this.estado === ESTADOS.LOCAL) {
      return this.simular(DETENER, origen);
    }
    // DESARMADO o ERROR: intento directo, sin cambiar de estado ni prometer nada
    return this.detenerDirecto(origen);
  }

  // ===================================================================
  // Entrada por fotograma
  // ===================================================================
  /**
   * Recibe la interpretación de un fotograma NUEVO (salida de MotorGestos.interpretar).
   * @param {{Izquierda:object|null, Derecha:object|null, duplicada:boolean}} lectura
   * @param {number} [t]
   */
  actualizar(lectura, t = this.ahora()) {
    if (this.estado === ESTADOS.DESARMADO || this.estado === ESTADOS.ERROR) return;
    this.ultimaLecturaT = t;
    const decision = ControladorComandos.resolver(lectura);
    this.procesar(this.suavizar(decision, t), t);
  }

  /**
   * Mayoría de las decisiones de los últimos SUAVIZADO_MS. Ambos puños NO espera:
   * se aplica en el mismo fotograma. El tiempo de estabilidad se cuenta desde la
   * PRIMERA aparición de la decisión ganadora dentro de la ventana.
   */
  suavizar(decision, t) {
    const clave = `${decision.tipo}:${decision.comando ?? ""}`;
    if (decision.tipo === "INMEDIATO") {
      this.historial = [{ t, clave, decision }];
      this.decisionEfectiva = decision;
      return decision;
    }
    this.historial.push({ t, clave, decision });
    const desde = t - this.config.SUAVIZADO_MS;
    this.historial = this.historial.filter((h) => h.t >= desde);

    const conteo = new Map();
    for (const h of this.historial) conteo.set(h.clave, (conteo.get(h.clave) || 0) + 1);
    let ganadora = clave;
    let maximo = 0;
    // Recorre del más reciente al más antiguo: en empate gana la decisión más nueva
    for (let i = this.historial.length - 1; i >= 0; i -= 1) {
      const c = this.historial[i].clave;
      if (conteo.get(c) > maximo) {
        maximo = conteo.get(c);
        ganadora = c;
      }
    }
    const primera = this.historial.find((h) => h.clave === ganadora);
    const ultima = [...this.historial].reverse().find((h) => h.clave === ganadora);
    this.decisionEfectiva = { ...ultima.decision, desde: primera.t };
    return this.decisionEfectiva;
  }

  /**
   * Llamar en cada animación aunque no haya fotograma nuevo: si la detección se
   * congela más de PERDIDA_MS, cuenta como pérdida de seguimiento.
   */
  vigilar(t = this.ahora()) {
    if (this.estado === ESTADOS.DESARMADO || this.estado === ESTADOS.ERROR) return;
    if (this.ultimaLecturaT !== null && t - this.ultimaLecturaT >= this.config.PERDIDA_MS) {
      // La pérdida cuenta desde la última lectura buena, no desde ahora
      this.procesar({ tipo: "PERDIDA", comando: null, motivo: "sin fotogramas recientes", desde: this.ultimaLecturaT }, t);
    }
  }

  /** Arbitraje entre ambas manos. Función pura (estática). */
  static resolver(lectura) {
    const izq = lectura?.Izquierda || null;
    const der = lectura?.Derecha || null;
    if (izq?.gesto === "PUNO" && der?.gesto === "PUNO") {
      return { tipo: "INMEDIATO", comando: DETENER, motivo: "ambos puños" };
    }
    if (!izq && !der) return { tipo: "PERDIDA", comando: null, motivo: "sin manos" };
    if (lectura.duplicada) return { tipo: "PERDIDA", comando: null, motivo: "dos manos con la misma lateralidad" };
    if (izq?.ambiguo || der?.ambiguo) return { tipo: "PERDIDA", comando: null, motivo: "gesto ambiguo" };
    if (izq?.comando && der?.comando) {
      return { tipo: "PERDIDA", comando: null, motivo: `conflicto: ${izq.comando} + ${der.comando}` };
    }
    const comando = izq?.comando || der?.comando || null;
    if (comando) return { tipo: "COMANDO", comando, motivo: `gesto ${izq?.comando ? izq.gesto : der.gesto}` };
    const enZonaMuerta = [izq, der].some((m) => m?.mantener);
    if (enZonaMuerta) return { tipo: "MANTENER", comando: null, motivo: "zona muerta" };
    return { tipo: "NEUTRO", comando: null, motivo: "postura neutra" };
  }

  procesar(decision, t) {
    const clave = `${decision.tipo}:${decision.comando ?? ""}`;
    if (!this.candidato || this.candidato.clave !== clave) {
      this.candidato = { ...decision, clave, desde: decision.desde ?? t, consumido: false };
    }
    const duracion = t - this.candidato.desde;

    switch (decision.tipo) {
      case "INMEDIATO":
        this.esperandoNeutro = false; // ambos puños ES la postura de reposo
        if (!this.yaDetenido()) this.solicitar(DETENER, decision.motivo);
        break;
      case "PERDIDA":
        if (duracion >= this.config.PERDIDA_MS && this.hayMovimiento()) {
          this.esperandoNeutro = true;
          this.solicitar(DETENER, `seguridad: ${decision.motivo}`);
        }
        break;
      case "MANTENER":
        break;
      case "NEUTRO":
        if (duracion >= this.config.ESTABLE_MS) {
          this.esperandoNeutro = false;
          if (this.hayMovimiento()) this.solicitar(DETENER, "postura neutra");
        }
        break;
      case "COMANDO":
        if (duracion >= this.config.ESTABLE_MS) this.ordenar(decision, t);
        break;
      default:
        break;
    }
  }

  ordenar(decision, _t) {
    const { comando } = decision;
    if (this.esperandoNeutro) {
      if (!this.candidato.consumido) {
        this.candidato.consumido = true;
        this.emitir({ tipo: "info", mensaje: `${comando} ignorado: primero haz ambos puños (postura neutra) para rearmar` });
      }
      return;
    }
    if (ACCIONES_PUNTUALES.has(comando)) {
      if (this.candidato.consumido) return;
      this.candidato.consumido = true; // una vez por aparición del gesto
      if (this.hayMovimiento()) {
        this.emitir({ tipo: "info", mensaje: `${comando} ignorado: hay un movimiento activo` });
        return;
      }
      this.solicitar(comando, decision.motivo);
      return;
    }
    // Movimiento continuo
    if (this.activo === comando || this.pendiente?.comando === comando) return; // duplicado
    if (this.hayMovimiento()) {
      this.solicitar(DETENER, `cambio de dirección hacia ${comando}`); // luego, si sigue estable, se envía el nuevo
      return;
    }
    this.solicitar(comando, decision.motivo);
  }

  // ===================================================================
  // Envío
  // ===================================================================
  hayMovimiento() {
    const esMovimiento = (c) => c && c !== DETENER && !ACCIONES_PUNTUALES.has(c);
    return esMovimiento(this.activo) || esMovimiento(this.pendiente?.comando);
  }

  /** ¿El último comando (pendiente o aceptado) ya es DETENER? Evita repetirlo por fotograma. */
  yaDetenido() {
    if (this.pendiente) return this.pendiente.comando === DETENER;
    return this.activo === DETENER;
  }

  solicitar(comando, motivo, { forzar = false } = {}) {
    if (this.estado === ESTADOS.LOCAL) return this.simular(comando, motivo);
    if (this.estado !== ESTADOS.ARMADO && this.estado !== ESTADOS.ENVIANDO) return Promise.resolve();

    if (this.pendiente) {
      if (comando !== DETENER) return Promise.resolve(); // sin cola: se reevalúa en los siguientes fotogramas
      if (this.pendiente.comando === DETENER && !forzar) return Promise.resolve();
      // DETENER gana: se aborta la espera local (esto NO cancela la orden en el servidor)
      this.pendiente.abortador.abort();
    }
    if (comando === DETENER) {
      const t = this.ahora();
      if (!forzar && t - this.ultimoDetenerT < this.config.DETENER_MIN_MS) return Promise.resolve();
      this.ultimoDetenerT = t;
    }
    return this.ejecutar(comando, motivo);
  }

  async ejecutar(comando, motivo) {
    const seq = ++this.seq;
    if (comando === DETENER) this.seqUltimoStop = seq;
    const abortador = new AbortController();
    this.pendiente = { comando, seq, abortador };
    this.cambiarEstado(ESTADOS.ENVIANDO, `${comando} (${motivo})`);
    this.emitir({ tipo: "solicitud", comando, motivo, seq, simulada: false });

    try {
      const datos = await this.adaptador.enviar(comando, { signal: abortador.signal });
      if (comando !== DETENER && seq < this.seqUltimoStop) {
        this.emitir({ tipo: "tardia", comando, seq, mensaje: "Respuesta tardía ignorada: llegó después de un STOP" });
        return;
      }
      this.activo = comando;
      this.emitir({ tipo: "respuesta", comando, seq, simulada: false, datos });
    } catch (error) {
      if (abortador.signal.aborted && seq < this.seqUltimoStop) {
        this.emitir({ tipo: "tardia", comando, seq,
          mensaje: "Espera abortada por un STOP (abortar no garantiza cancelar la orden en el servidor)" });
        return;
      }
      this.emitir({ tipo: "error", comando, seq, error });
      await this.fallo(comando, error);
      return;
    } finally {
      if (this.pendiente?.seq === seq) {
        this.pendiente = null;
        if (this.estado === ESTADOS.ENVIANDO) this.cambiarEstado(ESTADOS.ARMADO, "Listo para la siguiente transición");
      }
    }
  }

  async fallo(comando, error) {
    this.pendiente = null;
    this.activo = null;
    this.esperandoNeutro = true;
    this.cambiarEstado(ESTADOS.ERROR, `Falló ${comando}: ${error?.message || error}. Rearma para continuar`);
    if (comando !== DETENER) await this.detenerDirecto("seguridad tras error");
  }

  /** STOP de mejor esfuerzo, fuera del flujo normal (no cambia el estado). */
  async detenerDirecto(motivo) {
    if (!this.adaptador?.disponible?.()) {
      this.emitir({ tipo: "info", mensaje: `STOP no enviado (${motivo}): no hay canal REST disponible` });
      return;
    }
    const seq = ++this.seq;
    this.seqUltimoStop = seq;
    this.ultimoDetenerT = this.ahora();
    this.emitir({ tipo: "solicitud", comando: DETENER, motivo, seq, simulada: false });
    try {
      const datos = await this.adaptador.enviar(DETENER, { signal: AbortSignal.timeout?.(this.config.HTTP_TIMEOUT_MS) });
      this.activo = DETENER;
      this.emitir({ tipo: "respuesta", comando: DETENER, seq, simulada: false, datos });
    } catch (error) {
      this.emitir({ tipo: "error", comando: DETENER, seq, error,
        mensaje: "STOP no confirmado por la API: no se puede afirmar que se haya detenido" });
    }
  }

  simular(comando, motivo) {
    const seq = ++this.seq;
    if (comando === DETENER) {
      this.seqUltimoStop = seq;
      this.ultimoDetenerT = this.ahora();
    }
    this.emitir({ tipo: "solicitud", comando, motivo, seq, simulada: true });
    if (!ACCIONES_PUNTUALES.has(comando)) this.activo = comando;
    this.emitir({ tipo: "respuesta", comando, seq, simulada: true, datos: null });
    return Promise.resolve();
  }

  async bajar(destino, motivo) {
    const estabaEnviando = this.estado === ESTADOS.ARMADO || this.estado === ESTADOS.ENVIANDO;
    const habiaAlgo = this.hayMovimiento() || Boolean(this.pendiente);
    if (this.pendiente) {
      this.seqUltimoStop = this.seq + 1; // cualquier respuesta pendiente queda como tardía
      this.pendiente.abortador.abort();
      this.pendiente = null;
    }
    this.cambiarEstado(destino, motivo);
    if (estabaEnviando && habiaAlgo) await this.detenerDirecto(motivo);
    this.reiniciarSeguimiento(true);
  }

  reiniciarSeguimiento(esperarNeutro) {
    this.activo = null;
    this.candidato = null;
    this.historial = [];
    this.decisionEfectiva = null;
    this.ultimaLecturaT = null;
    this.esperandoNeutro = esperarNeutro;
  }

  cambiarEstado(estado, motivo) {
    const anterior = this.estado;
    this.estado = estado;
    if (anterior !== estado) this.emitir({ tipo: "estado", estado, anterior, motivo });
  }

  emitir(evento) {
    try {
      this.alEvento({ ...evento, t: this.ahora() });
    } catch {
      /* la UI no debe poder romper el control */
    }
  }
}
