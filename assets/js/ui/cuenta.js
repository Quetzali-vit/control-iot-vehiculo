// Cabecera de la sesión (4.3): quién está dentro, cerrar sesión, selector de
// unidad y, para el invitado, la cuenta regresiva de su prueba.
import { servicios } from "../api/servicios.js";
import { sesion } from "../estado/sesion.js";
import { contexto } from "../estado/contexto.js";
import { Dom } from "../utils/dom.js";

export class Cuenta {
  static ROLES = { ADMIN: "Administrador", USUARIO: "Comprador", INVITADO: "Invitado" };

  #avisar;
  #alTerminarPrueba;
  #selector = Dom.$("#sel-vehiculo");
  #fijo = Dom.$("#vehiculo-fijo");
  #banner = Dom.$("#banner-prueba");
  #reloj = Dom.$("#prueba-reloj");
  #opciones = [];
  #temporizador = null;
  #fin = 0;

  constructor({ avisar, alTerminarPrueba }) {
    this.#avisar = avisar;
    this.#alTerminarPrueba = alTerminarPrueba;
    this.#pintarUsuario();
    this.#escuchar();
  }

  /** @param {{id_vehiculo:number, nombre:string, etiqueta?:string, deshabilitada?:boolean}[]} lista */
  fijarOpciones(lista) {
    this.#opciones = lista;
    this.#selector.replaceChildren(...lista.map((u) => {
      const opcion = Dom.crear("option", { texto: u.etiqueta || u.nombre, atributos: { value: String(u.id_vehiculo) } });
      return opcion;
    }));
    this.#selector.hidden = lista.length === 0;
    this.#fijo.hidden = lista.length > 0;
    if (lista.some((u) => u.id_vehiculo === contexto.actual())) this.#selector.value = String(contexto.actual());
  }

  mostrarFijo(texto) {
    this.#selector.hidden = true;
    this.#fijo.hidden = false;
    this.#fijo.textContent = texto;
  }

  /** Cuenta regresiva del invitado. */
  iniciarCuenta(segundos) {
    this.#banner.hidden = false;
    this.#fin = Date.now() + Math.max(0, segundos) * 1000;
    clearInterval(this.#temporizador);
    this.#pintarReloj();
    this.#temporizador = setInterval(() => this.#pintarReloj(), 1000);
  }

  // =================================================================
  // Interno
  // =================================================================
  #pintarUsuario() {
    const datos = sesion.get();
    const clave = sesion.rol();
    const rol = Dom.$("#cuenta-rol");
    document.body.dataset.rol = clave;
    Dom.$("#cuenta-nombre").textContent = sesion.esInvitado() ? "Invitado" : (datos?.usuario?.nombre || datos?.usuario?.correo || "");
    rol.textContent = Cuenta.ROLES[clave] || clave;
    rol.dataset.rol = clave;
  }

  #pintarReloj() {
    const resto = Math.max(0, Math.round((this.#fin - Date.now()) / 1000));
    const m = Math.floor(resto / 60);
    const s = String(resto % 60).padStart(2, "0");
    this.#reloj.textContent = `${m}:${s}`;
    this.#banner.dataset.urgente = resto <= 60 ? "si" : "";
    if (resto <= 0) {
      clearInterval(this.#temporizador);
      this.#alTerminarPrueba("El tiempo de tu prueba terminó. La unidad se detuvo y quedó libre.");
    }
  }

  #escuchar() {
    const salir = Dom.$("#btn-salir");
    salir.addEventListener("click", async () => {
      salir.disabled = true;
      try {
        if (sesion.esInvitado()) await servicios.terminarPrueba();
        else await servicios.logout();
      } catch {
        // aunque falle, la sesión local se borra
      }
      sesion.borrar();
      location.reload();
    });

    // Si la unidad cambia desde otra vista (p. ej. «Usar esta unidad»), el selector la refleja
    contexto.alCambiar((id) => {
      if (this.#opciones.some((u) => u.id_vehiculo === id)) this.#selector.value = String(id);
    });

    this.#selector.addEventListener("change", () => {
      const id = Number.parseInt(this.#selector.value, 10);
      if (contexto.fijar(id)) {
        const u = this.#opciones.find((o) => o.id_vehiculo === id);
        this.#avisar(`Unidad cambiada: ${u?.nombre ?? id}.`, "ok");
      }
    });

    const terminar = Dom.$("#btn-terminar-prueba");
    terminar.addEventListener("click", async () => {
      terminar.disabled = true;
      try {
        await servicios.terminarPrueba();
      } catch {
        // si ya había vencido, da igual
      }
      this.#alTerminarPrueba("Terminaste tu prueba. La unidad se detuvo y quedó libre para otra persona.");
    });
  }
}
