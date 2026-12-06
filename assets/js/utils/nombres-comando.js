// Nombres equivalentes de comandos del catálogo.
//
// La cabina se llamaba ABRIR_PALA / CERRAR_PALA y ahora se llama CABINA_DERECHA /
// CABINA_IZQUIERDA. Mientras haya carritos con el nombre viejo en Amazon RDS, CONTROL
// encuentra el comando con cualquiera de los dos: así el cambio de nombre en la base
// no rompe el joystick, los botones ni el giroscopio.

export class NombresComando {
  static #EQUIVALENTES = Object.freeze([
    Object.freeze(["CABINA_DERECHA", "ABRIR_PALA"]),
    Object.freeze(["CABINA_IZQUIERDA", "CERRAR_PALA"]),
  ]);

  /** Todos los nombres que valen para ese comando (el nuevo primero). */
  static variantes(nombre) {
    const grupo = NombresComando.#EQUIVALENTES.find((g) => g.includes(nombre));
    return grupo ? [...grupo] : [nombre];
  }

  /** Comando del catálogo con ese nombre o con uno equivalente. */
  static buscar(catalogo, nombre) {
    for (const variante of NombresComando.variantes(nombre)) {
      const comando = catalogo.find((c) => c.nombre === variante);
      if (comando) return comando;
    }
    return undefined;
  }
}
