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

export function mostrarAcceso(motivo = "") {
  const pantalla = Dom.$("#acceso");
  const formulario = Dom.$("#form-login");
  const correo = Dom.$("#login-correo");
  const contrasena = Dom.$("#login-contrasena");
  const nota = Dom.$("#login-nota");
  const boton = Dom.$("#btn-login");
  const lista = Dom.$("#catalogo-lista");
  const estadoCatalogo = Dom.$("#catalogo-estado");
  const nombreInvitado = Dom.$("#invitado-nombre");

  document.body.dataset.rol = "ANONIMO";
  pantalla.hidden = false;
  Dom.$("#app").hidden = true;
  Dom.$("#nav").hidden = true;

  if (motivo) {
    nota.textContent = motivo;
    nota.dataset.tipo = "aviso";
  }

  Dom.$("#mostrar-contrasena").addEventListener("change", (e) => {
    contrasena.type = e.target.checked ? "text" : "password";
  });

  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!correo.value.trim() || !contrasena.value) {
      nota.textContent = "Escribe tu correo y tu contraseña.";
      nota.dataset.tipo = "aviso";
      return;
    }
    boton.disabled = true;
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
      boton.disabled = false;
      contrasena.focus();
      contrasena.select();
    }
  });

  async function cargarCatalogo() {
    estadoCatalogo.hidden = false;
    estadoCatalogo.textContent = "Cargando catálogo…";
    try {
      const modelos = await servicios.catalogo();
      lista.replaceChildren(...modelos.map(tarjetaModelo));
      estadoCatalogo.hidden = modelos.length > 0;
      if (modelos.length === 0) estadoCatalogo.textContent = "Todavía no hay modelos publicados.";
    } catch (error) {
      estadoCatalogo.textContent = `No se pudo cargar el catálogo: ${Errores.mensaje(error)}`;
    }
  }

  function tarjetaModelo(m) {
    const libres = Number(m.disponibles) || 0;
    const exhibicion = Number(m.unidades_exhibicion) || 0;
    const boton = Dom.crear("button", { clase: "btn-probar", atributos: { type: "button" } }, [
      Dom.icono("bi-joystick"), Dom.crear("span", { texto: libres > 0 ? "Probar ahora" : exhibicion > 0 ? "Ocupado" : "No disponible" }),
    ]);
    boton.disabled = libres === 0;
    boton.addEventListener("click", () => iniciarPrueba(m, boton));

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

  async function iniciarPrueba(modelo, boton) {
    boton.disabled = true;
    estadoCatalogo.hidden = false;
    estadoCatalogo.textContent = `Reservando una unidad de «${modelo.nombre}»…`;
    try {
      const prueba = await servicios.iniciarPrueba(modelo.id_modelo, nombreInvitado.value.trim() || "Invitado");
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
      cargarCatalogo();
    }
  }

  Dom.$("#btn-recargar-catalogo").addEventListener("click", cargarCatalogo);
  cargarCatalogo();
  correo.focus();
}
