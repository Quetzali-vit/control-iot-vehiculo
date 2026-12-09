// Visor Three.js del gemelo: escena, cámara, luces, sombras, suelo, OrbitControls,
// tamaño del contenedor, pantalla completa y un ÚNICO bucle requestAnimationFrame
// con delta de tiempo acotado.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export class VisorGemelo {
  static DELTA_MAX_S = 0.1;    // tras una pausa (pestaña oculta) no se "salta" el modelo

  #contenedor;
  #renderer;
  #camara;
  #escena;
  #controles;
  #alPaso;
  #idFrame = 0;
  #anterior = 0;
  #observador;
  #objetivo = null;
  #seguir = true;
  #fps = { cuadros: 0, desde: 0, valor: 0 };
  #despuesDeDibujar = [];

  /**
   * @param {HTMLElement} contenedor
   * @param {(dt: number, ahoraMs: number) => void} alPaso  avance de la cinemática por cuadro
   */
  constructor(contenedor, alPaso) {
    this.#contenedor = contenedor;
    this.#alPaso = alPaso;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = "gem-lienzo";
    renderer.domElement.setAttribute("aria-label", "Modelo 3D de la excavadora");
    renderer.domElement.setAttribute("role", "img");
    contenedor.prepend(renderer.domElement);
    this.#renderer = renderer;

    const escena = new THREE.Scene();
    escena.background = new THREE.Color("#0b1020");
    escena.fog = new THREE.Fog("#0b1020", 2.2, 6);
    this.#escena = escena;

    const camara = new THREE.PerspectiveCamera(40, 1, 0.01, 50);
    this.#camara = camara;

    // Luces: cielo/suelo + sol con sombra + relleno
    escena.add(new THREE.HemisphereLight("#cfe3ff", "#2a2418", 1.1));
    const sol = new THREE.DirectionalLight("#fff4e0", 2.4);
    sol.position.set(0.9, 1.6, 0.7);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.camera.near = 0.1;
    sol.shadow.camera.far = 5;
    const lado = 0.8;
    Object.assign(sol.shadow.camera, { left: -lado, right: lado, top: lado, bottom: -lado });
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.01;
    escena.add(sol, sol.target);
    this.sol = sol;
    const relleno = new THREE.DirectionalLight("#9fc3ff", 0.6);
    relleno.position.set(-1, 0.6, -0.8);
    escena.add(relleno);

    // Suelo con sombras + cuadrícula de 10 cm (sirve de escala)
    const suelo = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.MeshStandardMaterial({ color: "#1a2032", roughness: 0.95 }));
    suelo.rotation.x = -Math.PI / 2;
    suelo.receiveShadow = true;
    escena.add(suelo);
    const rejilla = new THREE.GridHelper(6, 60, "#3a4566", "#252d45");
    rejilla.position.y = 0.0005;
    escena.add(rejilla);

    const controles = new OrbitControls(camara, renderer.domElement);
    controles.enableDamping = true;
    controles.dampingFactor = 0.08;
    controles.minDistance = 0.18;
    controles.maxDistance = 3.5;
    controles.maxPolarAngle = Math.PI * 0.495;   // no se mete bajo el suelo
    controles.addEventListener("start", () => { this.#seguir = false; });
    this.#controles = controles;

    this.restablecerVista();
    this.#observador = new ResizeObserver(() => this.#ajustarTamano());
    this.#observador.observe(contenedor);
    this.#ajustarTamano();
  }

  get escena() { return this.#escena; }
  get fps() { return this.#fps.valor; }
  get triangulos() { return this.#renderer.info.render.triangles; }

  agregar(objeto, objetivo) {
    this.#escena.add(objeto);
    this.#objetivo = objetivo || objeto;
  }

  /** Se llama una vez después del siguiente dibujo (para medir latencia evento → pantalla). */
  alDibujar(fn) {
    this.#despuesDeDibujar.push(fn);
  }

  /** Vuelve la CÁMARA a su lugar (no toca el modelo ni la unidad física). */
  restablecerVista() {
    this.#seguir = true;
    const c = this.#centro();
    this.#camara.position.set(c.x + 0.62, 0.38, c.z + 0.55);
    this.#controles.target.set(c.x + 0.05, 0.09, c.z);
    this.#controles.update();
  }

  /** Acerca o aleja la cámara (botones + / −; la rueda y el pellizco también sirven). */
  zoom(factor) {
    const c = this.#controles;
    const dir = this.#camara.position.clone().sub(c.target);
    const largo = Math.min(c.maxDistance, Math.max(c.minDistance, dir.length() * factor));
    this.#camara.position.copy(c.target).add(dir.setLength(largo));
    c.update();
  }

  pantallaCompletaDisponible() {
    return Boolean(document.fullscreenEnabled && this.#contenedor.requestFullscreen);
  }

  async alternarPantallaCompleta() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await this.#contenedor.requestFullscreen({ navigationUI: "hide" });
  }

  iniciar() {
    if (this.#idFrame) return;               // nunca dos bucles
    this.#anterior = performance.now();
    this.#fps.desde = this.#anterior;
    const bucle = (t) => {
      this.#idFrame = requestAnimationFrame(bucle);
      let dt = (t - this.#anterior) / 1000;
      this.#anterior = t;
      if (!(dt > 0)) dt = 0;
      dt = Math.min(dt, VisorGemelo.DELTA_MAX_S);
      this.#alPaso(dt, Date.now());
      if (this.#seguir && this.#objetivo) this.#seguirObjetivo();
      this.#controles.update();
      this.#renderer.render(this.#escena, this.#camara);
      this.#contarFps(t);
      if (this.#despuesDeDibujar.length) {
        const pendientes = this.#despuesDeDibujar.splice(0);
        for (const fn of pendientes) fn(performance.now());
      }
    };
    this.#idFrame = requestAnimationFrame(bucle);
  }

  detener() {
    cancelAnimationFrame(this.#idFrame);
    this.#idFrame = 0;
  }

  #contarFps(t) {
    const f = this.#fps;
    f.cuadros += 1;
    if (t - f.desde >= 1000) {
      f.valor = Math.round((f.cuadros * 1000) / (t - f.desde));
      f.cuadros = 0;
      f.desde = t;
    }
  }

  #centro() {
    const p = new THREE.Vector3();
    this.#objetivo?.getWorldPosition(p);
    return p;
  }

  // La cámara acompaña a la excavadora cuando avanza (hasta que la persona la mueva)
  #seguirObjetivo() {
    const p = this.#centro();
    const c = this.#controles;
    const dx = p.x + 0.05 - c.target.x;
    const dz = p.z - c.target.z;
    if (Math.abs(dx) + Math.abs(dz) < 1e-5) return;
    c.target.x += dx;
    c.target.z += dz;
    this.#camara.position.x += dx;
    this.#camara.position.z += dz;
    this.sol.position.set(p.x + 0.9, 1.6, p.z + 0.7);
    this.sol.target.position.copy(p);
  }

  #ajustarTamano() {
    const { clientWidth: w, clientHeight: h } = this.#contenedor;
    if (!w || !h) return;
    this.#renderer.setSize(w, h, false);
    this.#camara.aspect = w / h;
    this.#camara.updateProjectionMatrix();
  }

  destruir() {
    this.detener();
    this.#observador.disconnect();
    this.#controles.dispose();
    this.#renderer.dispose();
  }
}
