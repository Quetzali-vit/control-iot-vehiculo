// Sesión del navegador (práctica 4.3).
//
// Guarda el token que entrega la API al iniciar sesión (o al pedir una prueba de
// invitado). Es un token temporal y revocable, no una contraseña: la contraseña
// nunca se guarda. El rol y los permisos los decide el servidor en cada petición;
// lo que hay aquí solo sirve para pintar la interfaz adecuada.
//
// Usuarios registrados: localStorage (sobrevive a cerrar el navegador hasta que
// el token expira o se cierra sesión). Invitados: sessionStorage (la prueba muere
// con la pestaña).

export class Sesion {
  static LLAVE = "control-iot:sesion";

  /** { token, tipo: "usuario"|"invitado", usuario?: {id_usuario, nombre, correo, rol}, prueba?: {...} } */
  #actual;

  constructor() {
    this.#actual = Sesion.#leer();
  }

  get() {
    return this.#actual;
  }

  token() {
    return this.#actual?.token || "";
  }

  rol() {
    return this.#actual?.tipo === "invitado" ? "INVITADO" : this.#actual?.usuario?.rol || "";
  }

  esInvitado() {
    return this.#actual?.tipo === "invitado";
  }

  esAdmin() {
    return this.#actual?.tipo === "usuario" && this.#actual?.usuario?.rol === "ADMIN";
  }

  guardar(datos) {
    this.#actual = datos;
    Sesion.#escribir(datos);
  }

  actualizarUsuario(usuario) {
    if (!this.#actual) return;
    this.#actual = { ...this.#actual, usuario: { ...this.#actual.usuario, ...usuario } };
    Sesion.#escribir(this.#actual);
  }

  borrar() {
    this.#actual = null;
    Sesion.#escribir(null);
  }

  // ----- Almacenamiento (puede estar bloqueado: nunca debe romper la página) -----
  static #seguro(fn) {
    try {
      return fn();
    } catch {
      return null;
    }
  }

  static #almacenes() {
    return [Sesion.#seguro(() => sessionStorage), Sesion.#seguro(() => localStorage)];
  }

  static #leer() {
    for (const almacen of Sesion.#almacenes()) {
      try {
        const texto = almacen?.getItem(Sesion.LLAVE);
        if (texto) {
          const datos = JSON.parse(texto);
          if (datos && typeof datos.token === "string") return datos;
        }
      } catch {
        // almacenamiento bloqueado o dato dañado: se ignora
      }
    }
    return null;
  }

  static #escribir(datos) {
    for (const almacen of Sesion.#almacenes()) {
      try {
        almacen?.removeItem(Sesion.LLAVE);
      } catch {
        // nada
      }
    }
    if (!datos) return;
    const almacen = datos.tipo === "invitado" ? Sesion.#seguro(() => sessionStorage) : Sesion.#seguro(() => localStorage);
    try {
      almacen?.setItem(Sesion.LLAVE, JSON.stringify(datos));
    } catch {
      // sin almacenamiento la sesión vive solo en memoria
    }
  }
}

/** Sesión única de la página (la usan el cliente HTTP, el WebSocket y la interfaz). */
export const sesion = new Sesion();
