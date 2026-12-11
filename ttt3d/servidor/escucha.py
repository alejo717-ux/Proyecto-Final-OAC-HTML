# TicTacToe3D (HTML) - Proyecto OAC. Datos del estudiante: ttt3d/alumno/datos.py
"""
escucha.py - Arranque del servidor: acepta conexiones (WebSocket o página web) y las atiende.
Lo usan LAN/arrancar.py y WAN/arrancar.py (modo "lan" o "wan"). Detalle de los mensajes: acciones.py.
"""
import argparse
import asyncio
import json
import os
import socket
import sys
import threading
import time

from ..alumno import datos
from ..red import websocket_propio as ws
from . import acciones, estadisticas, mesas, paginas
from .mesas import Sesion

SEGUNDOS_SIN_NOTICIAS = 75      # sin recibir nada -> se cierra (la página manda ping cada 20 s)
MENSAJES_PERMITIDOS = 40        # anti-spam: mensajes permitidos...
SEGUNDOS_DE_VIGILANCIA = 5      # ...cada esta cantidad de segundos

log = acciones.log


def ips_locales():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))     # no envía nada; solo elige la interfaz
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def _http(metodo, ruta, cabeceras):
    puerto = None
    host = cabeceras.get("host", "")
    if ":" in host:
        try:
            puerto = int(host.rsplit(":", 1)[1])
        except ValueError:
            pass
    return paginas.responder(metodo, ruta, ips_locales(), puerto)


async def atender(reader, writer):
    """Una corrutina por cada conexión entrante."""
    conn = await ws.aceptar(reader, writer, http=_http)
    if conn is None:
        return
    sesion = Sesion(conn)
    mesas.SESIONES.add(sesion)
    recientes = []
    try:
        await mesas.enviar(conn, {"t": "hola", "juego": datos.JUEGO, "version": datos.VERSION,
                                  "mesas": len(mesas.MESAS), "conectados": len(mesas.SESIONES)})
        while True:
            try:
                texto = await asyncio.wait_for(conn.recibir(), SEGUNDOS_SIN_NOTICIAS)
            except asyncio.TimeoutError:
                await conn.cerrar(1001, "inactividad")
                break
            if texto is None:
                break
            ahora = time.monotonic()
            recientes = [t for t in recientes if ahora - t < SEGUNDOS_DE_VIGILANCIA]
            recientes.append(ahora)
            if len(recientes) > MENSAJES_PERMITIDOS:
                await conn.cerrar(1008, "demasiados mensajes")
                break
            try:
                msg = json.loads(texto)
            except ValueError:
                msg = None
            if not isinstance(msg, dict):
                await mesas.enviar_error(conn, "Mensaje inválido")
                continue
            await acciones.despachar(sesion, msg)
    except Exception as e:                                # un cliente nunca tumba el servidor
        log("error atendiendo cliente:", repr(e))
    finally:
        mesas.SESIONES.discard(sesion)
        try:
            await acciones.retirar(sesion)
        except Exception as e:
            log("error al retirar sesión:", repr(e))
        await conn.cerrar()


class ServidorEnHilo:
    """El mismo servidor en un hilo (para las pruebas automáticas o para incrustarlo en otro programa)."""

    def __init__(self, puerto=0, host="127.0.0.1"):
        self.host, self.puerto = host, puerto
        self.bucle = None
        self.fallo = None
        self.encendido = threading.Event()
        self.hilo = threading.Thread(target=self._correr, daemon=True)

    def iniciar(self, espera=5):
        self.hilo.start()
        self.encendido.wait(espera)
        if self.fallo:
            raise self.fallo

    def _correr(self):
        self.bucle = asyncio.new_event_loop()
        asyncio.set_event_loop(self.bucle)
        try:
            self.bucle.run_until_complete(self._servir())
        except asyncio.CancelledError:
            pass
        finally:
            pendientes = asyncio.all_tasks(self.bucle)
            for t in pendientes:
                t.cancel()
            if pendientes:
                self.bucle.run_until_complete(asyncio.gather(*pendientes, return_exceptions=True))
            self.bucle.close()

    async def _servir(self):
        try:
            srv = await asyncio.start_server(atender, self.host, self.puerto, limit=8192)
        except OSError as e:
            self.fallo = e
            self.encendido.set()
            return
        self.puerto = srv.sockets[0].getsockname()[1]
        self.encendido.set()
        async with srv:
            await srv.serve_forever()

    def detener(self):
        bucle = self.bucle
        if bucle and not bucle.is_closed():
            def parar():
                for t in asyncio.all_tasks(bucle):
                    t.cancel()
            try:
                bucle.call_soon_threadsafe(parar)
            except RuntimeError:
                pass
        self.hilo.join(3)


async def principal(host, puerto, modo):
    servidor = await asyncio.start_server(atender, host, puerto, limit=8192)
    log(f"Servidor TicTacToe3D escuchando en {host}:{puerto}  [modo {'WAN (Internet)' if modo == 'wan' else 'LAN (red local)'}]")
    log(f"  {datos.LINEA_1}  -  {datos.LINEA_2}")
    if modo == "lan" and host in ("0.0.0.0", ""):
        for ip in ips_locales():
            log(f"  LAN: abre en el navegador   http://{ip}:{puerto}")
        log(f"  En este PC:  http://localhost:{puerto}")
    else:
        log("  Página del juego: la URL pública de tu servicio en Render")
    reg = estadisticas.REGISTRO
    log("  Historial y clasificación: " + (reg.archivo if reg.archivo else "solo en memoria"))
    log("  Para detenerlo: Ctrl+C")
    async with servidor:
        await servidor.serve_forever()


def archivo_de_datos():
    carpeta = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.environ.get("TTT3D_DATOS") or os.path.join(carpeta, "datos_servidor", "registro.json")


def iniciar(argv=None, modo="lan"):
    """Punto de entrada. Lo usan LAN/arrancar.py y WAN/arrancar.py."""
    ap = argparse.ArgumentParser(description="Servidor TicTacToe3D")
    ap.add_argument("--host", default="0.0.0.0", help="interfaz (por defecto todas)")
    ap.add_argument("--puerto", type=int, default=int(os.environ.get("PORT", ws.PUERTO_POR_DEFECTO)),
                    help="puerto (por defecto la variable PORT o 8765)")
    ap.add_argument("--sin-archivo", action="store_true", help="no guardar historial/clasificación en disco")
    args = ap.parse_args(argv)
    estadisticas.REGISTRO = estadisticas.Registro(None if args.sin_archivo else archivo_de_datos())
    try:
        asyncio.run(principal(args.host, args.puerto, modo))
    except KeyboardInterrupt:
        log("Servidor detenido")
    except OSError as e:
        print(f"No se pudo abrir el puerto {args.puerto}: {e}\n"
              "¿Ya hay otro servidor abierto? Prueba con --puerto 9000", file=sys.stderr)
        sys.exit(1)
