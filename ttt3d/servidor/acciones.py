# TicTacToe3D (HTML) - Proyecto OAC. Datos del estudiante: ttt3d/alumno/datos.py
"""
acciones.py - Qué hace el servidor con cada mensaje JSON que llega por WebSocket.

Protocolo (texto JSON). "t" es el tipo del mensaje.

 cliente -> servidor
   {"t":"join","sala":"sala1","nombre":"Ana","elige":true}   entrar a una sala COMO JUGADOR
   {"t":"espectar","sala":"sala1","nombre":"Luis"}           entrar a una sala COMO ESPECTADOR
   {"t":"rapida","nombre":"Ana","elige":true}                partida rápida (sala con 1 jugador esperando, o crea una)
   {"t":"elegir","marca":"X"}                                elegir ficha (el primero que llega se la queda)
   {"t":"move","i":37}                                       jugar en la casilla 37
   {"t":"rematch"}                                           pedir otra partida
   {"t":"chat","texto":"hola"}                               escribir en el chat de la sala
   {"t":"salir"}                                             salir de la sala (la conexión sigue abierta)
   {"t":"listar"} {"t":"historial"} {"t":"ranking"}          consultas (sirven también desde el menú)
   {"t":"ping"}
 servidor -> cliente
   {"t":"hola","juego","version","mesas","conectados"}       al conectar
   {"t":"welcome","rol":"jugador"|"espectador","you":0|1|null,"marca":"X"|"O"|null,"sala":"..."}
   {"t":"estado", tablero, turno, estado, ganador, linea, jugadores, revancha, aviso, elegida, espectadores}
   {"t":"chat", de, rol, marca, texto, ts}   {"t":"chat_hist","mensajes":[...]}
   {"t":"salas","salas":[...]}  {"t":"historial","filas":[...]}  {"t":"ranking","filas":[...]}
   {"t":"fuera"}  (saliste de la sala)   {"t":"mesa_cerrada","sala"}   {"t":"pong"}   {"t":"error","msg"}
"""
import secrets
import time

from ..juego.tablero import SIMBOLO, MARCAS
from . import estadisticas, mesas
from .mesas import (MESAS, MAX_MESAS, MAX_ESPECTADORES, RE_SALA, enviar, enviar_error,
                    limpiar_nombre, nueva_mesa, mensaje_chat)

LARGO_MAX_CHAT = 200
SEGUNDOS_ENTRE_CHATS = 0.5


def log(*args):
    print(time.strftime("[%H:%M:%S]"), *args, flush=True)


# ---------------------------------------------------------------------- entrar / salir
def _sala_valida(valor):
    return isinstance(valor, str) and RE_SALA.match(valor) is not None


async def _bienvenida(sesion):
    mesa = sesion.mesa
    await enviar(sesion.conn, {"t": "welcome", "rol": sesion.rol, "you": sesion.asiento,
                               "marca": mesa.marca_de(sesion), "sala": mesa.nombre})


async def jugar_en_sala(sesion, msg):
    nombre_sala = msg.get("sala") or "sala1"
    if not _sala_valida(nombre_sala):
        await enviar_error(sesion.conn, "Nombre de sala inválido (letras, números, - y _; máx. 20)")
        return
    mesa = MESAS.get(nombre_sala)
    if mesa is None:
        if len(MESAS) >= MAX_MESAS:
            await enviar_error(sesion.conn, "El servidor está lleno, intenta más tarde")
            return
        mesa = nueva_mesa(nombre_sala)
    if mesa.cantidad() >= 2:
        await enviar_error(sesion.conn, f"La sala '{nombre_sala}' ya tiene 2 jugadores")
        return
    asiento = 0 if mesa.asientos[0] is None else 1
    sesion.nombre, sesion.rol, sesion.mesa, sesion.asiento = limpiar_nombre(msg.get("nombre")), "jugador", mesa, asiento
    mesa.asientos[asiento] = sesion
    if msg.get("elige") is not True:
        mesa.elegida = True                 # cliente sin elección: X para el primero, O para el segundo
    if mesa.cantidad() == 2:
        mesa.reiniciar_todo()
    mesa.aviso = None
    log(f"{sesion.nombre} entró a '{nombre_sala}'" + (f" como {mesa.marca_de(sesion)}" if mesa.elegida else " (elegirá su ficha)"))
    await _bienvenida(sesion)
    if mesa.chat:
        await enviar(sesion.conn, {"t": "chat_hist", "mensajes": list(mesa.chat)})
    await mesa.difundir()


