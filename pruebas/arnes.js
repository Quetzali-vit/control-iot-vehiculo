// Banco de pruebas de regresión de CONTROL.
//
// Carga la aplicación REAL (index.html + assets/js/app.js) con la API y el
// WebSocket SIMULADOS en el navegador, la recorre como lo haría una persona y
// graba: cada petición a la API (método, ruta y cuerpo) y el texto visible en
// cada paso. Se ejecuta antes y después de un cambio grande y las grabaciones
// deben salir idénticas. No usa contraseñas, ni el servidor, ni el carrito.
//
//   pruebas/arnes.html?rol=USUARIO     pruebas/arnes.html?rol=ADMIN

const ROL = new URLSearchParams(location.search).get("rol") || "USUARIO";
const API = "https://quetzali-iot.duckdns.org";

class DatosSimulados {
  static comandos = [
    ["AVANZAR", 1], ["RETROCEDER", 2], ["GIRAR_IZQUIERDA", 3], ["GIRAR_DERECHA", 4], ["SUBIR_BRAZO", 5],
    ["BAJAR_BRAZO", 6], ["CABINA_DERECHA", 7], ["CABINA_IZQUIERDA", 8], ["DETENER", 9], ["ENCENDER_APAGAR", 10],
    ["SONIDO", 12], ["LUZ", 13], ["AVANZAR_GIRO_IZQUIERDA", 14],
  ].map(([nombre, codigo], i) => ({ id_comando: 24 + i, id_vehiculo: 1, nombre, codigo, descripcion: null, activo: true }));

  static unidad(id, extra = {}) {
    return {
      id_vehiculo: id, nombre: id === 1 ? "string" : `Unidad prueba ${id}`, numero_serie: `UNI-000${id}`,
      estado_comercial: id === 1 ? "VENDIDO" : "DISPONIBLE", activo: true, microcontrolador: "ESP32",
      fecha_registro: "2026-11-01T10:00:00", id_modelo: 1, modelo: "Retroexcavadora IoT",
      id_propietario: id === 1 ? 3 : null, propietario: id === 1 ? "Segundo cliente" : null,
      correo_propietario: id === 1 ? "cliente2@iot.com" : null, conectado: false, comandos: 13, soporte_segundos: 0,
      ...extra,
    };
  }

  static usuarios = [
    { id_usuario: 1, nombre: "Administrador", correo: "admin@iot.com", telefono: null, rol: "ADMIN", activo: true, fecha_registro: "2026-11-01T10:00:00" },
    { id_usuario: 3, nombre: "Segundo cliente", correo: "cliente2@iot.com", telefono: "7710000000", rol: "USUARIO", activo: true, fecha_registro: "2026-11-02T10:00:00" },
  ];

  static modelos = [{ id_modelo: 1, nombre: "Retroexcavadora IoT", descripcion: "Retroexcavadora a escala", microcontrolador: "ESP32", precio: 7500, activo: true, fecha_registro: "2026-11-01T10:00:00", unidades: 2 }];

  static estado() {
    return { id_vehiculo: 1, vehiculo: "string", id_comando: 32, comando: "DETENER", codigo: 9, conectado: false, fecha_actualizacion: "2026-12-01T10:00:00" };
  }

  static historial() {
    return {
      id_vehiculo: 1, total_registrados: 2, devueltos: 2,
      movimientos: [
        { id_historial: 101, id_vehiculo: 1, id_comando: 24, comando: "AVANZAR", codigo: 1, origen: "WEB-CONTROL", fecha_hora: "2026-12-01T09:59:00" },
        { id_historial: 100, id_vehiculo: 1, id_comando: 32, comando: "DETENER", codigo: 9, origen: "WEB-CONTROL", fecha_hora: "2026-12-01T09:58:00" },
      ],
    };
  }

  static demos = [
    { id_demo: 5, id_vehiculo: 1, nombre: "Demo principal", descripcion: "De fábrica", activo: true, tipo: "FABRICA", id_propietario: null, movimientos: 3 },
    { id_demo: 16, id_vehiculo: 1, nombre: "Recorrido completo", descripcion: "Privada", activo: true, tipo: "PRIVADA", id_propietario: 3, movimientos: 11 },
  ];
}

/** API falsa: responde como el backend y avisa al WebSocket falso de cada movimiento. */
class ApiSimulada {
  constructor(registro) {
    this.registro = registro;
    this.idHistorial = 200;
  }

