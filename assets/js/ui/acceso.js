// Pantalla de acceso (4.3): iniciar sesión o probar como invitado.
//
// Iniciar sesión guarda el token que devuelve la API y recarga la aplicación ya
// identificada. «Probar» pide al servidor una sesión temporal sobre una unidad
// de exhibición: el servidor decide qué unidad, cuánto dura y qué comandos se
// permiten; aquí solo se muestra.
import { servicios } from "../api/servicios.js";
import { sesion } from "../estado/sesion.js";
import { contexto } from "../estado/contexto.js";
import { Dom } from "../utils/dom.js";
import { Errores } from "../utils/errores.js";

export class PantallaAcceso {
  #correo = Dom.$("#login-correo");
  #contrasena = Dom.$("#login-contrasena");
  #nota = Dom.$("#login-nota");
  #boton = Dom.$("#btn-login");
  #lista = Dom.$("#catalogo-lista");
  #estadoCatalogo = Dom.$("#catalogo-estado");
  #nombreInvitado = Dom.$("#invitado-nombre");

  /** Muestra el acceso; `motivo` explica por qué se cerró la sesión anterior. */
  mostrar(motivo = "") {
    document.body.dataset.rol = "ANONIMO";
    Dom.$("#acceso").hidden = false;
    Dom.$("#app").hidden = true;
    Dom.$("#nav").hidden = true;

    if (motivo) {
      this.#nota.textContent = motivo;
      this.#nota.dataset.tipo = "aviso";
    }

    Dom.$("#mostrar-contrasena").addEventListener("change", (e) => {
      this.#contrasena.type = e.target.checked ? "text" : "password";
    });
    Dom.$("#form-login").addEventListener("submit", (evento) => this.#iniciarSesion(evento));
    Dom.$("#btn-recargar-catalogo").addEventListener("click", () => this.#cargarCatalogo());
    this.#cargarCatalogo();
    this.#correo.focus();
  }

  // =================================================================
  // Interno
  // =================================================================
  async #iniciarSesion(evento) {
    const correo = this.#correo;
    const contrasena = this.#contrasena;
    const nota = this.#nota;
    evento.preventDefault();
    if (!correo.value.trim() || !contrasena.value) {
      nota.textContent = "Escribe tu correo y tu contraseña.";
      nota.dataset.tipo = "aviso";
      return;
    }
    this.#boton.disabled = true;
    nota.textContent = "Verificando…";
    nota.dataset.tipo = "";
    try {
      const datos = await servicios.login(correo.value.trim(), contrasena.value);
      contrasena.value = "";
      sesion.guardar({ token: datos.token, tipo: "usuario", usuario: datos.usuario });
      location.reload();
    } catch (error) {
      nota.textContent = error?.status === 401 ? "Correo o contraseña incorrectos." : Errores.mensaje(error);
      nota.dataset.tipo = "error";
      this.#boton.disabled = false;
      contrasena.focus();
      contrasena.select();
    }
  }

  async #cargarCatalogo() {
    const estadoCatalogo = this.#estadoCatalogo;
    estadoCatalogo.hidden = false;
    estadoCatalogo.textContent = "Cargando catálogo…";
    try {
      const modelos = await servicios.catalogo();
      this.#lista.replaceChildren(...modelos.map((m) => this.#tarjetaModelo(m)));
      estadoCatalogo.hidden = modelos.length > 0;
      if (modelos.length === 0) estadoCatalogo.textContent = "Todavía no hay modelos publicados.";
    } catch (error) {
      estadoCatalogo.textContent = `No se pudo cargar el catálogo: ${Errores.mensaje(error)}`;
    }
  }

  #tarjetaModelo(m) {
    const libres = Number(m.disponibles) || 0;
    const exhibicion = Number(m.unidades_exhibicion) || 0;
    const boton = Dom.crear("button", { clase: "btn-probar", atributos: { type: "button" } }, [
      Dom.icono("bi-joystick"), Dom.crear("span", { texto: libres > 0 ? "Probar ahora" : exhibicion > 0 ? "Ocupado" : "No disponible" }),
    ]);
    boton.disabled = libres === 0;
    boton.addEventListener("click", () => this.#iniciarPrueba(m, boton));

    let disponibilidad = "Sin unidades de exhibición";
    if (exhibicion > 0) disponibilidad = libres > 0 ? `${libres} de ${exhibicion} libre(s) para probar` : "En uso por otra persona. Intenta en unos minutos.";

    return Dom.crear("article", { clase: "modelo-tarjeta" }, [
      Dom.crear("div", { clase: "modelo-cabeza" }, [
        Dom.crear("h3", { texto: m.nombre }),
        ...(m.precio != null ? [Dom.crear("span", { clase: "modelo-precio", texto: `$${Number(m.precio).toLocaleString("es-MX")}` })] : []),
      ]),
      Dom.crear("p", { clase: "modelo-desc", texto: m.descripcion || "Sin descripción." }),
      Dom.crear("p", { clase: "modelo-meta" }, [
        Dom.icono("bi-cpu"), Dom.crear("span", { texto: m.microcontrolador || "Microcontrolador no indicado" }),
      ]),
      Dom.crear("p", { clase: "modelo-disp", atributos: { "data-libre": libres > 0 ? "si" : "no" } }, [
        Dom.icono(libres > 0 ? "bi-check-circle" : "bi-hourglass-split"), Dom.crear("span", { texto: disponibilidad }),
      ]),
      boton,
    ]);
  }

  async #iniciarPrueba(modelo, boton) {
    const estadoCatalogo = this.#estadoCatalogo;
    boton.disabled = true;
    estadoCatalogo.hidden = false;
    estadoCatalogo.textContent = `Reservando una unidad de «${modelo.nombre}»…`;
    try {
      const prueba = await servicios.iniciarPrueba(modelo.id_modelo, this.#nombreInvitado.value.trim() || "Invitado");
      sesion.guardar({
        token: prueba.token,
        tipo: "invitado",
        prueba: {
          id_vehiculo: prueba.id_vehiculo,
          modelo: prueba.modelo,
          vehiculo: prueba.vehiculo,
          comandos_permitidos: prueba.comandos_permitidos,
        },
      });
      contexto.fijar(prueba.id_vehiculo, { recordar: false });
      location.reload();
    } catch (error) {
      estadoCatalogo.textContent = error?.status === 409
        ? "Esa unidad ya la está probando otra persona. Intenta en unos minutos."
        : `No se pudo iniciar la prueba: ${Errores.mensaje(error)}`;
      boton.disabled = false;
      this.#cargarCatalogo();
    }
  }
}
