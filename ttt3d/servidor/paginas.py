# TicTacToe3D (HTML) - Proyecto OAC. Datos del estudiante: ttt3d/alumno/datos.py
"""
paginas.py - Parte "sitio web" del servidor: entrega la carpeta web/ (HTML, CSS, JS, imágenes) por
HTTP normal, en el MISMO puerto donde escuchan los WebSockets.

    http://IP:8765/                  -> la página del juego (LAN)
    https://mi-juego.onrender.com/   -> la misma página (WAN)
    ws(s)://<mismo host>/            -> el WebSocket de las partidas

Rutas especiales:  /salud (health check de Render), /datos.json (nombre, grupo, año, profesor
desde ttt3d/alumno/datos.py) e /info (IP locales del servidor).
"""
import json
import mimetypes
import os
from urllib.parse import unquote, urlsplit

from ..alumno import datos

RAIZ_WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "web")
TIPOS = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
         ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml"}


def _json(obj):
    return "200 OK", "application/json; charset=utf-8", json.dumps(obj, ensure_ascii=False).encode("utf-8")


def datos_estudiante():
    return {"autor": datos.AUTOR, "grupo": datos.GRUPO, "anio": datos.ANIO, "profesor": datos.PROFESOR,
            "curso": datos.CURSO, "juego": datos.JUEGO, "version": datos.VERSION,
            "linea1": datos.LINEA_1, "linea2": datos.LINEA_2}


def responder(metodo, ruta, ips=None, puerto=None):
    """Devuelve (estado, tipo, cuerpo en bytes) para una petición HTTP normal (no WebSocket)."""
    if metodo not in ("GET", "HEAD"):
        return "405 Method Not Allowed", "text/plain; charset=utf-8", b"Metodo no permitido\n"
    camino = unquote(urlsplit(ruta).path)
    if camino == "/salud":
        return "200 OK", "text/plain; charset=utf-8", "Servidor TicTacToe3D activo\n".encode()
    if camino == "/datos.json":
        return _json(datos_estudiante())
    if camino == "/info":
        return _json({"ips": ips or [], "puerto": puerto})
    if camino == "/":
        camino = "/index.html"
    archivo = os.path.realpath(os.path.join(RAIZ_WEB, camino.lstrip("/")))
    raiz = os.path.realpath(RAIZ_WEB)
    if not (archivo == raiz or archivo.startswith(raiz + os.sep)):      # bloquea ../
        return "403 Forbidden", "text/plain; charset=utf-8", b"Prohibido\n"
    if not os.path.isfile(archivo):
        return "404 Not Found", "text/plain; charset=utf-8", "No existe esa pagina\n".encode()
    ext = os.path.splitext(archivo)[1].lower()
    tipo = TIPOS.get(ext) or mimetypes.guess_type(archivo)[0] or "application/octet-stream"
    with open(archivo, "rb") as f:
        return "200 OK", tipo, f.read()