  responder(metodo, ruta, cuerpo) {
    const D = DatosSimulados;
    const p = ruta.replace(/\?.*$/, "");
    const get = metodo === "GET";
    if (get && p === "/") return [200, { api: "Vehículo IoT", estado: "Online", documentacion: "/docs" }];
    if (get && p === "/salud") return [200, { mensaje: "Conexión con Amazon RDS correcta" }];
    if (get && p === "/auth/yo") {
      const u = ROL === "ADMIN" ? D.usuarios[0] : D.usuarios[1];
      return [200, { ...u, invitado: false, id_vehiculo_invitado: null, segundos_restantes: null }];
    }
    if (get && p === "/mis-vehiculos") return [200, [D.unidad(1)]];
    if (get && p === "/vehiculos/1") return [200, { ...D.unidad(1), comandos: D.comandos, estado: D.estado(), demos: D.demos }];
    if (get && p === "/vehiculos/1/comandos") return [200, D.comandos];
    if (get && p === "/vehiculos/1/demos") return [200, D.demos];
    if (get && p === "/vehiculos/1/estado") return [200, D.estado()];
    if (get && p === "/vehiculos/1/historial") return [200, D.historial()];
    if (get && p === "/vehiculos/1/demos/ejecucion") return [200, { id_vehiculo: 1, en_ejecucion: false }];
    if (get && /^\/vehiculos\/1\/demos\/\d+\/movimientos$/.test(p)) {
      return [200, [{ id_demo_movimiento: 1, id_demo: 5, id_comando: 24, comando: "AVANZAR", codigo: 1, orden: 1, duracion_ms: 1500, pausa_ms: 300 }]];
    }
    if (metodo === "POST" && p === "/vehiculos/1/movimientos") {
      const c = D.comandos.find((x) => x.codigo === cuerpo?.codigo);
      if (!c) return [404, { detail: "No existe ese comando" }];
      const evento = { evento: "movimiento", id_vehiculo: 1, comando: c.nombre, codigo: c.codigo, id_comando: c.id_comando,
        origen: cuerpo.origen || "WEB-CONTROL", conectado: false, timestamp: "2026-12-01T10:00:00.000+00:00" };
      setTimeout(() => WebSocketSimulado.difundir(evento), 20);
      return [201, { mensaje: "Movimiento registrado y notificado", ...evento }];
    }
    if (metodo === "POST" && /^\/vehiculos\/1\/demos\/\d+\/ejecutar$/.test(p)) {
      const id = Number(p.split("/")[4]);
      setTimeout(() => WebSocketSimulado.difundir({ evento: "demo_inicio", id_vehiculo: 1, id_demo: id, demo: "Demo principal", total: 1, timestamp: "2026-12-01T10:00:01.000+00:00" }), 20);
      return [202, { mensaje: "DEMO iniciada", id_vehiculo: 1, id_demo: id, demo: "Demo principal", total_movimientos: 1, websocket: "/ws/vehiculos/1" }];
    }
    if (metodo === "POST" && p === "/vehiculos/1/demos/cancelar") {
      setTimeout(() => WebSocketSimulado.difundir({ evento: "demo_cancelada", id_vehiculo: 1, timestamp: "2026-12-01T10:00:02.000+00:00" }), 20);
      return [200, { mensaje: "DEMO 5 cancelada" }];
    }
    // ----- Administración -----
    if (get && p === "/admin/metricas") {
      return [200, { modelos: 1, unidades: 2, vendidas: 1, disponibles: 1, exhibicion: 0, clientes: 1, demos: 2, demos_fabrica: 1, conectadas: 0, pruebas_activas: 0, movimientos_totales: 950 }];
    }
    if (get && p === "/admin/unidades") return [200, [D.unidad(1), D.unidad(7)]];
    if (get && p === "/admin/usuarios") return [200, D.usuarios];
    if (get && p === "/admin/modelos") return [200, D.modelos];
    if (get && p === "/admin/auditoria") {
      return [200, [{ id_auditoria: 9, fecha_hora: "2026-12-01T09:00:00", id_usuario: 1, actor: "admin@iot.com", accion: "LOGIN", recurso: "sesion", id_recurso: "1", resultado: "OK", detalle: null }]];
    }
    if (get && p === "/admin/sesiones") {
      return [200, { inicio_de_sesion: [{ id_sesion: 1, id_usuario: 1, nombre: "Administrador", correo: "admin@iot.com", rol: "ADMIN", segundos_restantes: 3600 }], pruebas_de_invitado: [] }];
    }
    if (get && p === "/admin/clientes/3/cuenta") {
      return [200, { usuario: D.usuarios[1], carritos: [D.unidad(1)], sesiones_activas: [], bitacora: [] }];
    }
    if (get && p === "/admin/modelos/1/comandos") {
      return [200, { id_modelo: 1, unidades: 2, comandos: D.comandos.map((c) => ({ nombre: c.nombre, codigo: c.codigo, descripcion: null, unidades_con_comando: 2, unidades_habilitado: 2, unidades_totales: 2 })) }];
    }
    return [404, { detail: `Ruta no simulada: ${metodo} ${p}` }];
  }

