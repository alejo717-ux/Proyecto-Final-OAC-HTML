# TicTacToe3D (HTML) - Proyecto OAC. Datos del estudiante: ttt3d/alumno/datos.py
"""
estadisticas.py - Historial de partidas y tabla de clasificación del servidor.

* Cada partida terminada (victoria, empate o abandono) se anota en el historial.
* La clasificación se calcula por NOMBRE de jugador (no hay cuentas ni contraseñas):
  victoria = 3 puntos, empate = 1, derrota = 0.
* Si se indica un archivo, los datos se guardan en JSON y se recuperan al reiniciar el servidor.
  OJO: en el plan gratis de Render el disco se borra cada vez que el servicio se reinicia o se
  vuelve a desplegar; en tu propio PC (LAN) el archivo sí permanece.
"""
import json
import os
import tempfile
import time

MAX_HISTORIAL = 200
PUNTOS_VICTORIA, PUNTOS_EMPATE = 3, 1


def clave_de(nombre):
    return " ".join(str(nombre).split()).lower()


class Registro:
    def __init__(self, archivo=None):
        self.archivo = archivo
        self.jugadores = {}       # clave -> {"nombre", "g", "e", "p"}
        self.historial = []       # el más reciente al final
        self.error_guardado = None
        self._cargar()

    # ---------------------------------------------------------------- persistencia
    def _cargar(self):
        if not self.archivo or not os.path.isfile(self.archivo):
            return
        try:
            with open(self.archivo, encoding="utf-8") as f:
                datos = json.load(f)
            jug, hist = datos.get("jugadores", {}), datos.get("historial", [])
            if isinstance(jug, dict) and isinstance(hist, list):
                self.jugadores = {k: v for k, v in jug.items()
                                  if isinstance(v, dict) and all(c in v for c in ("nombre", "g", "e", "p"))}
                self.historial = [h for h in hist if isinstance(h, dict)][-MAX_HISTORIAL:]
        except (OSError, ValueError):
            self.jugadores, self.historial = {}, []        # archivo dañado: se empieza de cero

    def guardar(self):
        if not self.archivo:
            return
        try:
            carpeta = os.path.dirname(os.path.abspath(self.archivo))
            os.makedirs(carpeta, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=carpeta, suffix=".tmp")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"jugadores": self.jugadores, "historial": self.historial}, f, ensure_ascii=False)
            os.replace(tmp, self.archivo)
            self.error_guardado = None
        except OSError as e:
            self.error_guardado = str(e)                    # no es grave: el juego sigue funcionando

    # ---------------------------------------------------------------- escritura
    def _sumar(self, nombre, campo):
        k = clave_de(nombre)
        fila = self.jugadores.setdefault(k, {"nombre": nombre, "g": 0, "e": 0, "p": 0})
        fila["nombre"] = nombre
        fila[campo] += 1

    def anotar(self, sala, nombre_x, nombre_o, resultado, jugadas, motivo="normal"):
        """resultado: "X", "O" o "empate". Se anota en el historial; cuenta para la
        clasificación solo si los dos jugadores usan nombres distintos."""
        self.historial.append({"fecha": int(time.time()), "sala": sala, "x": nombre_x, "o": nombre_o,
                               "resultado": resultado, "jugadas": jugadas, "motivo": motivo})
        del self.historial[:-MAX_HISTORIAL]
        if clave_de(nombre_x) != clave_de(nombre_o):
            if resultado == "empate":
                self._sumar(nombre_x, "e")
                self._sumar(nombre_o, "e")
            else:
                ganador, perdedor = (nombre_x, nombre_o) if resultado == "X" else (nombre_o, nombre_x)
                self._sumar(ganador, "g")
                self._sumar(perdedor, "p")
        self.guardar()

    # ---------------------------------------------------------------- lectura
    def ultimas(self, cantidad=30):
        return list(reversed(self.historial[-cantidad:]))

    def clasificacion(self, cantidad=20):
        filas = []
        for f in self.jugadores.values():
            filas.append({"nombre": f["nombre"], "g": f["g"], "e": f["e"], "p": f["p"],
                          "pj": f["g"] + f["e"] + f["p"],
                          "pts": f["g"] * PUNTOS_VICTORIA + f["e"] * PUNTOS_EMPATE})
        filas.sort(key=lambda r: (-r["pts"], -r["g"], r["pj"], r["nombre"].lower()))
        return filas[:cantidad]


REGISTRO = Registro()          # en memoria; escucha.iniciar() lo reemplaza por uno con archivo
