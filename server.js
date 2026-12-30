// Servidor de Gilla: un solo mundo para todos, sin anfitrión.
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = process.env.PORT || 3000;
const MAX = Number(process.env.MAX_JUGADORES) || 8; // el chat de voz conecta a todos con todos

const html = fs.readFileSync(path.join(__dirname, "public", "index.html"));
const htmlGz = zlib.gzipSync(html);

const jugadores = new Map(); // id -> socket
let siguienteId = 1;
let latido = null; // solo existe mientras el mundo está activo

const server = http.createServer((req, res) => {
  const ruta = req.url.split("?")[0];
  if (ruta === "/salud") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ juego: "gilla", mundoActivo: latido !== null, jugadores: jugadores.size }));
  }
  if (ruta === "/" || ruta === "/index.html") {
    const gz = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      ...(gz && { "Content-Encoding": "gzip" }),
    });
    return res.end(gz ? htmlGz : html);
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

const enviar = (ws, msg) => {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
};
const aLosDemas = (yo, msg) => {
  for (const [id, ws] of jugadores) if (id !== yo) enviar(ws, msg);
};

function activarMundo() {
  if (latido) return;
  // Quita las conexiones muertas (móvil sin señal, app cerrada de golpe)
  latido = setInterval(() => {
    for (const ws of jugadores.values()) {
      if (!ws.vivo) { ws.terminate(); continue; }
      ws.vivo = false;
      ws.ping();
    }
  }, 15000);
  console.log("🌎 Mundo activado");
}

function dormirMundo() {
  clearInterval(latido);
  latido = null;
  siguienteId = 1;
  console.log("💤 Mundo vacío: procesos detenidos, esperando jugadores");
}

wss.on("connection", (ws) => {
  if (jugadores.size >= MAX) return ws.close(1013, "Mundo lleno");

  activarMundo();
  const id = siguienteId++;
  const otros = [...jugadores.keys()];
  jugadores.set(id, ws);
  ws.vivo = true;
  ws.on("pong", () => (ws.vivo = true));
  ws.on("error", () => ws.terminate());

  enviar(ws, { t: "hola", id, otros });
  aLosDemas(id, { t: "entra", id });
  console.log(`Entró el jugador ${id} (${jugadores.size} en el mundo)`);

  ws.on("message", (data) => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m) return;
    if (m.t === "estado") aLosDemas(id, { t: "estado", id, s: m.s });       // movimiento, color, nombre, modos
    else if (m.t === "rtc") enviar(jugadores.get(m.a), { t: "rtc", de: id, d: m.d }); // chat de voz
  });

  ws.on("close", () => {
    jugadores.delete(id);
    aLosDemas(id, { t: "sale", id });
    console.log(`Salió el jugador ${id} (${jugadores.size} en el mundo)`);
    if (jugadores.size === 0) dormirMundo();
  });
});

server.listen(PORT, () => console.log("Servidor de Gilla en el puerto " + PORT));
