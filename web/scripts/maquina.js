/* maquina.js - Oponente automatico (mismo algoritmo que ia_bot). Corre en un Web Worker para no
   congelar la pagina:  worker.postMessage({tablero, marca, nivel})  ->  responde {jugada}.
   Niveles: "facil" (azar, gana si puede), "medio" (gana/bloquea/potencial), "dificil" (+ alfa-beta). */
(function (root) {
  "use strict";
  if (typeof importScripts === "function") importScripts("reglas.js");
  const R = root.Reglas || require("./reglas.js");
  const { LINEAS_POR_CASILLA, CASILLAS, VACIA } = R;
  const PESO_LINEA = [0, 1, 10, 120];
  const GANAR = 1000000;
  const ahora = () => Date.now();

  class Estado {
    constructor(tablero, yo) {
      this.yo = yo; this.rival = 3 - yo; this.t = tablero.slice();
      this.cnt = [null, new Array(76).fill(0), new Array(76).fill(0)];
      this.t.forEach((m, i) => { if (m !== VACIA) for (const n of LINEAS_POR_CASILLA[i]) this.cnt[m][n]++; });
    }
    poner(i, m) {
      this.t[i] = m; let gano = false; const c = this.cnt[m];
      for (const n of LINEAS_POR_CASILLA[i]) { c[n]++; if (c[n] === 4) gano = true; }
      return gano;
    }
    quitar(i, m) { this.t[i] = VACIA; const c = this.cnt[m]; for (const n of LINEAS_POR_CASILLA[i]) c[n]--; }
    libres() { const r = []; for (let i = 0; i < CASILLAS; i++) if (this.t[i] === VACIA) r.push(i); return r; }
    ganaEn(i, m) { const c = this.cnt[m]; return LINEAS_POR_CASILLA[i].some((n) => c[n] === 3); }
    evaluar(m) {
      const cm = this.cnt[m], co = this.cnt[3 - m]; let s = 0;
      for (let n = 0; n < 76; n++) {
        if (co[n] === 0 && cm[n]) s += PESO_LINEA[cm[n]];
        else if (cm[n] === 0 && co[n]) s -= PESO_LINEA[co[n]];
      }
      return s;
    }
    potencial(i, m) {
      const cm = this.cnt[m], co = this.cnt[3 - m]; let s = 0;
      for (const n of LINEAS_POR_CASILLA[i]) {
        if (co[n] === 0) s += PESO_LINEA[cm[n] < 3 ? cm[n] + 1 : 3] + 1;
        if (cm[n] === 0 && co[n]) s += PESO_LINEA[co[n]];
      }
      return s;
    }
  }

  function candidatas(est, m, k) {
    const libres = est.libres();
    const gan = libres.filter((i) => est.ganaEn(i, m));
    if (gan.length) return [gan.slice(0, 1), true];
    const amen = libres.filter((i) => est.ganaEn(i, 3 - m));
    if (amen.length) return [amen, true];
    libres.sort((a, b) => est.potencial(b, m) - est.potencial(a, m));
    return [libres.slice(0, k), false];
  }

  function negamax(est, m, prof, alfa, beta, ancho, limite) {
    if (ahora() > limite) return est.evaluar(m);
    const [cand] = candidatas(est, m, ancho);
    if (!cand.length) return 0;
    let mejor = -GANAR * 2;
    for (const i of cand) {
      let v;
      if (est.poner(i, m)) v = GANAR + prof;
      else if (prof <= 1) v = -est.evaluar(3 - m);
      else v = -negamax(est, 3 - m, prof - 1, -beta, -alfa, ancho, limite);
      est.quitar(i, m);
      if (v > mejor) mejor = v;
      if (mejor > alfa) alfa = mejor;
      if (alfa >= beta) break;
    }
    return mejor;
  }

  const azar = (a) => a[Math.floor(Math.random() * a.length)];

  function elegirJugada(tablero, marca, nivel = "medio", tiempoMax = 1500) {
    const est = new Estado(tablero, marca);
    const libres = est.libres();
    if (!libres.length) return null;
    if (nivel === "facil") {
      const g = libres.filter((i) => est.ganaEn(i, marca));
      return g.length ? g[0] : azar(libres);
    }
    const [cand, forzada] = candidatas(est, marca, 64);
    if (forzada) return cand[0];
    if (nivel === "medio") {
      let mejor = cand[0], mv = -Infinity;
      for (const i of cand) { const v = est.potencial(i, marca) + Math.random(); if (v > mv) { mv = v; mejor = i; } }
      return mejor;
    }
    const limite = ahora() + tiempoMax;
    cand.sort((a, b) => est.potencial(b, marca) - est.potencial(a, marca));
    let mi = cand[0], mv = -GANAR * 3;
    for (const i of cand.slice(0, 12)) {
      est.poner(i, marca);
      let v = -negamax(est, 3 - marca, 3, -GANAR * 3, GANAR * 3, 8, limite);
      est.quitar(i, marca);
      v += Math.random();
      if (v > mv) { mi = i; mv = v; }
      if (ahora() > limite) break;
    }
    return mi;
  }

  root.Bot = { elegirJugada, NIVELES: ["facil", "medio", "dificil"] };
  if (typeof module !== "undefined" && module.exports) module.exports = root.Bot;
  if (typeof importScripts === "function") {
    root.onmessage = (ev) => {
      const { tablero, marca, nivel } = ev.data;
      root.postMessage({ jugada: elegirJugada(tablero, marca, nivel) });
    };
  }
})(typeof self !== "undefined" ? self : this);
