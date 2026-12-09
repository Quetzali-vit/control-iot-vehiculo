// Modelo 3D articulado de la excavadora (práctica 5.4), construido con grupos
// Three.js equivalentes a un GLB (sin archivo externo que descargar).
//
// Jerarquía (nombres estables, buscables con getObjectByName):
//   excavadora
//   └─ chassis
//      ├─ track_left   (orugas, ruedas, catarina y tensor)
//      ├─ track_right
//      └─ turret_pivot (giro vertical de la plataforma)
//         ├─ turret (plataforma, contrapeso, motor) · cabin
//         └─ boom_pivot (pasador del brazo principal)
//            ├─ boom
//            └─ stick_pivot (pasador del brazo secundario)
//               ├─ stick
//               └─ bucket_pivot (pasador del cucharón)
//                  └─ bucket
// Cada pivote está en el CENTRO DEL PASADOR, no en el centro de la pieza.
// Ejes: +X al frente, +Y arriba, +Z a la derecha. Unidades: metros.
import * as THREE from "three";
import { APARIENCIA, m } from "./twin-config.js";

export const NODOS = Object.freeze(["excavadora", "chassis", "track_left", "track_right", "turret_pivot",
  "turret", "cabin", "boom_pivot", "boom", "stick_pivot", "stick", "bucket_pivot", "bucket"]);

