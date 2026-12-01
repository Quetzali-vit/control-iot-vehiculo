// Cabecera de la sesión (4.3): quién está dentro, cerrar sesión, selector de
// unidad y, para el invitado, la cuenta regresiva de su prueba.
import { servicios } from "../api/servicios.js";
import { sesion } from "../estado/sesion.js";
import { contexto } from "../estado/contexto.js";
import { Dom } from "../utils/dom.js";

const ROLES = { ADMIN: "Administrador", USUARIO: "Comprador", INVITADO: "Invitado" };

export function crearCuenta({ avisar, alTerminarPrueba }) {
  const nombre = Dom.$("#cuenta-nombre");
  const rol = Dom.$("#cuenta-rol");
  const salir = Dom.$("#btn-salir");
  const selector = Dom.$("#sel-vehiculo");
  const fijo = Dom.$("#vehiculo-fijo");
  const banner = Dom.$("#banner-prueba");
  const reloj = Dom.$("#prueba-reloj");
  const terminar = Dom.$("#btn-terminar-prueba");

  const datos = sesion.get();
  const clave = sesion.rol();
  document.body.dataset.rol = clave;
  nombre.textContent = sesion.esInvitado() ? "Invitado" : (datos?.usuario?.nombre || datos?.usuario?.correo || "");
  rol.textContent = ROLES[clave] || clave;
  rol.dataset.rol = clave;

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

  // ----- Selector de unidad -----
  let opciones = [];

  /** @param {{id_vehiculo:number, nombre:string, etiqueta?:string, deshabilitada?:boolean}[]} lista */
  function fijarOpciones(lista) {
    opciones = lista;
    selector.replaceChildren(...lista.map((u) => {
      const opcion = Dom.crear("option", { texto: u.etiqueta || u.nombre, atributos: { value: String(u.id_vehiculo) } });
      return opcion;
    }));
    selector.hidden = lista.length === 0;
    fijo.hidden = lista.length > 0;
    if (lista.some((u) => u.id_vehiculo === contexto.actual())) selector.value = String(contexto.actual());
  }

  // Si la unidad cambia desde otra vista (p. ej. «Usar esta unidad»), el selector la refleja
  contexto.alCambiar((id) => {
    if (opciones.some((u) => u.id_vehiculo === id)) selector.value = String(id);
  });

  selector.addEventListener("change", () => {
    const id = Number.parseInt(selector.value, 10);
    if (contexto.fijar(id)) {
      const u = opciones.find((o) => o.id_vehiculo === id);
      avisar(`Unidad cambiada: ${u?.nombre ?? id}.`, "ok");
    }
  });

  function mostrarFijo(texto) {
    selector.hidden = true;
    fijo.hidden = false;
    fijo.textContent = texto;
  }

  // ----- Cuenta regresiva del invitado -----
  let temporizador = null;
  let fin = 0;

  function iniciarCuenta(segundos) {
    banner.hidden = false;
    fin = Date.now() + Math.max(0, segundos) * 1000;
    clearInterval(temporizador);
    const pintar = () => {
      const resto = Math.max(0, Math.round((fin - Date.now()) / 1000));
      const m = Math.floor(resto / 60);
      const s = String(resto % 60).padStart(2, "0");
      reloj.textContent = `${m}:${s}`;
      banner.dataset.urgente = resto <= 60 ? "si" : "";
      if (resto <= 0) {
        clearInterval(temporizador);
        alTerminarPrueba("El tiempo de tu prueba terminó. La unidad se detuvo y quedó libre.");
      }
    };
    pintar();
    temporizador = setInterval(pintar, 1000);
  }

  terminar.addEventListener("click", async () => {
    terminar.disabled = true;
    try {
      await servicios.terminarPrueba();
    } catch {
      // si ya había vencido, da igual
    }
    alTerminarPrueba("Terminaste tu prueba. La unidad se detuvo y quedó libre para otra persona.");
  });

  return { fijarOpciones, mostrarFijo, iniciarCuenta };
}