async def mirar_sala(sesion, msg):
    nombre_sala = msg.get("sala")
    if not _sala_valida(nombre_sala):
        await enviar_error(sesion.conn, "Escribe el nombre de la sala que quieres mirar")
        return
    mesa = MESAS.get(nombre_sala)
    if mesa is None:
        await enviar_error(sesion.conn, f"La sala '{nombre_sala}' no existe")
        return
    if len(mesa.espectadores) >= MAX_ESPECTADORES:
        await enviar_error(sesion.conn, "La sala ya tiene demasiados espectadores")
        return
    sesion.nombre, sesion.rol, sesion.mesa, sesion.asiento = limpiar_nombre(msg.get("nombre"), "Espectador"), "espectador", mesa, None
    mesa.espectadores.append(sesion)
    log(f"{sesion.nombre} mira la sala '{nombre_sala}'")
    await _bienvenida(sesion)
    if mesa.chat:
        await enviar(sesion.conn, {"t": "chat_hist", "mensajes": list(mesa.chat)})
    await mesa.difundir()


async def partida_rapida(sesion, msg):
    libre = next((m for m in MESAS.values() if m.cantidad() == 1), None)
    if libre is not None:
        nombre_sala = libre.nombre
    else:
        nombre_sala = "rapida-" + secrets.token_hex(2)
        while nombre_sala in MESAS:
            nombre_sala = "rapida-" + secrets.token_hex(2)
    await jugar_en_sala(sesion, dict(msg, sala=nombre_sala))


async def retirar(sesion):
    """Saca a la sesión de su sala (salir, o conexión perdida). Anota los abandonos."""
    mesa = sesion.mesa
    if mesa is None:
        return
    rol, asiento, nombre = sesion.rol, sesion.asiento, sesion.nombre
    sesion.mesa = sesion.rol = sesion.asiento = None
    if rol == "espectador":
        if sesion in mesa.espectadores:
            mesa.espectadores.remove(sesion)
            log(f"{nombre} dejó de mirar '{mesa.nombre}'")
            await mesa.difundir()
        return
    if mesa.asientos[asiento] is not sesion:
        return
    p = mesa.partida
    if mesa.asientos[1 - asiento] is not None and mesa.elegida and p.estado == "jugando" and p.jugadas > 0:
        nx, no = mesa.nombres()
        estadisticas.REGISTRO.anotar(mesa.nombre, nx, no, "O" if asiento == 0 else "X", p.jugadas, "abandono")
    mesa.asientos[asiento] = None
    log(f"{nombre} salió de '{mesa.nombre}'")
    mesa.reiniciar_todo()
    if mesa.cantidad() == 0:
        MESAS.pop(mesa.nombre, None)
        for e in list(mesa.espectadores):               # nadie juega: la sala se cierra
            e.mesa = e.rol = None
            try:
                await enviar(e.conn, {"t": "mesa_cerrada", "sala": mesa.nombre})
            except Exception:
                pass
        mesa.espectadores.clear()
        return
    mesa.aviso = "Rival desconectado. Esperando otro rival..."
    await mesa.difundir()


async def salir(sesion, msg):
    await retirar(sesion)
    await enviar(sesion.conn, {"t": "fuera"})


# ---------------------------------------------------------------------- partida
async def elegir(sesion, msg):
    mesa, marca = sesion.mesa, msg.get("marca")
    if marca not in ("X", "O"):
        await enviar_error(sesion.conn, "Ficha inválida (debe ser X u O)")
        return
    if mesa.elegida:
        await enviar_error(sesion.conn, f"Las fichas ya están repartidas: juegas con {mesa.marca_de(sesion)}")
        return
    destino, origen = (0 if marca == "X" else 1), sesion.asiento
    if origen != destino:
        otro = mesa.asientos[destino]
        mesa.asientos[destino], mesa.asientos[origen] = sesion, otro
        sesion.asiento = destino
        if otro is not None:
            otro.asiento = origen
    mesa.elegida = True
    mesa.reiniciar_todo()
    mesa.aviso = None
    log(f"{sesion.nombre} eligió {marca} en '{mesa.nombre}'")
    for s in mesa.asientos:
        if s:
            await _bienvenida(s)
    await mesa.difundir()