// ---------------------------------------------------------------------------
// Materiales PBR
// ---------------------------------------------------------------------------
function materiales() {
  const pbr = (color, metalness, roughness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  return {
    carroceria: pbr(APARIENCIA.carroceria, 0.15, 0.42),
    carroceriaOscura: pbr(new THREE.Color(APARIENCIA.carroceria).multiplyScalar(0.72), 0.15, 0.5),
    contrapeso: pbr(APARIENCIA.contrapeso, 0.35, 0.55),
    oruga: pbr(APARIENCIA.oruga, 0.1, 0.92),
    eslabon: pbr("#2a2b30", 0.55, 0.6),
    metal: pbr(APARIENCIA.metal, 0.85, 0.32),
    cucharon: pbr(APARIENCIA.cucharon, 0.6, 0.45),
    diente: pbr("#c9ccd2", 0.9, 0.25),
    piston: pbr(APARIENCIA.piston, 1.0, 0.12),
    cilindro: pbr("#24262b", 0.5, 0.45),
    cristal: new THREE.MeshPhysicalMaterial({ color: APARIENCIA.cristal, metalness: 0, roughness: 0.05,
      transmission: 0.35, transparent: true, opacity: 0.55, clearcoat: 1 }),
    goma: pbr("#141518", 0, 0.95),
    faro: pbr("#fff6d0", 0, 0.3, { emissive: "#ffe9a0", emissiveIntensity: 0.6 }),
  };
}

function malla(geometria, material, nombre) {
  const mesh = new THREE.Mesh(geometria, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (nombre) mesh.name = nombre;
  return mesh;
}

/** Perfil 2D (en XY) extruido a lo ancho (Z), centrado en Z. */
function extruir(forma, ancho, bisel = 0.002) {
  const g = new THREE.ExtrudeGeometry(forma, { depth: ancho, bevelEnabled: bisel > 0, bevelSize: bisel,
    bevelThickness: bisel, bevelSegments: 2, curveSegments: 16 });
  g.translate(0, 0, -ancho / 2);
  return g;
}

function rectRedondeado(ancho, alto, radio) {
  const s = new THREE.Shape();
  const x = -ancho / 2;
  const y = -alto / 2;
  s.moveTo(x + radio, y);
  s.lineTo(x + ancho - radio, y);
  s.quadraticCurveTo(x + ancho, y, x + ancho, y + radio);
  s.lineTo(x + ancho, y + alto - radio);
  s.quadraticCurveTo(x + ancho, y + alto, x + ancho - radio, y + alto);
  s.lineTo(x + radio, y + alto);
  s.quadraticCurveTo(x, y + alto, x, y + alto - radio);
  s.lineTo(x, y + radio);
  s.quadraticCurveTo(x, y, x + radio, y);
  return s;
}

function textura(texto, colorFondo, colorTexto) {
  const lienzo = document.createElement("canvas");
  lienzo.width = 512;
  lienzo.height = 96;
  const c = lienzo.getContext("2d");
  c.fillStyle = colorFondo;
  c.fillRect(0, 0, 512, 96);
  c.fillStyle = colorTexto;
  c.font = "bold 58px 'Barlow Condensed', 'Arial Narrow', sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(texto, 256, 52);
  const t = new THREE.CanvasTexture(lienzo);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// Oruga: banda de estadio + zapatas instanciadas que recorren el perímetro
// ---------------------------------------------------------------------------
class Oruga {
  constructor(nombre, mat, lado) {
    const L = m("largoOruga");
    const H = m("altoOruga");
    const W = m("anchoOruga");
    this.r = H / 2;
    this.recto = L - H;
    this.perimetro = 2 * this.recto + 2 * Math.PI * this.r;
    this.grupo = new THREE.Group();
    this.grupo.name = nombre;
    this.grupo.position.set(0, this.r, lado * m("separacionOrugas") / 2);

    // Bastidor interior (amarillo) que sostiene las ruedas
    const bastidor = malla(extruir(rectRedondeado(this.recto + this.r * 0.9, H * 0.42, H * 0.12), W * 0.5, 0.001),
      mat.carroceriaOscura, `${nombre}_frame`);
    bastidor.position.z = -lado * W * 0.05;
    this.grupo.add(bastidor);

    // Banda de goma
    const banda = new THREE.Shape();
    banda.absarc(this.recto / 2, 0, this.r, -Math.PI / 2, Math.PI / 2, false);
    banda.absarc(-this.recto / 2, 0, this.r, Math.PI / 2, Math.PI * 1.5, false);
    const hueco = new THREE.Path();
    const ri = this.r * 0.78;
    hueco.absarc(this.recto / 2, 0, ri, -Math.PI / 2, Math.PI / 2, false);
    hueco.absarc(-this.recto / 2, 0, ri, Math.PI / 2, Math.PI * 1.5, false);
    banda.holes.push(hueco);
    this.grupo.add(malla(extruir(banda, W * 0.96, 0.0015), mat.goma, `${nombre}_belt`));

    // Zapatas (garras) que se desplazan con la velocidad de la oruga
    this.paso = 0.0105;
    this.cantidad = Math.floor(this.perimetro / this.paso);
    this.paso = this.perimetro / this.cantidad;
    const zapata = new THREE.BoxGeometry(this.paso * 0.62, 0.0034, W);
    this.zapatas = new THREE.InstancedMesh(zapata, mat.eslabon, this.cantidad);
    this.zapatas.name = `${nombre}_shoes`;
    this.zapatas.castShadow = true;
    this.zapatas.receiveShadow = true;
    this.grupo.add(this.zapatas);

    // Catarina (atrás), tensor (adelante) y ruedas de apoyo, con tornillos
    this.ruedas = [];
    const rueda = (x, y, radio, conDientes) => {
      const g = new THREE.Group();
      g.position.set(x, y, 0);
      g.add(malla(new THREE.CylinderGeometry(radio, radio, W * 0.82, 24).rotateX(Math.PI / 2), mat.metal));
      g.add(malla(new THREE.CylinderGeometry(radio * 0.42, radio * 0.42, W * 0.9, 12).rotateX(Math.PI / 2), mat.carroceria));
      for (let i = 0; i < 5; i++) {         // tornillos del cubo
        const a = (i / 5) * Math.PI * 2;
        const perno = malla(new THREE.CylinderGeometry(radio * 0.08, radio * 0.08, W * 0.94, 6).rotateX(Math.PI / 2), mat.metal);
        perno.position.set(Math.cos(a) * radio * 0.62, Math.sin(a) * radio * 0.62, 0);
        g.add(perno);
      }
      if (conDientes) {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const d = malla(new THREE.BoxGeometry(radio * 0.28, radio * 0.28, W * 0.5), mat.metal);
          d.position.set(Math.cos(a) * radio, Math.sin(a) * radio, 0);
          d.rotation.z = a;
          g.add(d);
        }
      }
      g.userData.radio = radio;
      this.grupo.add(g);
      this.ruedas.push(g);
    };
    rueda(-this.recto / 2, 0, ri * 0.92, true);
    rueda(this.recto / 2, 0, ri * 0.85, false);
    const n = Math.max(2, Math.round(m("ruedasPorOruga")));
    for (let i = 0; i < n; i++) {
      const x = -this.recto / 2 + (this.recto * (i + 0.5)) / n;
      rueda(x, -this.r + ri * 0.42 + 0.004, ri * 0.4, false);
    }

    this.avance = 0;
    this.#acomodar();
  }

  /** Punto y ángulo sobre el perímetro (s en metros, 0 = abajo, inicio del tramo recto). */
  #sobrePerimetro(s) {
    const { recto, r } = this;
    let d = ((s % this.perimetro) + this.perimetro) % this.perimetro;
    if (d < recto) return { x: -recto / 2 + d, y: -r, a: 0 };
    d -= recto;
    const arco = Math.PI * r;
    if (d < arco) {
      const t = d / r - Math.PI / 2;
      return { x: recto / 2 + Math.cos(t) * r, y: Math.sin(t) * r, a: t + Math.PI / 2 };
    }
    d -= arco;
    if (d < recto) return { x: recto / 2 - d, y: r, a: Math.PI };
    d -= recto;
    const t = d / r + Math.PI / 2;
    return { x: -recto / 2 + Math.cos(t) * r, y: Math.sin(t) * r, a: t + Math.PI / 2 };
  }

  #acomodar() {
    const aux = new THREE.Object3D();
    for (let i = 0; i < this.cantidad; i++) {
      const p = this.#sobrePerimetro(i * this.paso + this.avance);
      aux.position.set(p.x, p.y, 0);
      aux.rotation.set(0, 0, p.a);
      aux.updateMatrix();
      this.zapatas.setMatrixAt(i, aux.matrix);
    }
    this.zapatas.instanceMatrix.needsUpdate = true;
  }

  /** La banda avanza s metros (adelante = la parte de abajo va hacia atrás). */
  fijarAvance(s) {
    if (s === this.s) return;
    this.s = s;
    this.avance = -s;
    this.#acomodar();
    for (const g of this.ruedas) g.rotation.z = -s / g.userData.radio;
  }
}

