/* app.js - Controlador de la página TicTacToe3D.
   Modos: "bot" (contra el Bot, sin red), "local" (2 jugadores en el mismo equipo) y "red" (LAN o WAN por WebSocket,
   como jugador o como espectador). El servidor es autoritativo: en red la página solo dibuja lo que el servidor envía.
   Menú con pestañas: Jugar · Buscar partidas · Servidores · Historial · Clasificación. */
(function () {
  "use strict";
  const R = window.Reglas, Red = window.Red;
  const $ = (id) => document.getElementById(id);
  const NOMBRES_NIVEL = { facil: "Fácil", medio: "Medio", dificil: "Difícil" };
  const RE_SALA = /^[A-Za-z0-9_-]{1,20}$/;
  const ESTADOS_SALA = { esperando: "Esperando rival", eligiendo: "Eligiendo fichas", jugando: "En juego", ganada: "Terminada", empate: "Terminada" };

  // ------------------------------------------------------------------ estado
  const S = {
    modo: null, rol: null, nivel: "medio", partida: null, yo: null, nombres: ["Jugador 1", "Jugador 2"],
    eligiendo: false, botPensando: false, token: 0, worker: null,
    enlace: null, conectado: false, promesaConexion: null, hola: null, uniendo: false, enSala: false,
    estado: null, sala: "sala1", esperando: false, eleccionPedida: false, marcaElegida: null,
    mensaje: "", nota: "", ovVisible: false, cache: new Array(64).fill(null), compartir: "", registrada: false,
    pestana: "jugar", salas: [], salaSel: null, servidores: [], servSel: null, esperas: {}, reloj: null, rivalBot: "",
  };
  const celdas = [];
  const guardar = (k, v) => { try { localStorage.setItem("ttt3d_" + k, v); } catch (e) { /* sin almacenamiento */ } };
  const leer = (k, d) => { try { return localStorage.getItem("ttt3d_" + k) || d; } catch (e) { return d; } };

  // ------------------------------------------------------------------ escala de letras
  function escalar() {
    const k = Math.max(0.5, Math.min(window.innerWidth / 1040, window.innerHeight / 720));
    document.documentElement.style.setProperty("--k", k.toFixed(3));
  }
  window.addEventListener("resize", escalar);
  escalar();

  // ------------------------------------------------------------------ tablero: 4 capas pegadas por las esquinas (igual que el V4)
  (function crearTablero() {
    const f = $("f_juego");
    let c = 0;
    for (let z = 3; z >= 0; z--) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const b = document.createElement("button");
      b.className = "celda"; b.type = "button";
      b.style.left = ((x + (3 - z) * 4) * 6.25) + "%";
      b.style.top = ((y + z * 4) * 6.25) + "%";
      const i = c++;
      b.addEventListener("click", () => click(i));
      f.insertBefore(b, f.firstChild);
      celdas[i] = b;
    }
  })();

  // ------------------------------------------------------------------ datos del estudiante (vienen de ttt3d/alumno/datos.py)
  let creditos = { autor: "", grupo: "", anio: "", linea1: "TicTacToe3D", linea2: "Proyecto OAC" };
  function pintarCreditos() {
    $("m_linea1").textContent = creditos.linea1; $("m_linea2").textContent = creditos.linea2;
    $("lbl_creditos").textContent = creditos.autor ? `${creditos.autor}  ·  ${creditos.grupo}  ·  ${creditos.anio}` : creditos.linea1;
    $("lbl_profe").textContent = creditos.linea2;
  }
  fetch("datos.json").then((r) => r.json()).then((d) => { creditos = d; pintarCreditos(); }).catch(() => pintarCreditos());

  // ------------------------------------------------------------------ utilidades de pantalla
  function msgMenu(t, color) { const l = $("lbl_menu"); l.textContent = t; l.style.color = color || "red"; }
  const nombreJugador = () => ($("var_nombre").value.trim().slice(0, 16) || "Jugador");
  const salaEscrita = () => $("var_sala").value.trim();
  function fecha(ts) {
    try { return new Date(ts * 1000).toLocaleString("es", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return String(ts); }
  }
  function llenarTabla(tbody, filas, vacio, columnas) {
    tbody.textContent = "";
    if (!filas.length) {
      const tr = document.createElement("tr"), td = document.createElement("td");
      td.colSpan = columnas; td.className = "vacio"; td.textContent = vacio; tr.appendChild(td); tbody.appendChild(tr); return;
    }
    for (const f of filas) {
      const tr = document.createElement("tr");
      if (f.clave !== undefined) tr.dataset.clave = f.clave;
      if (f.sel) tr.classList.add("sel");
      if (f.yo) tr.classList.add("yo");
      f.celdas.forEach((c, i) => {
        const td = document.createElement("td"); td.textContent = c;
        if (f.clases && f.clases[i]) td.className = f.clases[i];
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
  }

  // ------------------------------------------------------------------ navegación
  function mostrarMenu() {
    $("f_juego").hidden = true; $("f_menu").hidden = false; ponerEleccion(false);
    document.getElementById("f_juego").classList.remove("solo-ver");
    irPestana(S.pestana);
  }
  function mostrarTablero() {
    $("f_menu").hidden = true; $("f_juego").hidden = false;
    S.cache = new Array(64).fill(null); S.mensaje = ""; S.nota = ""; S.registrada = false;
    $("btn_otra").hidden = true; $("btn_bot_espera").hidden = true; ponerEleccion(false);
    $("lbl_x").textContent = "X="; $("lbl_y").textContent = "Y="; $("lbl_z").textContent = "Z=";
    $("lbl_info").textContent = ""; $("lbl_host").textContent = ""; $("lbl_espec").textContent = "";
    $("chat").hidden = S.modo !== "red";
    $("f_juego").classList.toggle("solo-ver", S.rol === "espectador");
    clearInterval(S.reloj); S.reloj = null;
  }
  function volverMenu() {
    if (S.modo === "red" && S.enSala && S.enlace) S.enlace.enviar({ t: "salir" });
    S.token++; S.botPensando = false; S.eligiendo = false; S.eleccionPedida = false; S.enSala = false; S.uniendo = false;
    S.esperando = false; S.estado = null; S.modo = null; S.rol = null; S.nota = ""; S.mensaje = "";
    mostrarMenu();
  }

  // ------------------------------------------------------------------ pestañas del menú
  function irPestana(p) {
    S.pestana = p;
    document.querySelectorAll(".pestana").forEach((b) => { const on = b.dataset.p === p; b.classList.toggle("activa", on); b.setAttribute("aria-selected", on); });
    document.querySelectorAll(".panel").forEach((d) => { d.hidden = d.id !== "p_" + p; });
    clearInterval(S.reloj); S.reloj = null;
    if (p === "buscar") { refrescarSalas(); S.reloj = setInterval(() => { if (S.conectado && !$("f_menu").hidden) refrescarSalas(true); }, 5000); }
    else if (p === "servidores") pintarServidores();
    else if (p === "historial") { refrescarHistorial(); pintarLocal(); }
    else if (p === "ranking") refrescarRanking();
  }

  // ------------------------------------------------------------------ conexión con el servidor
  function pintarConexion(texto, clase) {
    $("txt_conexion").textContent = texto; $("lampara").className = "lampara " + (clase || "");
    $("btn_conectar").textContent = S.conectado ? "Desconectar" : (S.promesaConexion ? "Cancelar" : "Conectar");
  }
  function textoConectado() {
    const h = S.hola;
    return "Conectado" + (h ? ` · ${Math.max(0, h.conectados)} en línea · ${h.mesas} ${h.mesas === 1 ? "sala" : "salas"}` : "");
  }
  function asegurarConexion() {
    if (S.conectado) return Promise.resolve();
    if (S.promesaConexion) return S.promesaConexion;
    let url;
    try { url = Red.urlServidor($("var_servidor").value); } catch (e) { return Promise.reject(e); }
    guardar("nombre", nombreJugador()); guardar("servidor", $("var_servidor").value.trim());
    const enlace = new Red.Enlace(url, { onmensaje: mensajeServidor, oncerrado: () => perdida(enlace) });
    S.enlace = enlace; S.hola = null;
    const destino = url.replace(/^wss?:\/\//, "");
    const p = enlace.abrir(45000).then(() => {
      S.conectado = true; pintarConexion(textoConectado(), "on");
    }).catch(() => {
      if (S.enlace === enlace) S.enlace = null;
      pintarConexion("Sin conexión", "mal");
      throw new Error(`No se pudo conectar con ${destino}. Revisa la dirección y que el servidor esté abierto.`);
    }).finally(() => { S.promesaConexion = null; pintarConexion(S.conectado ? textoConectado() : "Sin conexión", S.conectado ? "on" : "mal"); });
    S.promesaConexion = p;
    pintarConexion("Conectando… (Render gratis puede tardar ~1 min)", "espera");
    return p;
  }
  function desconectar() {
    const e = S.enlace; S.enlace = null; S.conectado = false; S.hola = null; S.promesaConexion = null;
    if (e) e.cerrar();
    S.enSala = false; S.uniendo = false;
    if (S.modo === "red") volverMenu();
    pintarConexion("Sin conexión", ""); S.salas = []; pintarSalas();
  }
  function perdida(enlace) {
    if (S.enlace !== enlace) return;
    S.enlace = null; S.conectado = false; S.enSala = false; S.uniendo = false; S.hola = null;
    pintarConexion("Sin conexión", "mal");
    for (const k of Object.keys(S.esperas)) { S.esperas[k].forEach((f) => f.mal(new Error("Se perdió la conexión"))); }
    S.esperas = {};
    if (S.modo === "red") { S.mensaje = "Se perdió la conexión con el servidor"; refrescar(); }
    else msgMenu("Se perdió la conexión con el servidor", "red");
  }
  function pedir(envio, respuesta) {      // envía un mensaje y espera la respuesta de tipo "respuesta"
    return asegurarConexion().then(() => new Promise((ok, mal) => {
      const lista = S.esperas[respuesta] = S.esperas[respuesta] || [];
      const w = { ok, mal };
      lista.push(w);
      setTimeout(() => { const i = lista.indexOf(w); if (i >= 0) { lista.splice(i, 1); mal(new Error("El servidor no respondió")); } }, 8000);
      S.enlace.enviar(envio);
    }));
  }

  function mensajeServidor(msg) {
    switch (msg.t) {
      case "hola": S.hola = msg; if (S.conectado) pintarConexion(textoConectado(), "on"); break;
      case "welcome":
        if (S.uniendo) {
          S.uniendo = false; S.enSala = true; S.modo = "red"; S.rol = msg.rol; S.yo = msg.you; S.sala = msg.sala || S.sala;
          msgMenu("", "red"); limpiarChat(); mostrarTablero(); S.estado = null; refrescar();
        } else if (S.modo === "red" && S.enSala) {
          S.yo = msg.you;
          const marca = msg.marca || "?";
          S.nota = S.eleccionPedida ? `Escogiste ${marca}. ¡Suerte!` : `Tu rival escogió antes: te toca ${marca}`;
        }
        break;
      case "estado":
        if (S.modo !== "red" || !S.enSala) break;
        S.estado = msg; S.esperando = false; S.mensaje = msg.aviso || ""; refrescar(); break;
      case "chat": if (S.modo === "red" && S.enSala) agregarChat(msg); break;
      case "chat_hist": if (S.modo === "red" && S.enSala) msg.mensajes.forEach(agregarChat); break;
      case "mesa_cerrada":
        if (S.modo === "red" && S.rol === "espectador") { volverMenu(); msgMenu(`La sala ${msg.sala} se cerró porque ya no quedan jugadores`, "#4d4d4d"); }
        break;
      case "salas": case "historial": case "ranking": {
        const l = S.esperas[msg.t] || []; S.esperas[msg.t] = [];
        l.forEach((f) => f.ok(msg)); break;
      }
      case "error": {
        const texto = String(msg.msg || "Error");
        S.esperando = false;
        if (S.uniendo) { S.uniendo = false; msgMenu(texto, "red"); }
        else if (S.modo === "red" && S.enSala) {
          if (/^Escribe más/.test(texto)) agregarSistema(texto);
          else { S.mensaje = texto; refrescar(); }
        } else msgMenu(texto, "red");
        break;
      }
      default: break;          // pong, fuera...
    }
  }

  async function entrar(forma) {          // "jugador" | "espectador" | "rapida"
    if (S.uniendo || S.enSala) return;
    const sala = salaEscrita() || (forma === "espectador" ? "" : "sala1");
    if (forma !== "rapida") {
      if (forma === "espectador" && !sala) { msgMenu("Escribe el nombre de la sala que quieres mirar", "red"); return; }
      if (!RE_SALA.test(sala)) { msgMenu("Sala inválida (letras, números, - y _; máx. 20)", "red"); return; }
    }
    msgMenu("Conectando...", "blue");
    try { await asegurarConexion(); } catch (e) { msgMenu(e.message, "red"); return; }
    if (S.uniendo || S.enSala) return;
    guardar("nombre", nombreJugador()); guardar("sala", sala || "sala1");
    S.uniendo = true; S.sala = sala;
    const nombre = nombreJugador();
    if (forma === "espectador") S.enlace.enviar({ t: "espectar", sala, nombre });
    else if (forma === "rapida") S.enlace.enviar({ t: "rapida", nombre, elige: true });
    else S.enlace.enviar({ t: "join", sala, nombre, elige: true });
  }

  // ------------------------------------------------------------------ elegir ficha (diálogo nuevo)
  function debeElegir(e) {
    if (S.modo === "bot" || S.modo === "local") return S.eligiendo;
    if (S.modo !== "red" || S.rol !== "jugador" || !S.enSala || !e) return false;
    return e.estado === "eligiendo" || (e.estado === "esperando" && !e.elegida);
  }
  function textosEleccion(e) {
    let t, sub, pie;
    if (S.modo === "bot") {
      t = "Elige tu ficha"; sub = `Jugarás contra el Bot (${NOMBRES_NIVEL[S.nivel]}).`;
      pie = "La X siempre abre la partida. Si eliges O, el Bot juega primero.";
    } else if (S.modo === "local") {
      t = "Jugador 1: elige tu ficha"; sub = "El Jugador 2 usará la otra."; pie = "La X siempre abre la partida.";
    } else {
      t = "Elige tu ficha";
      sub = (e && e.estado === "eligiendo") ? "Ya hay rival en la sala.\nQuien acepte primero se queda con esa ficha."
                                            : "Tu rival aún no llega.\nSi aceptas ahora, la ficha es tuya.";
      pie = "La X siempre abre la partida.";
    }
    $("ov_titulo").textContent = t; $("ov_sub").textContent = sub; $("ov_pie").textContent = pie;
  }
  function marcarLoseta(m) {
    S.marcaElegida = m;
    for (const [id, v] of [["btn_ficha_x", "X"], ["btn_ficha_o", "O"]]) {
      $(id).classList.toggle("sel", m === v); $(id).setAttribute("aria-checked", String(m === v));
    }
    $("ov_aceptar").disabled = !m || S.eleccionPedida;
  }
  function ponerEleccion(flag, e) {
    if (flag) textosEleccion(e);
    if (flag !== S.ovVisible) {
      S.ovVisible = flag; $("f_ov").hidden = !flag;
      if (flag) { S.eleccionPedida = false; marcarLoseta(null); $("btn_ficha_x").focus(); }
    }
  }
  function aceptarFicha() {
    const marca = S.marcaElegida;
    if (!marca || !S.ovVisible) return;
    const idx = marca === "X" ? 0 : 1, otra = marca === "X" ? "O" : "X";
    if (S.modo === "bot" || S.modo === "local") {
      if (!S.eligiendo) return;
      S.eligiendo = false;
      if (S.modo === "bot") { S.yo = idx; $("lbl_info").textContent = `Tu ficha: ${marca}  ·  Bot (${NOMBRES_NIVEL[S.nivel]}): ${otra}`; }
      else { S.nombres = idx === 0 ? ["Jugador 1", "Jugador 2"] : ["Jugador 2", "Jugador 1"];
             $("lbl_info").textContent = `Jugador 1 = ${marca}  ·  Jugador 2 = ${otra}`; }
      S.mensaje = ""; refrescar();
    } else if (S.modo === "red" && S.enSala && S.rol === "jugador") {
      S.eleccionPedida = true; $("ov_aceptar").disabled = true;
      S.enlace.enviar({ t: "elegir", marca });
    }
  }

  // ------------------------------------------------------------------ modos sin red
  function elegirNivel(n) {
    if (!NOMBRES_NIVEL[n]) n = "medio";
    S.nivel = n; guardar("nivel", n); $("sel_nivel").value = n;
  }
  function empezarLocal(modo) {
    S.token++; S.botPensando = false;
    S.modo = modo; S.rol = null; S.enSala = false; S.partida = new R.Partida(0); S.yo = null; S.nombres = ["Jugador 1", "Jugador 2"];
    S.eligiendo = true; S.estado = null; mostrarTablero(); refrescar();
  }
  const idxBot = () => 1 - S.yo;
  function estadoLocal() {
    const p = S.partida;
    const nombres = S.modo === "bot" ? ((S.yo === null || S.yo === 0) ? ["Tú", "Bot"] : ["Bot", "Tú"]) : S.nombres;
    return { tablero: p.tablero, turno: p.turno, estado: p.estado, ganador: p.ganador, linea: p.linea,
             jugadores: nombres, revancha: [false, false], aviso: null, espectadores: [] };
  }
  function turnoBot() {
    const p = S.partida;
    if (S.modo !== "bot" || S.eligiendo || S.yo === null || p.estado !== "jugando" || p.turno !== idxBot() || S.botPensando) return;
    S.botPensando = true;
    const token = S.token, t0 = Date.now(), tablero = p.tablero.slice(), marca = R.MARCAS[idxBot()];
    const terminar = (jugada) => {
      const resto = Math.max(0, 450 - (Date.now() - t0));
      setTimeout(() => { if (token === S.token) botJuega(jugada); }, resto);
    };
    try {
      if (!S.worker) S.worker = new Worker("scripts/maquina.js");
      S.worker.onmessage = (ev) => terminar(ev.data.jugada);
      S.worker.onerror = () => terminar(null);
      S.worker.postMessage({ tablero, marca, nivel: S.nivel });
    } catch (e) { terminar(null); }
  }
  function botJuega(jugada) {
    const p = S.partida, ib = idxBot();
    S.botPensando = false;
    if (S.modo !== "bot" || p.estado !== "jugando" || p.turno !== ib) return;
    if (jugada === null || jugada === undefined || !p.jugar(ib, jugada)[0]) {
      const libres = []; p.tablero.forEach((m, i) => { if (m === 0) libres.push(i); });
      p.jugar(ib, libres[Math.floor(Math.random() * libres.length)]);
    }
    S.mensaje = ""; refrescar();
  }

  // ------------------------------------------------------------------ acciones en el tablero
  function click(i) {
    const [x, y, z] = R.coordenadas(i);
    if (S.ovVisible || ((S.modo === "bot" || S.modo === "local") && S.eligiendo)) return;
    $("lbl_x").textContent = "X=" + x; $("lbl_y").textContent = "Y=" + y; $("lbl_z").textContent = "Z=" + z;
    if (S.modo === "bot" || S.modo === "local") {
      const p = S.partida;
      if (p.estado !== "jugando") return;
      if (S.modo === "bot" && (p.turno !== S.yo || S.botPensando)) { S.mensaje = "Espera tu turno"; refrescar(); return; }
      const [ok] = p.jugar(p.turno, i);
      S.mensaje = ok ? "" : "Jugada Inválida"; refrescar();
    } else if (S.modo === "red") {
      if (S.rol !== "jugador") return;                 // los espectadores solo miran
      const e = S.estado;
      if (!S.conectado || !e || e.estado !== "jugando") return;
      if (e.turno !== S.yo) { S.mensaje = "No es tu turno"; refrescar(); return; }
      if (e.tablero[i] !== 0) { S.mensaje = "Jugada Inválida"; refrescar(); return; }
      if (S.esperando) return;
      S.esperando = true; S.mensaje = ""; S.nota = ""; S.enlace.enviar({ t: "move", i });
    }
  }
  function otraPartida() {
    if (S.modo === "bot" || S.modo === "local") {
      S.partida.reiniciar(1 - S.partida.inicio); S.mensaje = ""; S.botPensando = false; S.token++; S.registrada = false; refrescar();
    } else if (S.modo === "red" && S.conectado && S.rol === "jugador") S.enlace.enviar({ t: "rematch" });
  }

  // ------------------------------------------------------------------ dibujo de la pantalla de juego
  function textoTurno(e) {
    const t = e.turno, marca = R.SIMBOLO[R.MARCAS[t]];
    if (S.modo === "red") {
      if (S.rol === "espectador") return `Turno de ${e.jugadores[t] || "?"} (${marca})`;
      return t === S.yo ? `Tu turno (${marca})` : `Turno de ${e.jugadores[t] || "rival"} (${marca})`;
    }
    if (S.modo === "bot") return t === S.yo ? `Tu turno (${marca})` : `Turno del Bot (${marca})`;
    return `${S.nombres[t]} (${marca})`;
  }
  function botonRevancha(e) {
    const b = $("btn_otra");
    if (S.modo === "red") {
      const yo = S.yo, otro = 1 - S.yo;
      if (e.revancha[yo]) { b.textContent = "Esperando al rival..."; b.disabled = true; }
      else { b.textContent = e.revancha[otro] ? "El rival quiere otra" : "Jugar otra vez"; b.disabled = false; }
    } else { b.textContent = "Jugar otra vez"; b.disabled = false; }
    b.hidden = false;
  }
  function infoRed(e) {
    if (!S.conectado) { $("lbl_info").textContent = ""; return; }
    const j = (e && e.jugadores) || [null, null];
    if (S.rol === "espectador") {
      $("lbl_info").textContent = `Sala ${S.sala}  |  Modo espectador  |  X: ${j[0] || "—"}  ·  O: ${j[1] || "—"}`;
      return;
    }
    const elegida = !!(e && e.elegida);
    const marca = (elegida && (S.yo === 0 || S.yo === 1)) ? R.SIMBOLO[R.MARCAS[S.yo]] : "?";
    const rival = (S.yo === 0 || S.yo === 1) ? j[1 - S.yo] : null;
    $("lbl_info").textContent = `Sala ${S.sala}  |  Tu ficha: ${marca}  |  Rival: ${rival || "(nadie aún)"}`;
  }
  function pon(el, texto, color) { el.textContent = texto; if (color) el.style.color = color; }
  function recortar(t, n) { return t.length > n ? t.slice(0, n - 1) + "…" : t; }

  function guardarFin(e) {          // anota en "Mis partidas" (solo en este navegador)
    if (S.registrada || S.rol === "espectador") return;
    S.registrada = true;
    let modo, rival, res;
    if (S.modo === "bot") { modo = `Bot (${NOMBRES_NIVEL[S.nivel]})`; rival = "Bot"; res = e.estado === "empate" ? "Empate" : (e.ganador === S.yo ? "Ganaste" : "Perdiste"); }
    else if (S.modo === "local") { modo = "2 jugadores"; rival = "—"; res = e.estado === "empate" ? "Empate" : `Ganó ${S.nombres[e.ganador]}`; }
    else { modo = "En línea · " + S.sala; rival = e.jugadores[1 - S.yo] || "?"; res = e.estado === "empate" ? "Empate" : (e.ganador === S.yo ? "Ganaste" : "Perdiste"); }
    let lista = [];
    try { lista = JSON.parse(leer("local", "[]")); } catch (x) { lista = []; }
    lista.unshift({ ts: Math.floor(Date.now() / 1000), modo, rival, res });
    guardar("local", JSON.stringify(lista.slice(0, 50)));
  }

  function refrescar() {
    const e = (S.modo === "bot" || S.modo === "local") ? estadoLocal() : S.estado;
    if (S.modo === "red") infoRed(e);
    const elegir = debeElegir(e);
    ponerEleccion(elegir, e);
    $("btn_otra").hidden = true; $("btn_bot_espera").hidden = true;
    if (S.modo === "red") {
      const esp = (e && e.espectadores) || [];
      $("lbl_espec").textContent = esp.length ? recortar(`Espectadores (${esp.length}): ${esp.join(", ")}`, 44) : "";
      $("chat_cab").textContent = S.rol === "espectador" ? "Chat de la sala (miras como espectador)" : "Chat de la sala";
    }
    if (!e) {
      pon($("lbl_estado"), (S.mensaje || (S.conectado ? "Conectado, esperando datos..." : "Sin conexión con el servidor")).slice(0, 48), S.conectado ? "blue" : "red");
      $("lbl_turno").textContent = ""; return;
    }
    const linea = new Set(e.linea || []);
    for (let i = 0; i < 64; i++) {
      const m = e.tablero[i], gana = linea.has(i), clave = m + (gana ? "g" : "");
      if (S.cache[i] === clave) continue;
      S.cache[i] = clave;
      celdas[i].textContent = m === 1 ? "X" : m === 2 ? "O" : "";
      celdas[i].className = "celda" + (gana ? " gana" : m === 1 ? " x" : m === 2 ? " o" : "");
    }
    const estado = e.estado, espectador = S.rol === "espectador";
    let texto = "", color = "green", turnoTxt = "";
    if (!S.conectado && S.modo === "red") { texto = S.mensaje || "Sin conexión con el servidor"; color = "red"; }
    else if (elegir && (S.modo === "bot" || S.modo === "local")) { texto = "¡Escoge tu ficha!"; color = "blue"; turnoTxt = "Escoge X u O"; }
    else if (estado === "eligiendo") { texto = S.mensaje || (espectador ? "Los jugadores eligen ficha" : "¡Escoge tu ficha!"); color = "blue"; turnoTxt = espectador ? "Esperando..." : "Escoge X u O"; }
    else if (estado === "esperando") {
      texto = S.mensaje || (espectador ? "Esperando a los jugadores..." : "Esperando a otro jugador..."); color = "orangered";
      turnoTxt = espectador ? "Esperando..." : (elegir ? "Escoge X u O" : "Esperando rival...");
      if (!espectador) $("btn_bot_espera").hidden = false;
    } else if (estado === "jugando") { texto = S.mensaje || S.nota; color = S.mensaje ? "red" : "green"; turnoTxt = textoTurno(e); }
    else if (estado === "empate") { texto = "¡Empate!"; color = "blue"; if (!espectador) botonRevancha(e); guardarFin(e); }
    else {
      const g = e.ganador;
      if (espectador) texto = `Ganó ${e.jugadores[g] || "?"} (${R.SIMBOLO[R.MARCAS[g]]})`;
      else if (S.modo === "local") texto = `${S.nombres[g]} GANÓ`;
      else if (g === S.yo) texto = "¡Ganaste!";
      else texto = S.modo === "bot" ? "Perdiste" : `Ganó ${e.jugadores[g] || "el rival"}`;
      color = "blue"; if (!espectador) botonRevancha(e); guardarFin(e);
    }
    if (estado === "jugando") S.registrada = false;
    pon($("lbl_estado"), texto.slice(0, 48), color);
    $("lbl_turno").textContent = turnoTxt;
    $("lbl_host").textContent = (S.modo === "red" && estado === "esperando" && S.compartir && !espectador) ? "Rival: entra a " + S.compartir.split(/\s+o\s+/)[0] : "";
    if (estado === "jugando" && S.modo === "bot" && !S.eligiendo) {
      turnoBot();
      if (S.partida.turno === idxBot()) $("lbl_turno").textContent = "Bot pensando...";
    }
  }

  // ------------------------------------------------------------------ chat
  function limpiarChat() { $("chat_log").textContent = ""; $("chat_texto").value = ""; }
  function pegarEnChat(div) {
    const log = $("chat_log");
    const abajo = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.appendChild(div);
    while (log.childNodes.length > 150) log.removeChild(log.firstChild);
    if (abajo) log.scrollTop = log.scrollHeight;
  }
  function agregarChat(m) {
    const d = document.createElement("div"); d.className = "msg";
    const h = document.createElement("span"); h.className = "hora";
    try { h.textContent = new Date(m.ts * 1000).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }); } catch (e) { h.textContent = ""; }
    const a = document.createElement("span");
    a.className = "autor " + (m.rol === "espectador" ? "esp" : m.marca === "O" ? "o" : "x");
    a.textContent = m.de + (m.rol === "espectador" ? " (espectador)" : m.marca ? ` (${m.marca})` : "") + ": ";
    const t = document.createElement("span"); t.textContent = m.texto;          // textContent: el chat no puede inyectar HTML
    d.append(h, a, t); pegarEnChat(d);
  }
  function agregarSistema(texto) {
    const d = document.createElement("div"); d.className = "msg sis"; d.textContent = texto; pegarEnChat(d);
  }
  function enviarChat(ev) {
    ev.preventDefault();
    const t = $("chat_texto").value.trim();
    if (!t || !S.enlace || !S.enSala) return;
    S.enlace.enviar({ t: "chat", texto: t }); $("chat_texto").value = "";
  }

  // ------------------------------------------------------------------ buscar partidas
  function pintarSalas() {
    const f = $("filtro_salas").value.trim().toLowerCase();
    const filas = S.salas.filter((s) => !f || s.sala.toLowerCase().includes(f) || (s.jugadores || []).some((n) => n && n.toLowerCase().includes(f)));
    llenarTabla($("tb_salas"), filas.map((s) => ({
      clave: s.sala, sel: s.sala === S.salaSel,
      celdas: [s.sala, ESTADOS_SALA[s.estado] || s.estado, (s.jugadores || []).map((n) => n || "—").join(" vs "), String(s.espectadores)],
      clases: [null, s.abierta ? "ok" : null, null, null],
    })), S.conectado ? "No hay salas con ese filtro. Crea una desde la pestaña Jugar." : "Conéctate a un servidor para ver sus salas.", 4);
    const sel = S.salas.find((s) => s.sala === S.salaSel);
    $("btn_unirme").disabled = !(sel && sel.abierta); $("btn_ver").disabled = !sel;
  }
  function refrescarSalas(silencioso) {
    if (!S.conectado && silencioso) return;
    pedir({ t: "listar" }, "salas").then((m) => {
      S.salas = m.salas || [];
      if (S.salaSel && !S.salas.some((s) => s.sala === S.salaSel)) S.salaSel = null;
      pintarSalas();
    }).catch((e) => { if (!silencioso) { S.salas = []; pintarSalas(); msgMenu(e.message, "red"); } });
  }

  // ------------------------------------------------------------------ servidores
  const servidorPropio = () => (location.protocol === "file:" ? "localhost:8765" : location.host);
  function cargarServidores() {
    let l = [];
    try { l = JSON.parse(leer("servidores", "[]")).filter((x) => typeof x === "string"); } catch (e) { l = []; }
    if (!l.length) l = [servidorPropio()];
    S.servidores = l.map((dir) => ({ dir, estado: "Sin probar", ms: null, mesas: null, enLinea: null }));
  }
  function guardarServidores() { guardar("servidores", JSON.stringify(S.servidores.map((s) => s.dir))); }
  function pintarServidores() {
    llenarTabla($("tb_serv"), S.servidores.map((s) => ({
      clave: s.dir, sel: s.dir === S.servSel,
      celdas: [s.dir, s.estado, s.ms === null ? "—" : s.ms + " ms", s.mesas === null ? "—" : String(s.mesas), s.enLinea === null ? "—" : String(s.enLinea)],
      clases: [null, s.estado === "En línea" ? "ok" : (s.estado === "Probando..." ? "esp" : (s.estado === "Sin probar" ? null : "mal")), null, null, null],
    })), "No hay servidores en la lista.", 5);
    $("btn_usar_serv").disabled = !S.servSel; $("btn_quitar_serv").disabled = !S.servSel;
  }
  function probar(s) {
    s.estado = "Probando..."; pintarServidores();
    return Red.sondear(s.dir).then((r) => { Object.assign(s, { estado: "En línea", ms: r.ms, mesas: r.mesas, enLinea: r.enLinea }); })
      .catch((e) => { Object.assign(s, { estado: /inválida|Escribe/.test(e.message) ? "Dirección inválida" : "Sin respuesta", ms: null, mesas: null, enLinea: null }); })
      .then(pintarServidores);
  }
  function agregarServidor() {
    const t = $("nuevo_servidor").value.trim();
    try { Red.urlServidor(t); } catch (e) { msgMenu(e.message, "red"); return; }
    if (!S.servidores.some((s) => s.dir === t)) { S.servidores.push({ dir: t, estado: "Sin probar", ms: null, mesas: null, enLinea: null }); guardarServidores(); }
    $("nuevo_servidor").value = ""; S.servSel = t; msgMenu("", "red"); pintarServidores();
    probar(S.servidores.find((s) => s.dir === t));
  }

  // ------------------------------------------------------------------ historial y clasificación
  function refrescarHistorial() {
    pedir({ t: "historial" }, "historial").then((m) => {
      llenarTabla($("tb_hist"), (m.filas || []).map((h) => ({
        celdas: [fecha(h.fecha), h.sala, h.x, h.o,
                 h.resultado === "empate" ? "Empate" : `Ganó ${h.resultado === "X" ? h.x : h.o} (${h.resultado})` + (h.motivo === "abandono" ? " · abandono" : ""), String(h.jugadas)] })),
        "Aún no hay partidas terminadas en este servidor.", 6);
    }).catch(() => llenarTabla($("tb_hist"), [], "Conéctate a un servidor para ver su historial.", 6));
  }
  function pintarLocal() {
    let l = [];
    try { l = JSON.parse(leer("local", "[]")); } catch (e) { l = []; }
    llenarTabla($("tb_local"), l.map((p) => ({ celdas: [fecha(p.ts), p.modo, p.rival, p.res] })), "Todavía no has terminado partidas en este navegador.", 4);
  }
  function refrescarRanking() {
    pedir({ t: "ranking" }, "ranking").then((m) => {
      const yo = nombreJugador().toLowerCase();
      llenarTabla($("tb_rank"), (m.filas || []).map((r, i) => ({
        yo: r.nombre.toLowerCase() === yo, celdas: [String(i + 1), r.nombre, String(r.pj), String(r.g), String(r.e), String(r.p), String(r.pts)] })),
        "Todavía no hay resultados. ¡Juega una partida en línea!", 7);
    }).catch(() => llenarTabla($("tb_rank"), [], "Conéctate a un servidor para ver la clasificación.", 7));
  }

  // ------------------------------------------------------------------ pantalla completa, salir, dirección para el rival
  function pantallaCompleta() {
    const d = document;
    if (d.fullscreenElement) d.exitFullscreen && d.exitFullscreen();
    else if (d.documentElement.requestFullscreen) d.documentElement.requestFullscreen().catch(() => {});
  }
  function salir() {
    if (S.enlace) S.enlace.cerrar();
    if (document.fullscreenElement) document.exitFullscreen();
    window.close();
    $("despedida").hidden = false;
  }
  function prepararCompartir() {
    if (location.protocol === "file:") return;
    const local = /^(localhost|127\.)/.test(location.hostname), privada = /^(10\.|192\.168\.|172\.)/.test(location.hostname);
    if (!local && !privada) { S.compartir = location.origin; mostrarCompartir(); return; }
    fetch("info").then((r) => r.json()).then((d) => {
      const p = location.port || d.puerto || Red.PUERTO_LAN;
      S.compartir = (d.ips || []).length ? d.ips.map((ip) => `http://${ip}:${p}`).join("   o   ") : location.origin;
      mostrarCompartir();
    }).catch(() => { S.compartir = location.origin; mostrarCompartir(); });
  }
  function mostrarCompartir() { $("lbl_compartir").textContent = "Dirección para tu rival (escríbela en su navegador):  " + S.compartir; }
  function copiarCompartir() {
    const t = (S.compartir || location.origin).split(/\s+o\s+/)[0].trim();
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(() => msgMenu("Dirección copiada: " + t, "green"), () => msgMenu("Dirección: " + t, "#4d4d4d"));
    else msgMenu("Dirección para tu rival: " + t, "#4d4d4d");
  }

  // ------------------------------------------------------------------ eventos y arranque
  $("var_nombre").value = leer("nombre", "Jugador");
  $("var_servidor").value = location.protocol === "file:" ? leer("servidor", "localhost:8765") : (leer("servidor", "") || location.host);
  $("var_sala").value = leer("sala", "sala1");
  try {      // enlace compartible: ?servidor=mi-juego.onrender.com&sala=examen1  (rellena los campos)
    const q = new URLSearchParams(location.search);
    if (q.get("servidor")) $("var_servidor").value = q.get("servidor").slice(0, 100);
    if (q.get("sala")) $("var_sala").value = q.get("sala").slice(0, 20);
  } catch (e) { /* sin parámetros */ }
  elegirNivel(leer("nivel", "medio"));
  cargarServidores();
  S.servSel = null;

  document.querySelectorAll(".pestana").forEach((b) => b.addEventListener("click", () => irPestana(b.dataset.p)));
  $("sel_nivel").onchange = () => elegirNivel($("sel_nivel").value);
  $("btn_bot").onclick = () => empezarLocal("bot");
  $("btn_local").onclick = () => empezarLocal("local");
  $("btn_entrar").onclick = () => entrar("jugador");
  $("btn_mirar").onclick = () => entrar("espectador");
  $("btn_rapida").onclick = () => entrar("rapida");
  $("btn_rapida2").onclick = () => entrar("rapida");
  $("btn_conectar").onclick = () => {
    if (S.conectado) desconectar();
    else if (S.promesaConexion) { const e = S.enlace; S.enlace = null; S.promesaConexion = null; if (e) e.cerrar(); pintarConexion("Sin conexión", ""); msgMenu("Conexión cancelada", "#4d4d4d"); }
    else asegurarConexion().then(() => msgMenu("", "red")).catch((e) => msgMenu(e.message, "red"));
  };
  $("btn_actualizar_salas").onclick = () => refrescarSalas();
  $("filtro_salas").addEventListener("input", pintarSalas);
  $("tb_salas").addEventListener("click", (ev) => { const tr = ev.target.closest("tr"); if (tr && tr.dataset.clave) { S.salaSel = tr.dataset.clave; pintarSalas(); } });
  $("tb_salas").addEventListener("dblclick", (ev) => { const tr = ev.target.closest("tr"); if (tr && tr.dataset.clave) { S.salaSel = tr.dataset.clave; $("var_sala").value = S.salaSel; entrar(S.salas.find((s) => s.sala === S.salaSel).abierta ? "jugador" : "espectador"); } });
  $("btn_unirme").onclick = () => { if (S.salaSel) { $("var_sala").value = S.salaSel; entrar("jugador"); } };
  $("btn_ver").onclick = () => { if (S.salaSel) { $("var_sala").value = S.salaSel; entrar("espectador"); } };
  $("btn_agregar_serv").onclick = agregarServidor;
  $("nuevo_servidor").addEventListener("keydown", (ev) => { if (ev.key === "Enter") agregarServidor(); });
  $("btn_probar_todos").onclick = () => S.servidores.forEach(probar);
  $("tb_serv").addEventListener("click", (ev) => { const tr = ev.target.closest("tr"); if (tr && tr.dataset.clave) { S.servSel = tr.dataset.clave; pintarServidores(); } });
  $("btn_usar_serv").onclick = () => {
    if (!S.servSel) return;
    if (S.conectado && $("var_servidor").value.trim() !== S.servSel) desconectar();
    $("var_servidor").value = S.servSel; guardar("servidor", S.servSel); msgMenu("Servidor seleccionado: " + S.servSel, "green"); irPestana("jugar");
  };
  $("btn_quitar_serv").onclick = () => {
    S.servidores = S.servidores.filter((s) => s.dir !== S.servSel); S.servSel = null;
    if (!S.servidores.length) cargarServidores();
    guardarServidores(); pintarServidores();
  };
  $("btn_actualizar_hist").onclick = () => { refrescarHistorial(); pintarLocal(); };
  $("btn_borrar_local").onclick = () => { guardar("local", "[]"); pintarLocal(); };
  $("btn_actualizar_rank").onclick = refrescarRanking;
  $("m_pantalla").onclick = pantallaCompleta; $("btn_pantalla").onclick = pantallaCompleta;
  $("m_salir").onclick = salir; $("btn_salir").onclick = salir;
  $("btn_menu").onclick = volverMenu;
  $("btn_otra").onclick = otraPartida;
  $("btn_bot_espera").onclick = () => { volverMenu(); empezarLocal("bot"); };
  $("btn_ficha_x").onclick = () => marcarLoseta("X");
  $("btn_ficha_o").onclick = () => marcarLoseta("O");
  $("ov_aceptar").onclick = aceptarFicha;
  $("ov_cancelar").onclick = volverMenu;
  $("chat_form").addEventListener("submit", enviarChat);
  $("lbl_compartir").addEventListener("dblclick", copiarCompartir);
  ["var_nombre", "var_servidor"].forEach((id) => $(id).addEventListener("keydown", (ev) => { if (ev.key === "Enter") $("btn_conectar").click(); }));
  $("var_sala").addEventListener("keydown", (ev) => { if (ev.key === "Enter") $("btn_entrar").click(); });
  document.addEventListener("keydown", (ev) => {
    if (!S.ovVisible || (ev.target && /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName))) return;
    if (ev.key === "x" || ev.key === "X") marcarLoseta("X");
    else if (ev.key === "o" || ev.key === "O") marcarLoseta("O");
    else if (ev.key === "Enter" && S.marcaElegida && !$("ov_aceptar").disabled) aceptarFicha();
    else if (ev.key === "Escape") volverMenu();
  });
  window.addEventListener("beforeunload", () => { try { if (S.enlace) S.enlace.cerrar(); } catch (e) { /* nada */ } });
  pintarCreditos(); prepararCompartir(); pintarConexion("Sin conexión", ""); pintarSalas(); mostrarMenu();
  window.__juego = { S, refrescar };     // para las pruebas automáticas
})();
