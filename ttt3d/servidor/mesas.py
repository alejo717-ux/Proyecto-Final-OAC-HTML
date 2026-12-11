# TicTacToe3D (HTML) - Proyecto OAC. Datos del estudiante: ttt3d/alumno/datos.py
"""
mesas.py - Mesas (salas) del servidor: jugadores, espectadores, chat y estado de cada partida.

Una mesa guarda el ÚNICO estado real de su partida (servidor autoritativo). Tiene dos asientos
(0 = X, 1 = O), una lista de espectadores y los últimos mensajes del chat.
"""
import asyncio
import collections
import json
import re
import time

from ..juego.tablero import Partida, MARCAS, SIMBOLO

MAX_MESAS = 200
MAX_ESPECTADORES = 30
MAX_CHAT_GUARDADO = 50
RE_SALA = re.compile(r"^[A-Za-z0-9_-]{1,20}$")

MESAS = {}              # nombre -> Mesa
SESIONES = set()        # todas las conexiones abiertas (jugando, mirando o en el menú)


def texto_json(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


async def enviar(conn, obj):
    await conn.enviar(texto_json(obj))


async def enviar_error(conn, msg):
    await enviar(conn, {"t": "error", "msg": msg})


def limpiar_nombre(valor, por_defecto="Jugador"):
    if not isinstance(valor, str):
        return por_defecto
    nombre = "".join(c for c in valor if c.isprintable()).strip()[:16]
    return nombre or por_defecto


class Sesion:
    """Una conexión WebSocket. rol: None (solo en el menú), "jugador" o "espectador"."""

    def __init__(self, conn):
        self.conn = conn
        self.rol = None
        self.nombre = "Jugador"
        self.mesa = None
        self.asiento = None           # 0 / 1 si es jugador
        self.ultimo_chat = 0.0


class Mesa:
    def __init__(self, nombre):
        self.nombre = nombre
        self.asientos = [None, None]
        self.espectadores = []
        self.partida = Partida(0)
        self.revancha = [False, False]
        self.siguiente_inicio = 1
        self.aviso = None
        self.elegida = False          # ¿ya se repartieron X y O?
        self.anotada = False          # ¿la partida terminada ya se guardó en el historial?
        self.chat = collections.deque(maxlen=MAX_CHAT_GUARDADO)

    # ------------------------------------------------------------------ consultas
    def cantidad(self):
        return sum(s is not None for s in self.asientos)

    def estado_mesa(self):
        if self.cantidad() < 2:
            return "esperando"
        if not self.elegida:
            return "eligiendo"
        return self.partida.estado

    def nombres(self):
        return [s.nombre if s else None for s in self.asientos]

    def mensaje_estado(self):
        p = self.partida
        return {"t": "estado", "tablero": p.tablero, "turno": p.turno, "estado": self.estado_mesa(),
                "ganador": p.ganador, "linea": p.linea, "jugadores": self.nombres(),
                "revancha": self.revancha, "aviso": self.aviso, "elegida": self.elegida,
                "espectadores": [e.nombre for e in self.espectadores]}

    def resumen(self):
        return {"sala": self.nombre, "estado": self.estado_mesa(), "jugadores": self.nombres(),
                "espectadores": len(self.espectadores), "abierta": self.cantidad() < 2}

    # ------------------------------------------------------------------ envíos
    def todos(self):
        return [s for s in self.asientos if s] + list(self.espectadores)

    async def difundir(self):
        texto = texto_json(self.mensaje_estado())
        await asyncio.gather(*(s.conn.enviar(texto) for s in self.todos()), return_exceptions=True)

    async def difundir_obj(self, obj):
        texto = texto_json(obj)
        await asyncio.gather(*(s.conn.enviar(texto) for s in self.todos()), return_exceptions=True)

    def reiniciar_todo(self):
        self.partida.reiniciar(0)
        self.revancha = [False, False]
        self.siguiente_inicio = 1
        self.anotada = False

    def marca_de(self, sesion):
        return SIMBOLO[MARCAS[sesion.asiento]] if sesion.asiento is not None else None


def nueva_mesa(nombre):
    mesa = MESAS[nombre] = Mesa(nombre)
    return mesa


def listado(limite=100):
    filas = [m.resumen() for m in MESAS.values()]
    filas.sort(key=lambda f: (not f["abierta"], f["sala"].lower()))
    return filas[:limite]


def mensaje_chat(sesion, texto):
    return {"t": "chat", "de": sesion.nombre, "rol": sesion.rol,
            "marca": sesion.mesa.marca_de(sesion) if sesion.mesa else None,
            "texto": texto, "ts": int(time.time())}