  /** Servicio de voz simulado: reglas mínimas con el mismo contrato que /voice/interpret. */
  static async voz(formulario, registro) {
    const texto = String(formulario.get("texto") ?? "").toLowerCase();
    registro.push(`POST /voice/interpret texto=${texto}`);
    await new Promise((r) => setTimeout(r, 30));
    const base = { transcripcion: texto, proveedor: "groq", modelo: "simulado", latencia_ms: 30, motivo: null };
    const r = (extra) => new Response(JSON.stringify({ ...base, ...extra }), { status: 200, headers: { "Content-Type": "application/json" } });
    if (!/\bcarrito\b/.test(texto)) return r({ valido: false, codigo: null, duracion_ms: 500, motivo: "No dijiste «carrito»" });
    if (/alto|detente/.test(texto)) return r({ valido: true, codigo: "DETENER", duracion_ms: 500 });
    if (/cuadrado/.test(texto)) return r({ valido: true, codigo: "RUTINA_CUADRADO", duracion_ms: 700 });
    if (/tri[aá]ngulo/.test(texto)) {
      const pasos = [0, 1, 2].flatMap(() => [{ comando: "AVANZAR", ms: 1500 }, { comando: "GIRAR_DERECHA", grados: 120 }]);
      return r({ valido: true, codigo: "SECUENCIA", duracion_ms: 700, titulo: "Triángulo", pasos });
    }
    if (/bocina|sonido/.test(texto)) return r({ valido: true, codigo: "SONIDO", duracion_ms: 500 });
    if (/avanza|adelante/.test(texto)) return r({ valido: true, codigo: "AVANZAR", duracion_ms: 1000 });
    if (/vuela/.test(texto)) return r({ valido: false, codigo: null, duracion_ms: 500, motivo: "No puedo volar: solo avanzo, giro y muevo la pala." });
    return r({ valido: false, codigo: null, duracion_ms: 500, motivo: "La IA no reconoció una orden del catálogo" });
  }

  instalar() {
    const api = this;
    window.fetch = async (url, opciones = {}) => {
      const ruta = String(url).replace(API, "");
      const metodo = opciones.method || "GET";
      if (String(url).includes("/voice/interpret")) return ApiSimulada.voz(opciones.body, api.registro);
      if (String(url).includes("rutinas.json")) {
        const pasos = [["AVANZAR", 1500], ["GIRAR_DERECHA", { grados: 90 }]];
        return new Response(JSON.stringify({ version: 2, rutinas: [{ nombre: "RUTINA_CUADRADO", titulo: "Hacer un cuadrado", pasos: [...pasos, ...pasos, ...pasos, ...pasos] }] }), { status: 200 });
      }
      const cuerpo = opciones.body ? JSON.parse(opciones.body) : undefined;
      api.registro.push(`${metodo} ${ruta}${cuerpo ? " " + JSON.stringify(cuerpo) : ""}`);
      await new Promise((r) => setTimeout(r, 5));
      const [status, datos] = api.responder(metodo, ruta, cuerpo);
      return new Response(JSON.stringify(datos), { status, headers: { "Content-Type": "application/json" } });
    };
  }
}

/** WebSocket falso: manda estado_actual al abrir y responde "pong" al "ping". */
class WebSocketSimulado extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static abiertos = new Set();
  static registro = null;

  static difundir(evento) {
    for (const ws of WebSocketSimulado.abiertos) ws.recibir(evento);
  }

  constructor(url) {
    super();
    this.url = url;
    this.readyState = WebSocketSimulado.CONNECTING;
    WebSocketSimulado.registro.push(`WS abrir ${url.replace(/token=[^&]+/, "token=***")}`);
    setTimeout(() => {
      this.readyState = WebSocketSimulado.OPEN;
      WebSocketSimulado.abiertos.add(this);
      this.disparar("open", new Event("open"));
      this.recibir({ evento: "estado_actual", ...DatosSimulados.estado(), timestamp: "2026-12-01T10:00:00.000+00:00" });
    }, 10);
  }

  recibir(datos) {
    if (this.readyState !== WebSocketSimulado.OPEN) return;
    this.disparar("message", new MessageEvent("message", { data: JSON.stringify(datos) }));
  }

  send(texto) {
    if (texto === "ping") setTimeout(() => this.recibir({ evento: "pong", id_vehiculo: 1, timestamp: "x" }), 5);
  }

  close(code = 1000) {
    if (this.readyState === WebSocketSimulado.CLOSED) return;
    this.readyState = WebSocketSimulado.CLOSED;
    WebSocketSimulado.abiertos.delete(this);
    WebSocketSimulado.registro.push(`WS cerrar ${code}`);
    this.disparar("close", new CloseEvent("close", { code, wasClean: true }));
  }

  disparar(tipo, evento) {
    this.dispatchEvent(evento);
    this[`on${tipo}`]?.(evento);
  }
}

