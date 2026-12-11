/* enlace.js - Conexión WebSocket del navegador con el servidor (LAN o WAN).
   Exporta window.Red = { Enlace, urlServidor, sondear }.  Sin dependencias. */
(function (root) {
  "use strict";
  const PUERTO_LAN = 8765;

  // Convierte lo que escribe el usuario en una URL ws:// o wss://
  //   192.168.1.20 -> ws://192.168.1.20:8765   |   mi-juego.onrender.com -> wss://mi-juego.onrender.com
  function urlServidor(texto, loc) {
    loc = loc || root.location || { host: "", protocol: "http:" };
    let t = (texto || "").trim();
    if (!t) throw new Error("Escribe la dirección del servidor");
    let esquema = null;
    const m = t.match(/^(wss?|https?):\/\//i);
    if (m) {
      const e = m[1].toLowerCase();
      esquema = e.startsWith("ws") ? e : (e === "https" ? "wss" : "ws");
      t = t.slice(m[0].length);
    }
    t = t.split("/")[0];
    if (!t || /\s/.test(t)) throw new Error("Dirección de servidor inválida");
    if (t === loc.host && !esquema) esquema = loc.protocol === "https:" ? "wss" : "ws";   // el mismo sitio
    const host = t.replace(/:\d+$/, ""), tienePuerto = /:\d+$/.test(t);
    const privada = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host);
    if (!esquema) esquema = privada ? "ws" : "wss";
    if (!tienePuerto && privada) t += ":" + PUERTO_LAN;
    return `${esquema}://${t}`;
  }

  class Enlace {
    constructor(url, cb) { this.url = url; this.cb = cb || {}; this.ws = null; this.abierto = false; this.latido = null; }

    abrir(esperaMs) {
      return new Promise((resolver, rechazar) => {
        let ws;
        try { ws = new WebSocket(this.url); } catch (e) { rechazar(new Error("Dirección de servidor inválida")); return; }
        this.ws = ws;
        let abrio = false;
        const reloj = setTimeout(() => {
          if (abrio) return;
          if (this.ws === ws) this.ws = null;
          ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
          try { ws.close(); } catch (e) { /* nada */ }
          rechazar(new Error("tiempo agotado"));
        }, esperaMs || 45000);
        ws.onopen = () => {
          abrio = true; clearTimeout(reloj); this.abierto = true;
          this.latido = setInterval(() => this.enviar({ t: "ping" }), 20000);
          resolver();
        };
        ws.onmessage = (ev) => {
          if (this.ws !== ws) return;
          let m;
          try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (this.cb.onmensaje) this.cb.onmensaje(m);
        };
        ws.onerror = () => { /* el detalle llega en onclose */ };
        ws.onclose = () => {
          clearTimeout(reloj);
          if (this.ws !== ws) return;
          clearInterval(this.latido);
          this.abierto = false; this.ws = null;
          if (!abrio) rechazar(new Error("no conectó"));
          else if (this.cb.oncerrado) this.cb.oncerrado();
        };
      });
    }

    enviar(obj) {
      if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; }
      return false;
    }

    cerrar() {
      clearInterval(this.latido);
      const w = this.ws;
      this.ws = null; this.abierto = false;
      if (w) { w.onclose = w.onerror = w.onmessage = w.onopen = null; try { w.close(); } catch (e) { /* nada */ } }
    }
  }

  // Prueba un servidor: conecta, mide el ping y lee cuántas salas y jugadores hay.
  async function sondear(texto) {
    const url = urlServidor(texto);
    let hola = null, avisarPong = null;
    const e = new Enlace(url, { onmensaje: (m) => { if (m.t === "hola") hola = m; if (m.t === "pong" && avisarPong) avisarPong(); } });
    await e.abrir(20000);
    try {
      const t0 = performance.now();
      await new Promise((ok, mal) => {
        avisarPong = ok; setTimeout(() => mal(new Error("sin respuesta")), 5000);
        e.enviar({ t: "ping" });
      });
      const ms = Math.round(performance.now() - t0);
      return { ms, mesas: hola ? hola.mesas : null, enLinea: hola ? Math.max(0, hola.conectados - 1) : null };
    } finally { e.cerrar(); }
  }

  root.Red = { Enlace, urlServidor, sondear, PUERTO_LAN };
  if (typeof module !== "undefined" && module.exports) module.exports = root.Red;
})(typeof self !== "undefined" ? self : this);