def _anotar_final(mesa):
    p = mesa.partida
    if mesa.anotada or p.estado == "jugando":
        return
    resultado = "empate" if p.estado == "empate" else ("X" if p.ganador == 0 else "O")
    nx, no = mesa.nombres()
    estadisticas.REGISTRO.anotar(mesa.nombre, nx, no, resultado, p.jugadas)
    mesa.anotada = True
    log(f"sala '{mesa.nombre}': " + ("empate" if resultado == "empate" else f"ganó {nx if resultado == 'X' else no}"))


async def mover(sesion, msg):
    mesa = sesion.mesa
    estado = mesa.estado_mesa()
    if estado == "esperando":
        await enviar_error(sesion.conn, "Esperando a otro jugador")
        return
    if estado == "eligiendo":
        await enviar_error(sesion.conn, "Primero hay que elegir la ficha (X u O)")
        return
    ok, motivo = mesa.partida.jugar(sesion.asiento, msg.get("i"))
    if not ok:
        await enviar_error(sesion.conn, motivo)
        return
    mesa.aviso = None
    _anotar_final(mesa)
    await mesa.difundir()


async def revancha(sesion, msg):
    mesa = sesion.mesa
    if mesa.estado_mesa() not in ("ganada", "empate"):
        await enviar_error(sesion.conn, "La partida aún no termina")
        return
    mesa.revancha[sesion.asiento] = True
    if all(mesa.revancha):
        mesa.partida.reiniciar(mesa.siguiente_inicio)
        mesa.siguiente_inicio = 1 - mesa.siguiente_inicio
        mesa.revancha = [False, False]
        mesa.aviso = None
        mesa.anotada = False
        log(f"sala '{mesa.nombre}': nueva partida")
    await mesa.difundir()


# ---------------------------------------------------------------------- chat y consultas
async def conversar(sesion, msg):
    texto = msg.get("texto")
    limpio = "".join(c for c in texto if c.isprintable()).strip()[:LARGO_MAX_CHAT] if isinstance(texto, str) else ""
    if not limpio:
        return
    ahora = time.monotonic()
    if ahora - sesion.ultimo_chat < SEGUNDOS_ENTRE_CHATS:
        await enviar_error(sesion.conn, "Escribe más despacio")
        return
    sesion.ultimo_chat = ahora
    obj = mensaje_chat(sesion, limpio)
    sesion.mesa.chat.append(obj)
    await sesion.mesa.difundir_obj(obj)


async def pedir_salas(sesion, msg):
    await enviar(sesion.conn, {"t": "salas", "salas": mesas.listado()})


async def pedir_historial(sesion, msg):
    await enviar(sesion.conn, {"t": "historial", "filas": estadisticas.REGISTRO.ultimas(30)})


async def pedir_ranking(sesion, msg):
    await enviar(sesion.conn, {"t": "ranking", "filas": estadisticas.REGISTRO.clasificacion(20)})


async def latido(sesion, msg):
    await enviar(sesion.conn, {"t": "pong"})


ACCIONES = {"ping": latido, "join": jugar_en_sala, "espectar": mirar_sala, "rapida": partida_rapida,
            "elegir": elegir, "move": mover, "rematch": revancha, "chat": conversar, "salir": salir,
            "listar": pedir_salas, "historial": pedir_historial, "ranking": pedir_ranking}

CONSULTAS = {"ping", "listar", "historial", "ranking"}
PERMITIDOS = {None: CONSULTAS | {"join", "espectar", "rapida", "salir"},
              "jugador": CONSULTAS | {"elegir", "move", "rematch", "chat", "salir"},
              "espectador": CONSULTAS | {"chat", "salir"}}


async def despachar(sesion, msg):
    tipo = msg.get("t")
    if tipo not in ACCIONES:
        await enviar_error(sesion.conn, "Mensaje desconocido")
        return
    if tipo not in PERMITIDOS[sesion.rol]:
        if sesion.rol is None:
            texto = "Primero entra a una sala"
        elif sesion.rol == "espectador" and tipo in ("elegir", "move", "rematch"):
            texto = "Los espectadores no pueden jugar"
        else:
            texto = "Ya estás en una sala: sal primero"
        await enviar_error(sesion.conn, texto)
        return
    await ACCIONES[tipo](sesion, msg)