/** Recorre la app y toma «fotos» de texto en cada paso. */
class Recorrido {
  constructor() {
    this.registro = [];
    this.fotos = {};
  }

  static esperar(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  /** Texto visible normalizado (sin horas ni fechas, que cambian en cada corrida). */
  static texto(selector) {
    const nodo = document.querySelector(selector);
    if (!nodo) return "(no existe)";
    return nodo.innerText
      .replace(/\b\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/gi, "HH:MM")
      .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "DD/MM/AAAA")
      .replace(/hace \d+ ?\w*/gi, "hace N")
      .replace(/\s+\n/g, "\n").trim();
  }

  static leerReferencias() {
    try {
      return JSON.parse(window.name || "{}");
    } catch {
      return {};
    }
  }

  /** Diferencias entre dos grabaciones (vacío = idénticas). */
  static comparar(ref, act) {
    const dif = [];
    for (const k of new Set([...Object.keys(ref), ...Object.keys(act)])) {
      const a = ref[k];
      const b = act[k];
      if (!a || !b) {
        dif.push(`${k}: falta en la ${a ? "nueva" : "referencia"}`);
        continue;
      }
      if (JSON.stringify(a.peticiones) !== JSON.stringify(b.peticiones)) {
        dif.push(`${k} peticiones: ${JSON.stringify(a.peticiones)} ≠ ${JSON.stringify(b.peticiones)}`);
      }
      for (const s of Object.keys(a.texto)) {
        const x = a.texto[s];
        const y = b.texto[s] || "";
        if (x === y) continue;
        let i = 0;
        while (x[i] === y[i]) i += 1;
        dif.push(`${k} ${s}: «${x.slice(Math.max(0, i - 30), i + 50)}» ≠ «${y.slice(Math.max(0, i - 30), i + 50)}»`);
      }
    }
    return dif;
  }

  foto(nombre, selectores) {
    this.fotos[nombre] = {
      peticiones: this.registro.splice(0),
      texto: Object.fromEntries(selectores.map((s) => [s, Recorrido.texto(s)])),
    };
  }

  static tecla(elemento, key, tipo = "keydown") {
    elemento.dispatchEvent(new KeyboardEvent(tipo, { key, code: key, bubbles: true, cancelable: true }));
  }

  static clic(selector) {
    const e = typeof selector === "string" ? document.querySelector(selector) : selector;
    if (!e) throw new Error(`No existe ${selector}`);
    e.click();
  }

