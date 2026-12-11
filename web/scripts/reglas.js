/* reglas.js - Reglas del TicTacToe3D (tablero 4x4x4). Mismo codigo de reglas que tablero.py.
   No sabe nada de pantallas ni de red. Lo usan la pagina (app.js) y el Bot (maquina.js).
   Indice de casilla: i = z*16 + y*4 + x  (0..63) */
(function (root) {
  "use strict";
  const N = 4, CASILLAS = 64, VACIA = 0, MARCA_X = 1, MARCA_O = 2;
  const MARCAS = [MARCA_X, MARCA_O];            // jugador 0 -> X, jugador 1 -> O
  const SIMBOLO = [" ", "X", "O"];

  const indice = (x, y, z) => z * 16 + y * 4 + x;
  const coordenadas = (i) => [i % 4, Math.floor((i % 16) / 4), Math.floor(i / 16)];

  // 76 lineas ganadoras: 13 direcciones canonicas desde cada casilla, si la linea de 4 cabe en el cubo
  function generarLineas() {
    const dirs = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dy && !dz) continue;
      const primero = [dx, dy, dz].find((c) => c !== 0);
      if (primero > 0) dirs.push([dx, dy, dz]);
    }
    const lineas = [];
    for (const [dx, dy, dz] of dirs)
      for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x + 3 * dx, fy = y + 3 * dy, fz = z + 3 * dz;
        if (fx >= 0 && fx < N && fy >= 0 && fy < N && fz >= 0 && fz < N) {
          const l = [];
          for (let k = 0; k < 4; k++) l.push(indice(x + k * dx, y + k * dy, z + k * dz));
          lineas.push(l);
        }
      }
    return lineas;
  }
  const LINEAS = generarLineas();
  if (LINEAS.length !== 76) throw new Error("Deben existir 76 lineas ganadoras");
  const LINEAS_POR_CASILLA = [];
  for (let i = 0; i < CASILLAS; i++) {
    const r = [];
    LINEAS.forEach((l, n) => { if (l.includes(i)) r.push(n); });
    LINEAS_POR_CASILLA.push(r);
  }

  function lineaGanadora(tablero, i) {
    const m = tablero[i];
    if (m === VACIA) return null;
    for (const n of LINEAS_POR_CASILLA[i]) {
      const l = LINEAS[n];
      if (l.every((c) => tablero[c] === m)) return l;
    }
    return null;
  }

  class Partida {
    constructor(inicia = 0) { this.reiniciar(inicia); }
    reiniciar(inicia = 0) {
      this.tablero = new Array(CASILLAS).fill(VACIA);
      this.turno = inicia; this.inicio = inicia;
      this.estado = "jugando";            // "jugando" | "ganada" | "empate"
      this.ganador = null; this.linea = null; this.jugadas = 0;
    }
    jugar(jugador, i) {                   // devuelve [ok, motivo]
      if (this.estado !== "jugando") return [false, "La partida ya termino"];
      if (jugador !== this.turno) return [false, "No es tu turno"];
      if (!Number.isInteger(i) || i < 0 || i >= CASILLAS) return [false, "Casilla invalida"];
      if (this.tablero[i] !== VACIA) return [false, "Jugada Invalida: casilla ocupada"];
      this.tablero[i] = MARCAS[jugador];
      this.jugadas++;
      const linea = lineaGanadora(this.tablero, i);
      if (linea) { this.estado = "ganada"; this.ganador = jugador; this.linea = linea; }
      else if (this.jugadas === CASILLAS) this.estado = "empate";
      else this.turno = 1 - this.turno;
      return [true, null];
    }
  }

  root.Reglas = { N, CASILLAS, VACIA, MARCA_X, MARCA_O, MARCAS, SIMBOLO, LINEAS, LINEAS_POR_CASILLA,
                  indice, coordenadas, lineaGanadora, Partida };
  if (typeof module !== "undefined" && module.exports) module.exports = root.Reglas;
})(typeof self !== "undefined" ? self : this);