// ---------------------------------------------------------------------------
// Pistón visual entre dos anclajes (cilindro fijo + vástago que se extiende)
// ---------------------------------------------------------------------------
class Piston {
  constructor(padre, anclaA, anclaB, radio, mat) {
    this.padre = padre;
    this.a = anclaA;
    this.b = anclaB;
    this.cilindro = malla(new THREE.CylinderGeometry(radio, radio, 1, 14), mat.cilindro);
    this.vastago = malla(new THREE.CylinderGeometry(radio * 0.55, radio * 0.55, 1, 12), mat.piston);
    padre.add(this.cilindro, this.vastago);
    this.pA = new THREE.Vector3();
    this.pB = new THREE.Vector3();
    this.eje = new THREE.Vector3(0, 1, 0);
  }

  actualizar() {
    this.a.getWorldPosition(this.pA);
    this.b.getWorldPosition(this.pB);
    this.padre.worldToLocal(this.pA);
    this.padre.worldToLocal(this.pB);
    const dir = this.pB.clone().sub(this.pA);
    const largo = dir.length();
    if (largo < 1e-6) return;
    dir.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(this.eje, dir);
    const lCil = largo * 0.58;
    const lVas = largo * 0.5;
    this.cilindro.quaternion.copy(q);
    this.cilindro.scale.set(1, lCil, 1);
    this.cilindro.position.copy(this.pA).addScaledVector(dir, lCil / 2);
    this.vastago.quaternion.copy(q);
    this.vastago.scale.set(1, lVas, 1);
    this.vastago.position.copy(this.pB).addScaledVector(dir, -lVas / 2);
  }
}