  async ejecutar() {
    const VISTA = ["#app", "#nav"];
    await Recorrido.esperar(1500);
    this.foto("1-arranque", VISTA);

    // Joystick de tracción con teclado: flecha arriba sostenida y soltar
    const joy = document.querySelector("#joystick");
    joy.focus();
    Recorrido.tecla(joy, "ArrowUp");
    await Recorrido.esperar(400);
    Recorrido.tecla(joy, "ArrowUp", "keyup");
    await Recorrido.esperar(400);
    this.foto("2-joystick-traccion", ["#vista-control"]);

    // Joystick de brazo
    const brazo = document.querySelector("#joystick-brazo");
    brazo.focus();
    Recorrido.tecla(brazo, "KeyI");
    await Recorrido.esperar(300);
    Recorrido.tecla(brazo, "KeyI", "keyup");
    await Recorrido.esperar(400);
    this.foto("3-joystick-brazo", ["#vista-control"]);

    // Botones de funciones (encender, sonido…)
    for (const b of [...document.querySelectorAll("#botones button")].slice(0, 2)) {
      b.click();
      await Recorrido.esperar(300);
    }
    this.foto("4-botones", ["#vista-control"]);

    // DETENER por botón y por tecla Esc
    Recorrido.clic("#btn-detener");
    await Recorrido.esperar(400);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Recorrido.esperar(400);
    this.foto("5-detener", ["#vista-control"]);

    // DEMO: elegir, iniciar y cancelar
    const sel = document.querySelector("#sel-demo");
    if (sel && !sel.disabled && sel.options.length > 1) {
      sel.value = sel.options[1].value;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await Recorrido.esperar(200);
      Recorrido.clic("#btn-demo-iniciar");
      await Recorrido.esperar(500);
      this.foto("6-demo-iniciada", ["#vista-control"]);
      Recorrido.clic("#btn-demo-cancelar");
      await Recorrido.esperar(500);
    }
    this.foto("7-demo-cancelada", ["#vista-control"]);

    // Vistas del menú inferior
    for (const item of document.querySelectorAll(".nav-item[data-ir]")) {
      if (item.hidden) continue;
      item.click();
      await Recorrido.esperar(700);
      this.foto(`8-vista-${item.dataset.ir}`, ["main"]);
    }

    // Administración: cada pestaña y una ventana de detalle
    if (ROL === "ADMIN") {
      document.querySelector('.nav-item[data-ir="admin"]')?.click();
      await Recorrido.esperar(600);
      for (const tab of document.querySelectorAll(".admin-tab")) {
        tab.click();
        await Recorrido.esperar(700);
        this.foto(`9-admin-${tab.dataset.pestana}`, ["#admin-contenedor"]);
      }
      document.querySelector('.admin-tab[data-pestana="unidades"]')?.click();
      await Recorrido.esperar(700);
      const editar = document.querySelector("#admin-contenedor .btn-icono");
      if (editar) {
        editar.click();
        await Recorrido.esperar(500);
        this.foto("10-admin-editar-unidad", [".ventana-admin"]);
        document.querySelector(".ventana-admin")?.close();
      }
    }

    // Ventana de gestos: abrir y cerrar (sin cámara)
    document.querySelector('.nav-item[data-ir="control"]')?.click();
    await Recorrido.esperar(400);
    document.querySelector("#btn-gestos")?.click();
    await Recorrido.esperar(400);
    this.foto("11-gestos", [".gestos-ventana"]);

    window.__arnes = { rol: ROL, fotos: this.fotos };
    // window.name sobrevive a recargar la pestaña: ahí vive la grabación de referencia
    const referencias = Recorrido.leerReferencias();
    if (new URLSearchParams(location.search).has("referencia")) {
      referencias[ROL] = this.fotos;
      window.name = JSON.stringify(referencias);
      window.__dif = "referencia guardada";
    } else {
      window.__dif = referencias[ROL] ? Recorrido.comparar(referencias[ROL], this.fotos) : "sin referencia";
    }
    // Para guardar la grabación: se descarga como JSON al pedirlo con ?guardar=1
    if (new URLSearchParams(location.search).has("guardar")) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(window.__arnes, null, 1)], { type: "application/json" }));
      a.download = `arnes-${ROL}.json`;
      a.click();
    }
    document.title = "LISTO";
  }
}

// ----- Arranque del banco -----
// index.html se lee ANTES de reemplazar fetch por la API simulada
const html = await (await fetch("../index.html", { cache: "no-store" })).text();
const recorrido = new Recorrido();
WebSocketSimulado.registro = recorrido.registro;
new ApiSimulada(recorrido.registro).instalar();
window.WebSocket = WebSocketSimulado;
localStorage.clear();
sessionStorage.clear();
localStorage.setItem("control-iot:sesion", JSON.stringify({
  token: "token-de-prueba-0123456789abcdef", tipo: "usuario",
  usuario: ROL === "ADMIN"
    ? { id_usuario: 1, nombre: "Administrador", correo: "admin@iot.com", rol: "ADMIN" }
    : { id_usuario: 3, nombre: "Segundo cliente", correo: "cliente2@iot.com", rol: "USUARIO" },
}));
localStorage.setItem("control-iot:vehiculo", "1");

const doc = new DOMParser().parseFromString(html, "text/html");
for (const enlace of doc.querySelectorAll('link[rel="stylesheet"]')) {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = new URL(enlace.getAttribute("href"), new URL("../", location.href)).href;
  document.head.append(l);
}
document.body.innerHTML = doc.body.innerHTML.replace(/<script[\s\S]*?<\/script>/gi, "");
await import("../assets/js/app.js");
recorrido.ejecutar().catch((e) => {
  window.__arnes = { error: e.message, fotos: recorrido.fotos };
  document.title = "ERROR";
});
