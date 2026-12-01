"""Servidor local para el banco de pruebas: igual que `python -m http.server`, pero
le prohíbe al navegador guardar los archivos en caché. Así cada corrida usa el
código recién editado y no una copia vieja.

    py pruebas/servidor_sin_cache.py 5520
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class SinCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()


if __name__ == "__main__":
    puerto = int(sys.argv[1]) if len(sys.argv) > 1 else 5520
    raiz = Path(__file__).resolve().parents[1]
    servidor = ThreadingHTTPServer(("127.0.0.1", puerto), partial(SinCache, directory=str(raiz)))
    print(f"Sirviendo {raiz} en http://127.0.0.1:{puerto} (sin caché)")
    servidor.serve_forever()