function ancla(padre, x, y, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  padre.add(o);
  return o;
}

// ---------------------------------------------------------------------------
// Construcción completa
// ---------------------------------------------------------------------------
export class ModeloExcavadora {
  constructor() {
    const mat = materiales();
    this.mat = mat;
    const raiz = new THREE.Group();
    raiz.name = "excavadora";
    this.raiz = raiz;

    // ===== Chasis =====
    const chassis = new THREE.Group();
    chassis.name = "chassis";
    raiz.add(chassis);
    const sep = m("separacionOrugas");
    const H = m("altoOruga");
    const centro = malla(new THREE.BoxGeometry(m("largoOruga") * 0.62, m("alturaChasis"), sep - m("anchoOruga") * 0.6),
      mat.carroceriaOscura, "chassis_body");
    centro.position.y = H * 0.62;
    chassis.add(centro);
    const anillo = malla(new THREE.CylinderGeometry(m("anchoPlataforma") * 0.36, m("anchoPlataforma") * 0.4,
      m("alturaGiro") - H * 0.62 - m("alturaChasis") / 2, 32), mat.contrapeso, "slew_ring");
    anillo.position.y = (m("alturaGiro") + H * 0.62 + m("alturaChasis") / 2) / 2;
    chassis.add(anillo);

    this.orugaL = new Oruga("track_left", mat, -1);
    this.orugaR = new Oruga("track_right", mat, 1);
    chassis.add(this.orugaL.grupo, this.orugaR.grupo);

    // ===== Plataforma giratoria =====
    const turretPivot = new THREE.Group();
    turretPivot.name = "turret_pivot";
    turretPivot.position.y = m("alturaGiro");
    chassis.add(turretPivot);
    const turret = new THREE.Group();
    turret.name = "turret";
    turretPivot.add(turret);

    const lp = m("largoPlataforma");
    const ap = m("anchoPlataforma");
    const hp = m("altoPlataforma");
    // Planta con la parte trasera redonda (contrapeso), extruida hacia arriba
    const planta = new THREE.Shape();
    planta.moveTo(lp * 0.42, -ap / 2);
    planta.lineTo(lp * 0.42, ap / 2);
    planta.lineTo(-lp * 0.3, ap / 2);
    planta.absarc(-lp * 0.3, 0, ap / 2, Math.PI / 2, Math.PI * 1.5, false);
    planta.lineTo(lp * 0.42, -ap / 2);
    const cuerpo = malla(new THREE.ExtrudeGeometry(planta, { depth: hp * 0.72, bevelEnabled: true, bevelSize: 0.004,
      bevelThickness: 0.004, bevelSegments: 3, curveSegments: 24 }).rotateX(-Math.PI / 2), mat.carroceria, "turret_body");
    cuerpo.scale.set(1, 1, 1);
    turret.add(cuerpo);
    // Contrapeso oscuro, abajo atrás
    const cp = new THREE.Shape();
    cp.absarc(-lp * 0.3, 0, ap / 2 + 0.002, Math.PI * 0.55, Math.PI * 1.45, false);
    cp.lineTo(-lp * 0.3 + Math.cos(Math.PI * 0.55) * ap * 0.38, 0);
    const contrapeso = malla(new THREE.ExtrudeGeometry(cp, { depth: hp * 0.5, bevelEnabled: false, curveSegments: 24 })
      .rotateX(-Math.PI / 2), mat.contrapeso, "counterweight");
    contrapeso.position.y = -0.001;
    turret.add(contrapeso);
    // Tapa del motor con rejillas
    const tapa = malla(new THREE.BoxGeometry(lp * 0.36, hp * 0.32, ap * 0.5), mat.carroceria, "engine_cover");
    tapa.position.set(-lp * 0.18, hp * 0.72 + hp * 0.16, ap * 0.18);
    turret.add(tapa);
    for (let i = 0; i < 5; i++) {
      const rejilla = malla(new THREE.BoxGeometry(lp * 0.3, 0.0012, 0.003), mat.contrapeso);
      rejilla.position.set(-lp * 0.18, hp * 1.04 + 0.0007, ap * 0.18 - ap * 0.18 + i * ap * 0.09);
      turret.add(rejilla);
    }
    // Escape
    const escape = malla(new THREE.CylinderGeometry(0.0045, 0.0045, hp * 0.6, 10), mat.contrapeso, "exhaust");
    escape.position.set(-lp * 0.08, hp * 1.2, ap * 0.32);
    turret.add(escape);
    // Calcomanía en ambos lados del contrapeso
    const texCalco = textura(APARIENCIA.calcomania, "#1d1f24", "#f2b31b");
    for (const lado of [-1, 1]) {
      const calco = new THREE.Mesh(new THREE.PlaneGeometry(lp * 0.42, hp * 0.22),
        new THREE.MeshStandardMaterial({ map: texCalco, roughness: 0.6 }));
      calco.position.set(-lp * 0.12, hp * 0.42, lado * (ap / 2 + 0.0045));
      calco.rotation.y = lado > 0 ? 0 : Math.PI;
      turret.add(calco);
    }

    // ===== Cabina (izquierda al frente) =====
    const ac = m("anchoCabina");
    const lc = m("largoCabina");
    const hc = m("altoCabina");
    const cabina = new THREE.Group();
    cabina.name = "cabin";
    cabina.position.set(lp * 0.42 - lc / 2 - 0.004, hp * 0.72, -ap / 2 + ac / 2 + 0.003);
    turret.add(cabina);
    const perfilCabina = new THREE.Shape();
    perfilCabina.moveTo(-lc / 2, 0);
    perfilCabina.lineTo(lc / 2, 0);
    perfilCabina.lineTo(lc / 2 - lc * 0.08, hc);
    perfilCabina.lineTo(-lc / 2, hc);
    perfilCabina.lineTo(-lc / 2, 0);
    cabina.add(malla(extruir(perfilCabina, ac, 0.003), mat.carroceria, "cabin_shell"));
    const techo = malla(new THREE.BoxGeometry(lc * 1.04, 0.004, ac * 1.06), mat.carroceriaOscura, "cabin_roof");
    techo.position.y = hc + 0.004;
    cabina.add(techo);
    // Ventanas: frente inclinado, lados y atrás
    const vFrente = malla(new THREE.PlaneGeometry(ac * 0.8, hc * 0.72), mat.cristal, "window_front");
    vFrente.position.set(lc / 2 - lc * 0.04 + 0.0035, hc * 0.55, 0);
    vFrente.rotation.set(0, Math.PI / 2, 0);
    vFrente.rotateX(-Math.atan2(lc * 0.08, hc));
    cabina.add(vFrente);
    for (const lado of [-1, 1]) {
      const v = malla(new THREE.PlaneGeometry(lc * 0.72, hc * 0.56), mat.cristal, `window_side_${lado < 0 ? "l" : "r"}`);
      v.position.set(0.002, hc * 0.6, lado * (ac / 2 + 0.0035));
      v.rotation.y = lado > 0 ? 0 : Math.PI;
      cabina.add(v);
    }
    const faro = malla(new THREE.BoxGeometry(0.004, 0.006, 0.012), mat.faro, "work_light");
    faro.position.set(lc / 2 - 0.002, hc + 0.012, ac * 0.3);
    cabina.add(faro);

    // ===== Brazo principal (boom) =====
    const zBrazo = ap * 0.12;
    const boomPivot = new THREE.Group();
    boomPivot.name = "boom_pivot";
    boomPivot.position.set(m("pasadorBrazoX"), m("pasadorBrazoY"), zBrazo);
    turretPivot.add(boomPivot);
    const L1 = m("brazoPrincipal");
    const grosor1 = Math.max(0.018, L1 * 0.13);
    const perfilBoom = new THREE.Shape();
    perfilBoom.moveTo(-grosor1 * 0.4, -grosor1 * 0.45);
    perfilBoom.quadraticCurveTo(L1 * 0.4, grosor1 * 0.25, L1 + grosor1 * 0.3, -grosor1 * 0.2);
    perfilBoom.lineTo(L1 + grosor1 * 0.3, grosor1 * 0.3);
    perfilBoom.quadraticCurveTo(L1 * 0.45, grosor1 * 1.7, -grosor1 * 0.4, grosor1 * 0.45);
    perfilBoom.lineTo(-grosor1 * 0.4, -grosor1 * 0.45);
    const boom = malla(extruir(perfilBoom, grosor1 * 0.9, 0.002), mat.carroceria, "boom");
    boomPivot.add(boom);
    boomPivot.add(this.#pasador(grosor1 * 1.2, mat));

    // ===== Brazo secundario (stick) =====
    const stickPivot = new THREE.Group();
    stickPivot.name = "stick_pivot";
    stickPivot.position.set(L1, 0, 0);
    boomPivot.add(stickPivot);
    const L2 = m("brazoSecundario");
    const grosor2 = grosor1 * 0.78;
    const perfilStick = new THREE.Shape();
    perfilStick.moveTo(-grosor2 * 1.1, grosor2 * 0.5);
    perfilStick.lineTo(L2, grosor2 * 0.22);
    perfilStick.lineTo(L2, -grosor2 * 0.22);
    perfilStick.lineTo(-grosor2 * 0.4, -grosor2 * 0.5);
    perfilStick.lineTo(-grosor2 * 1.1, grosor2 * 0.5);
    const stick = malla(extruir(perfilStick, grosor2 * 0.85, 0.0015), mat.carroceria, "stick");
    stickPivot.add(stick);
    stickPivot.add(this.#pasador(grosor2 * 1.15, mat));

    // ===== Cucharón (bucket) con dientes =====
    const bucketPivot = new THREE.Group();
    bucketPivot.name = "bucket_pivot";
    bucketPivot.position.set(L2, 0, 0);
    stickPivot.add(bucketPivot);
    const bucket = new THREE.Group();
    bucket.name = "bucket";
    bucketPivot.add(bucket);
    // Marco local del cucharón: +X del pasador hacia el filo, +Y hacia AFUERA (lado contrario a la
    // máquina). La concha curva queda por fuera y la BOCA mira hacia la máquina, como una
    // retroexcavadora real: el cucharón jala la tierra hacia la cabina.
    const lb = m("largoCucharon");
    const wb = m("anchoCucharon");
    const esp = 0.0028;                                        // grosor de la lámina
    const p0 = new THREE.Vector2(-0.002, 0.010);               // arranque junto al pasador
    const pc = new THREE.Vector2(lb * 0.45, lb * 1.05);        // panza (hacia afuera)
    const p2 = new THREE.Vector2(lb * 1.0, -lb * 0.32);        // filo (hacia la máquina)
    // Concha: banda curva con grosor (exterior → filo → interior → pasador)
    const concha = new THREE.Shape();
    concha.moveTo(p0.x, p0.y);
    concha.quadraticCurveTo(pc.x, pc.y, p2.x, p2.y);
    concha.lineTo(p2.x - esp, p2.y + esp * 0.4);
    concha.quadraticCurveTo(pc.x - esp * 0.5, pc.y - esp * 2.2, p0.x + esp, p0.y - esp);
    concha.lineTo(p0.x, p0.y);
    bucket.add(malla(extruir(concha, wb, 0.0008), mat.cucharon, "bucket_shell"));
    // Placas laterales en forma de D (cierran los costados; el frente queda abierto)
    const placa = new THREE.Shape();
    placa.moveTo(p0.x, p0.y);
    placa.quadraticCurveTo(pc.x, pc.y, p2.x, p2.y);
    placa.lineTo(p0.x + 0.004, p0.y - 0.008);
    placa.lineTo(p0.x, p0.y);
    for (const lado of [-1, 1]) {
      const p = malla(extruir(placa, 0.0018, 0), mat.cucharon, `bucket_side_${lado < 0 ? "l" : "r"}`);
      p.position.z = lado * (wb / 2 + 0.0009);
      bucket.add(p);
    }
    // Oreja de montaje sobre el pasador
    const oreja = malla(new THREE.BoxGeometry(0.012, 0.008, wb * 0.5), mat.cucharon, "bucket_ear");
    oreja.position.set(0.002, 0.004, 0);
    bucket.add(oreja);
    // Filo reforzado y dientes, apuntando en la dirección en que termina la concha
    const dir = p2.clone().sub(pc).normalize();
    const filo = malla(new THREE.BoxGeometry(0.006, 0.0025, wb * 1.02), mat.diente, "bucket_lip");
    filo.position.set(p2.x - dir.x * 0.002, p2.y - dir.y * 0.002, 0);
    filo.rotation.z = Math.atan2(dir.y, dir.x);
    bucket.add(filo);
    const nd = Math.max(2, Math.round(m("dientesCucharon")));
    for (let i = 0; i < nd; i++) {
      const diente = malla(new THREE.ConeGeometry(0.0032, 0.011, 8), mat.diente, `tooth_${i + 1}`);
      diente.rotation.z = Math.atan2(dir.y, dir.x) - Math.PI / 2;
      diente.position.set(p2.x + dir.x * 0.005, p2.y + dir.y * 0.005, -wb / 2 + (wb * (i + 0.5)) / nd);
      bucket.add(diente);
    }
    bucketPivot.add(this.#pasador(grosor2 * 1.1, mat));

    // ===== Pistones entre anclajes =====
    this.pistones = [
      // plataforma → panza del brazo principal
      new Piston(turretPivot, ancla(turretPivot, m("pasadorBrazoX") + 0.012, m("pasadorBrazoY") - 0.012, zBrazo),
        ancla(boomPivot, L1 * 0.42, -grosor1 * 0.05), grosor1 * 0.2, mat),
      // lomo del brazo principal → talón del secundario
      new Piston(turretPivot, ancla(boomPivot, L1 * 0.45, grosor1 * 0.85), ancla(stickPivot, -grosor2 * 1.0, grosor2 * 0.45),
        grosor2 * 0.2, mat),
      // brazo secundario → cucharón
      new Piston(turretPivot, ancla(stickPivot, grosor2 * 0.2, grosor2 * 0.4), ancla(bucketPivot, -0.002, 0.008),
        grosor2 * 0.16, mat),
    ];

    this.nodos = Object.fromEntries(NODOS.map((n) => [n, raiz.getObjectByName(n)]));
  }

  #pasador(largo, mat) {
    return malla(new THREE.CylinderGeometry(0.0035, 0.0035, largo, 12).rotateX(Math.PI / 2), mat.metal);
  }

  /** Copia la pose de la cinemática al modelo. */
  aplicarPose(cinematica) {
    const p = cinematica.pose;
    const n = this.nodos;
    n.excavadora.position.set(p.x, 0, p.z);
    n.excavadora.rotation.y = p.rumbo;
    n.turret_pivot.rotation.y = cinematica.radianes("turret");
    n.boom_pivot.rotation.z = cinematica.radianes("boom");
    n.stick_pivot.rotation.z = cinematica.radianes("stick");
    n.bucket_pivot.rotation.z = cinematica.radianes("bucket");
    this.orugaL.fijarAvance(p.orugaL);
    this.orugaR.fijarAvance(p.orugaR);
    this.raiz.updateMatrixWorld(true);
    for (const piston of this.pistones) piston.actualizar();
  }

  /** Revisión de la jerarquía pedida en la práctica (nombre → padre). */
  jerarquia() {
    return NODOS.map((nombre) => ({ nombre, padre: this.nodos[nombre]?.parent?.name || "—", existe: Boolean(this.nodos[nombre]) }));
  }
}
