"""SERVIDOR WAN (Internet, p. ej. Render):   python WAN/arrancar.py [--puerto 9000]
Usa la variable PORT que asigna Render; la página y el WebSocket salen por el mismo puerto (HTTPS/wss)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from ttt3d.servidor.escucha import iniciar

if __name__ == "__main__":
    iniciar(modo="wan")
