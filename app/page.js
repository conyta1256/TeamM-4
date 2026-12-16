"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./page.module.css";


const MapaDinamico = dynamic(() => import("./componentes/Mapa"), {
  ssr: false,
});

const CLAVE_PROGRESO = "tour-valdivia-progreso";
const CLAVE_LOG_PENDIENTE = "tour-valdivia-log-pendiente-v1";
const TAMANO_LOTE_LOG = 20;
const COLORES_CONFETI = ["#176b52", "#f4b942", "#ef6f6c", "#4385e8", "#a66bd4"];

// Debe coincidir con VALDIVIA_BOUNDS de Mapa.js
const LIMITES_VALDIVIA = [
  [-39.95, -73.45],
  [-39.68, -73.04],
];

function estaEnValdivia({ lat, lng }) {
  return (
    lat >= LIMITES_VALDIVIA[0][0]
    && lat <= LIMITES_VALDIVIA[1][0]
    && lng >= LIMITES_VALDIVIA[0][1]
    && lng <= LIMITES_VALDIVIA[1][1]
  );
}

// Distancia en metros entre dos coordenadas (fórmula de Haversine)
function distanciaMetros(a, b) {
  const R = 6371000;
  const rad = (grados) => (grados * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Índice del candidato más cercano al usuario. Si no hay ubicación
// (o el usuario está fuera de Valdivia) elige al azar.
function elegirIndiceMasCercano(candidatos, ubicacion) {
  if (!ubicacion || !estaEnValdivia(ubicacion)) {
    return Math.floor(Math.random() * candidatos.length);
  }

  let mejorIndice = 0;
  let mejorDistancia = Infinity;
  candidatos.forEach((candidato, indice) => {
    const distancia = distanciaMetros(ubicacion, candidato.position);
    if (distancia < mejorDistancia) {
      mejorDistancia = distancia;
      mejorIndice = indice;
    }
  });
  return mejorIndice;
}

function formatearDistancia(metros) {
  return metros < 1000 ? `${Math.round(metros)} m` : `${(metros / 1000).toFixed(1)} km`;
}

function generarUuid() {
  const cryptoApi = window.crypto;
  if (typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hexadecimal = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  return [
    hexadecimal.slice(0, 8),
    hexadecimal.slice(8, 12),
    hexadecimal.slice(12, 16),
    hexadecimal.slice(16, 20),
    hexadecimal.slice(20),
  ].join("-");
}

function leerLotesPendientes() {
  const contenido = window.localStorage.getItem(CLAVE_LOG_PENDIENTE);
  if (!contenido) return [];

  try {
    const lotes = JSON.parse(contenido);
    if (Array.isArray(lotes)) return lotes;
  } catch {
    // cae al reinicio de abajo
  }

  // Una cola dañada bloquearía el log para siempre: se reinicia.
  console.error("La cola local del log estaba dañada; se reinició.");
  window.localStorage.removeItem(CLAVE_LOG_PENDIENTE);
  return [];
}

function guardarLotesPendientes(lotes) {
  window.localStorage.setItem(CLAVE_LOG_PENDIENTE, JSON.stringify(lotes));
}

export default function Home() {
  const [puntos, setPuntos] = useState([]);
  const [juegoIniciado, setJuegoIniciado] = useState(false);
  const [puntosDisponibles, setPuntosDisponibles] = useState([]);
  const [puntosDesbloqueados, setPuntosDesbloqueados] = useState([]);
  const [puntuacionTotal, setPuntuacionTotal] = useState(0);
  const [preguntasRespondidas, setPreguntasRespondidas] = useState([]);
  const [progresoCargado, setProgresoCargado] = useState(false);
  const [tourCompletado, setTourCompletado] = useState(false);
  const [esperandoPrimerPunto, setEsperandoPrimerPunto] = useState(false);
  const [esperaAgotada, setEsperaAgotada] = useState(false);
  const [ruta, setRuta] = useState(null); // { coordenadas, distancia, duracion, aproximada }
  const [mostrarRuta, setMostrarRuta] = useState(true);
  const [numeroPartida, setNumeroPartida] = useState(0);

  // Ubicación del usuario
  const [ubicacion, setUbicacion] = useState(null); 
  const [estadoUbicacion, setEstadoUbicacion] = useState("inactiva");
  const [solicitudCentrado, setSolicitudCentrado] = useState(0);

  const enviandoLog = useRef(false);
  const idsProcesados = useRef(new Set());
  const watchId = useRef(null);
  const ubicacionRegistrada = useRef(false);
  const ubicacionRef = useRef(null); // última ubicación conocida, siempre al día
  const ultimaRuta = useRef({ idObjetivo: null, origen: null, hora: 0 });
  const solicitudRuta = useRef(0);

  const enviarLotesPendientes = useCallback(async ({ incluirParciales = false, maxLotes = Infinity } = {}) => {
    if (incluirParciales) {
      try {
        const lotes = leerLotesPendientes().map((lote) => ({ ...lote, sealed: true }));
        guardarLotesPendientes(lotes);
      } catch (error) {
        console.error("No se pudieron preparar los lotes pendientes del log:", error);
        return;
      }
    }

    if (enviandoLog.current) return;
    enviandoLog.current = true;

    try {
      let enviados = 0;
      while (enviados < maxLotes) {
        const lote = leerLotesPendientes().find((pendiente) => pendiente.sealed);
        if (!lote) break;

        const response = await fetch("/api/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: lote.sessionId,
            batchId: lote.batchId,
            events: lote.events,
          }),
          keepalive: true,
        });

        let resultado = null;
        try {
          resultado = await response.json();
        } catch {
          // respuesta sin JSON (por ejemplo un 502 con HTML)
        }

        if (!response.ok) {
          const permanente = response.status >= 400
            && response.status < 500
            && response.status !== 408
            && response.status !== 429;

          if (permanente) {
            // Un lote que el servidor nunca aceptará no debe bloquear a los demás.
            console.error(
              `El servidor rechazó definitivamente el lote ${lote.batchId} (${response.status}); se descartó.`,
              resultado?.error,
            );
            guardarLotesPendientes(
              leerLotesPendientes().filter((pendiente) => pendiente.batchId !== lote.batchId),
            );
            continue;
          }

          throw new Error(
            resultado?.error || `El servidor no pudo procesar el lote del log (${response.status}).`,
          );
        }

        if (!resultado || resultado.batchId !== lote.batchId) {
          throw new Error("La confirmación del servidor no coincide con el lote enviado.");
        }

        guardarLotesPendientes(
          leerLotesPendientes().filter((pendiente) => pendiente.batchId !== lote.batchId),
        );
        enviados += 1;
      }
    } catch (error) {
      console.error(
        "No se pudieron enviar los lotes pendientes del log; se conservaron localmente:",
        error,
      );
    } finally {
      enviandoLog.current = false;
    }
  }, []);

  const registrarEvento = useCallback((action, details = {}) => {
    let sessionId;
    try {
      sessionId = window.sessionStorage.getItem("tour-valdivia-session");
      if (!sessionId) {
        sessionId = generarUuid();
        window.sessionStorage.setItem("tour-valdivia-session", sessionId);
      }
    } catch (error) {
      console.error("No se pudo preparar el evento del log:", error);
      return;
    }

    try {
      const lotes = leerLotesPendientes();
      let lote = [...lotes].reverse().find(
        (pendiente) => !pendiente.sealed
          && pendiente.sessionId === sessionId
          && pendiente.events.length < TAMANO_LOTE_LOG,
      );

      if (!lote) {
        lote = {
          batchId: generarUuid(),
          sessionId,
          events: [],
          sealed: false,
        };
        lotes.push(lote);
      }

      lote.events.push({
        id: generarUuid(),
        action,
        details,
        occurredAt: new Date().toISOString(),
      });
      if (lote.events.length >= TAMANO_LOTE_LOG) lote.sealed = true;
      guardarLotesPendientes(lotes);

      if (lote.sealed) void enviarLotesPendientes();
    } catch (error) {
      console.error("No se pudo guardar el evento del log localmente:", error);
    }
  }, [enviarLotesPendientes]);

  // ---------- Ubicación del usuario ----------

  const detenerUbicacion = useCallback(() => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
  }, []);

  const iniciarUbicacion = useCallback(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setEstadoUbicacion("no_disponible");
      return;
    }

    detenerUbicacion();
    setEstadoUbicacion("solicitando");

    watchId.current = navigator.geolocation.watchPosition(
      (posicion) => {
        const nuevaUbicacion = {
          lat: posicion.coords.latitude,
          lng: posicion.coords.longitude,
          precision: posicion.coords.accuracy,
        };
        ubicacionRef.current = nuevaUbicacion;
        setUbicacion(nuevaUbicacion);
        setEstadoUbicacion("activa");

        // Solo se registra que se activó, nunca las coordenadas del usuario.
        if (!ubicacionRegistrada.current) {
          ubicacionRegistrada.current = true;
          registrarEvento("ubicacion_activada");
        }
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          detenerUbicacion();
          setEstadoUbicacion("denegada");
          registrarEvento("ubicacion_denegada");
        } else {
          // Señal perdida o tiempo agotado: se sigue intentando.
          setEstadoUbicacion("error");
        }
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
  }, [detenerUbicacion, registrarEvento]);

  useEffect(() => detenerUbicacion, [detenerUbicacion]);

  const handleBotonUbicacion = () => {
    if (estadoUbicacion === "activa" && ubicacion) {
      if (estaEnValdivia(ubicacion)) setSolicitudCentrado((n) => n + 1);
      return;
    }
    iniciarUbicacion();
  };

  // ---------- Log y progreso ----------

  useEffect(() => {
    void enviarLotesPendientes({ incluirParciales: true });

    const alSalir = () => {
      void enviarLotesPendientes({ incluirParciales: true, maxLotes: 1 });
    };
    window.addEventListener("pagehide", alSalir);
    return () => window.removeEventListener("pagehide", alSalir);
  }, [enviarLotesPendientes]);

  useEffect(() => {
    let cancelado = false;

    Promise.resolve()
      .then(() => {
        const progresoGuardado = window.localStorage.getItem(CLAVE_PROGRESO);
        return progresoGuardado ? JSON.parse(progresoGuardado) : null;
      })
      .then((progreso) => {
        if (cancelado || !progreso) return;

        const idsValidos = Array.isArray(progreso.preguntasRespondidas)
          && progreso.preguntasRespondidas.every(
            (id) => typeof id === "string" || (typeof id === "number" && Number.isFinite(id)),
          );
        const puntajeValido = Number.isFinite(progreso.puntuacionTotal)
          && progreso.puntuacionTotal >= 0;

        if (!idsValidos || !puntajeValido) {
          throw new Error("El progreso guardado tiene un formato inválido.");
        }

        setPreguntasRespondidas(
          [...new Set(progreso.preguntasRespondidas.map(String).filter(Boolean))],
        );
        setPuntuacionTotal(progreso.puntuacionTotal);
      })
      .catch((error) => {
        console.error("No se pudo recuperar el progreso guardado:", error);
      })
      .finally(() => {
        if (!cancelado) setProgresoCargado(true);
      });

    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!progresoCargado) return;

    try {
      window.localStorage.setItem(
        CLAVE_PROGRESO,
        JSON.stringify({ preguntasRespondidas, puntuacionTotal }),
      );
    } catch (error) {
      console.error("No se pudo guardar el progreso de la partida:", error);
    }
  }, [preguntasRespondidas, progresoCargado, puntuacionTotal]);

  useEffect(() => {
    const controlador = new AbortController();

    fetch("/api/puntosInteres", { signal: controlador.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Error ${res.status} al pedir los puntos.`);
        return res.json();
      })
      .then((data) => {
        if (!Array.isArray(data)) return;

        const validos = data.flatMap((punto) => {
          const lat = Number(punto.coordX);
          const lng = Number(punto.coordY);

          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            return [];
          }

          return [{
            ...punto,
            id: punto.id,
            nombre: punto.nombre || punto.t || "Punto de interés",
            position: { lat, lng },
          }];
        });
        setPuntos(validos);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        console.error("Error cargando los puntos:", err);
      });

    return () => controlador.abort();
  }, []);

  // ---------- Juego ----------

  // ---------- Ruta hacia el punto pendiente ----------

  const puntoObjetivo = puntosDesbloqueados.find((p) => !p.respondido);

  useEffect(() => {
    if (!juegoIniciado || !ubicacion || !puntoObjetivo || !estaEnValdivia(ubicacion)) {
      setRuta(null);
      return;
    }

    // Se recalcula solo si cambió el destino, o si te moviste más de 40 m
    // y pasaron al menos 10 s desde la última consulta (para no saturar el servicio).
    const idObjetivo = String(puntoObjetivo.id);
    const anterior = ultimaRuta.current;
    const cambioObjetivo = anterior.idObjetivo !== idObjetivo;
    const metrosMovidos = anterior.origen
      ? distanciaMetros(anterior.origen, ubicacion)
      : Infinity;
    const msDesdeUltima = Date.now() - anterior.hora;

    if (!cambioObjetivo && (metrosMovidos < 40 || msDesdeUltima < 10000)) return;

    ultimaRuta.current = { idObjetivo, origen: ubicacion, hora: Date.now() };
    const numeroSolicitud = ++solicitudRuta.current;
    const origen = ubicacion;
    const destino = puntoObjetivo.position;

    const rectaDeRespaldo = () => ({
      coordenadas: [
        [origen.lat, origen.lng],
        [destino.lat, destino.lng],
      ],
      distancia: distanciaMetros(origen, destino),
      duracion: null,
      aproximada: true,
    });

    // El prefijo routed-foot es el que da rutas peatonales en este servidor
    const url = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/"
      + `${origen.lng},${origen.lat};${destino.lng},${destino.lat}`
      + "?overview=full&geometries=geojson";

    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`El servicio de rutas respondió ${res.status}.`);
        return res.json();
      })
      .then((data) => {
        const camino = data.routes?.[0];
        if (data.code !== "Ok" || !camino) throw new Error("No se encontró una ruta.");
        return {
          coordenadas: camino.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
          distancia: camino.distance,
          duracion: camino.duration,
          aproximada: false,
        };
      })
      .catch((error) => {
        console.error("No se pudo calcular la ruta a pie; se usa línea recta:", error);
        return rectaDeRespaldo();
      })
      .then((nueva) => {
        // Se ignora la respuesta si ya hay una consulta más reciente
        if (numeroSolicitud === solicitudRuta.current) setRuta(nueva);
      });
  }, [juegoIniciado, ubicacion, puntoObjetivo]);

  // Tiempo máximo de espera de la primera señal de ubicación
  useEffect(() => {
    if (!esperandoPrimerPunto) return;
    const temporizador = setTimeout(() => setEsperaAgotada(true), 15000);
    return () => clearTimeout(temporizador);
  }, [esperandoPrimerPunto]);

  // Asigna el primer punto: el más cercano si hay ubicación; al azar si el
  // permiso se denegó, el dispositivo no la soporta o se agotó la espera.
  useEffect(() => {
    if (!esperandoPrimerPunto) return;

    const sinUbicacionPosible = estadoUbicacion === "denegada" || estadoUbicacion === "no_disponible";
    if (!ubicacion && !sinUbicacionPosible && !esperaAgotada) return;

    if (puntosDisponibles.length > 0) {
      const indice = elegirIndiceMasCercano(puntosDisponibles, ubicacionRef.current);
      const primerPunto = puntosDisponibles[indice];

      setPuntosDesbloqueados((prev) => [...prev, primerPunto]);
      setPuntosDisponibles(
        puntosDisponibles.filter((p) => String(p.id) !== String(primerPunto.id)),
      );
      registrarEvento("primer_punto_asignado", {
        puntoId: primerPunto.id,
        porCercania: Boolean(ubicacionRef.current),
      });
    }

    setEsperandoPrimerPunto(false);
  }, [
    esperandoPrimerPunto,
    esperaAgotada,
    ubicacion,
    estadoUbicacion,
    puntosDisponibles,
    registrarEvento,
  ]);

  const handleIniciarJuego = (nuevaPartida = false) => {
    if (puntos.length === 0 || !progresoCargado) return;

    if(nuevaPartida) {
      setNumeroPartida((n) => n + 1);
    }
    const preguntasPrevias = nuevaPartida ? [] : preguntasRespondidas;
    const idsRespondidas = new Set(preguntasPrevias);
    idsProcesados.current = new Set(preguntasPrevias);

    const respondidos = puntos
      .filter((punto) => idsRespondidas.has(String(punto.id)))
      .map((punto) => ({ ...punto, respondido: true }));
    const disponibles = puntos.filter((punto) => !idsRespondidas.has(String(punto.id)));
    const desbloqueados = [...respondidos];

    // Si todavía no hay ubicación, el primer punto se asigna cuando llegue
    // la primera señal (ver el efecto de arriba).
    const debeEsperar = disponibles.length > 0 && !ubicacionRef.current;

    if (disponibles.length > 0 && !debeEsperar) {
      const indice = elegirIndiceMasCercano(disponibles, ubicacionRef.current);
      desbloqueados.push(disponibles[indice]);
      disponibles.splice(indice, 1);
    }

    setEsperaAgotada(false);
    setEsperandoPrimerPunto(debeEsperar);
    setPuntosDesbloqueados(desbloqueados);
    setPuntosDisponibles(disponibles);
    setTourCompletado(disponibles.length === 0 && desbloqueados.every((p) => p.respondido));
    setJuegoIniciado(true);

    // Se pide al pulsar el botón (gesto del usuario), que es cuando los navegadores lo permiten bien.
    iniciarUbicacion();

    registrarEvento(nuevaPartida ? "nueva_partida_iniciada" : "juego_iniciado", {
      puntoId: desbloqueados.find((punto) => !punto.respondido)?.id ?? null,
      progresoRecuperado: !nuevaPartida && preguntasPrevias.length > 0,
    });
  };

  const handleNuevaPartida = () => {
    if (puntos.length === 0 || !progresoCargado) return;

    try {
      window.localStorage.removeItem(CLAVE_PROGRESO);
    } catch (error) {
      console.error("No se pudo borrar el progreso de la partida:", error);
      return;
    }

    setPreguntasRespondidas([]);
    setPuntuacionTotal(0);
    handleIniciarJuego(true);
  };

  const desbloquearSiguientePunto = (puntoId, puntajeGanado = 10) => {
    const id = String(puntoId);

    // Evita sumar dos veces el mismo punto (doble disparo o punto ya respondido)
    if (idsProcesados.current.has(id)) return;
    idsProcesados.current.add(id);

    const puntosNum = Number(puntajeGanado) || 10;

    setPuntuacionTotal((prev) => Number(prev) + puntosNum);
    setPreguntasRespondidas((prev) => (prev.includes(id) ? prev : [...prev, id]));
    registrarEvento("respuesta_correcta", { puntoId, puntosGanados: puntosNum });

    setPuntosDesbloqueados((prev) =>
      prev.map((p) => (String(p.id) === id ? { ...p, respondido: true } : p)),
    );

    if (puntosDisponibles.length > 0) {
      const puntoRespondido = puntosDesbloqueados.find((p) => String(p.id) === id);
      const indice = elegirIndiceMasCercano(puntosDisponibles, puntoRespondido.position);
      const siguientePunto = puntosDisponibles[indice];

      setPuntosDesbloqueados((prev) => [...prev, siguientePunto]);
      setPuntosDisponibles(
        puntosDisponibles.filter((p) => String(p.id) !== String(siguientePunto.id)),
      );
    } else {
      setTourCompletado(true);
    }
  };

  const hayPartidaGuardada = preguntasRespondidas.length > 0 || puntuacionTotal > 0;

  const fueraDeValdivia = estadoUbicacion === "activa" && ubicacion && !estaEnValdivia(ubicacion);

  const textoUbicacion = {
    solicitando: "Buscando tu ubicación…",
    activa: fueraDeValdivia ? "Estás fuera de la zona del tour" : "",
    denegada: "Ubicación bloqueada. Actívala en los permisos del navegador.",
    no_disponible: "Tu dispositivo no permite usar la ubicación.",
    error: "No se pudo obtener tu ubicación. Reintentando…",
    inactiva: "",
  }[estadoUbicacion];

  const etiquetaBoton = estadoUbicacion === "activa" ? "Centrar en mi ubicación" : "Activar mi ubicación";

  return (
    <main className={styles.page}>
      <div className={styles.mapBackground} aria-hidden={!juegoIniciado}>
        <MapaDinamico
          key = {numeroPartida}
          marcadores={juegoIniciado ? puntosDesbloqueados : []}
          zoomHabilitado={juegoIniciado}
          ubicacionUsuario={juegoIniciado ? ubicacion : null}
          solicitudCentrado={solicitudCentrado}
          ruta={mostrarRuta && ruta ? ruta.coordenadas : null}
          rutaAproximada={ruta?.aproximada ?? false}
          onEvento={registrarEvento}
          onRespuestaCorrecta={desbloquearSiguientePunto}
        />
      </div>

      {juegoIniciado && !tourCompletado && (
        <div style={{
          position: "absolute",
          top: "20px",
          right: "20px",
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: "8px",
          maxWidth: "260px",
          fontFamily: "sans-serif",
          fontSize: "14px",
        }}>
          <div style={{
            background: "white",
            padding: "10px 15px",
            borderRadius: "8px",
            boxShadow: "0 2px 10px rgba(0,0,0,0.1)",
            fontWeight: "bold",
          }}>
            Puntaje: {puntuacionTotal} | Descubiertos: {puntosDesbloqueados.length} / {puntos.length}
          </div>

          <button
            type="button"
            onClick={handleBotonUbicacion}
            disabled={estadoUbicacion === "solicitando" || estadoUbicacion === "no_disponible"}
            style={{
              background: "#1a73e8",
              color: "white",
              border: "none",
              borderRadius: "8px",
              padding: "10px 15px",
              fontWeight: "bold",
              cursor: "pointer",
              boxShadow: "0 2px 10px rgba(0,0,0,0.15)",
              opacity: estadoUbicacion === "solicitando" || estadoUbicacion === "no_disponible" ? 0.6 : 1,
            }}
          >
            {etiquetaBoton}
          </button>

          {textoUbicacion && (
            <div role="status" style={{
              background: "white",
              padding: "6px 10px",
              borderRadius: "8px",
              boxShadow: "0 2px 10px rgba(0,0,0,0.1)",
              fontSize: "12px",
              textAlign: "right",
            }}>
              {textoUbicacion}
            </div>
          )}

          {ruta && (
            <div style={{
              background: "white",
              padding: "6px 10px",
              borderRadius: "8px",
              boxShadow: "0 2px 10px rgba(0,0,0,0.1)",
              fontSize: "12px",
              textAlign: "right",
            }}>
              <div role="status">
                {ruta.aproximada ? "En línea recta: " : "A pie: "}
                <strong>{formatearDistancia(ruta.distancia)}</strong>
                {ruta.duracion ? ` · ${Math.max(1, Math.round(ruta.duracion / 60))} min` : ""}
              </div>
              <button
                type="button"
                onClick={() => setMostrarRuta((visible) => !visible)}
                style={{
                  marginTop: "4px",
                  background: "none",
                  border: "none",
                  color: "#1a73e8",
                  cursor: "pointer",
                  padding: 0,
                  fontSize: "12px",
                  textDecoration: "underline",
                }}
              >
                {mostrarRuta ? "Ocultar ruta" : "Mostrar ruta"}
              </button>
            </div>
          )}

          {esperandoPrimerPunto && (
            <div role="status" style={{
              background: "white",
              padding: "6px 10px",
              borderRadius: "8px",
              boxShadow: "0 2px 10px rgba(0,0,0,0.1)",
              fontSize: "12px",
              textAlign: "right",
            }}>
              Buscando el punto más cercano a ti…
            </div>
          )}

        </div>
      )}

      {tourCompletado && (
        <section
          className={styles.victoryOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="victory-title"
        >
          <div className={styles.confetti} aria-hidden="true">
            {Array.from({ length: 48 }, (_, index) => (
              <span
                className={styles.confettiPiece}
                key={index}
                style={{
                  "--confetti-left": `${(index * 37) % 100}%`,
                  "--confetti-delay": `${-((index * 13) % 45) / 10}s`,
                  "--confetti-drift": `${((index * 19) % 180) - 90}px`,
                  "--confetti-rotation": `${(index * 47) % 360}deg`,
                  "--confetti-duration": `${3 + (index % 5) * 0.45}s`,
                  "--confetti-color": COLORES_CONFETI[index % COLORES_CONFETI.length],
                  "--confetti-width": `${7 + (index % 4) * 2}px`,
                  "--confetti-height": `${10 + (index % 3) * 3}px`,
                  "--confetti-radius": index % 3 === 0 ? "50%" : "2px",
                }}
              />
            ))}
          </div>

          <div className={styles.victoryCard}>
            <div className={styles.trophy} aria-hidden="true">★</div>
            <p className={styles.eyebrow}>¡Misión cumplida!</p>
            <h1 className={styles.victoryTitle} id="victory-title">
              ¡Completaste el tour!
            </h1>
            <p className={styles.victoryDescription}>
              Descubriste todos los puntos de interés de Valdivia.
            </p>
            <div className={styles.finalScore}>
              <span>Puntaje conseguido</span>
              <strong>{puntuacionTotal}</strong>
              <span>puntos</span>
            </div>
            <button
              className={`${styles.startButton} ${styles.victoryButton}`}
              onClick={handleNuevaPartida}
              disabled={puntos.length === 0 || !progresoCargado}
              autoFocus
            >
              Iniciar una nueva partida
              <span aria-hidden="true">↻</span>
            </button>
          </div>
        </section>
      )}

      {!juegoIniciado && (
        <section className={styles.welcome} aria-labelledby="welcome-title">
          <div className={styles.welcomeCard}>
            <p className={styles.eyebrow}>Una aventura por descubrir</p>
            <h1 id="welcome-title">Tour por Valdivia</h1>
            <p className={styles.description}>
              Recorre la ciudad, explora sus lugares de interés y descubre las
              historias que hacen de Valdivia un lugar único.
            </p>
            <div className={styles.actions}>
              <button
                className={styles.startButton}
                onClick={() => handleIniciarJuego()}
                disabled={puntos.length === 0 || !progresoCargado}
              >
                {hayPartidaGuardada ? "Continuar partida" : "Iniciar juego"}
                <span aria-hidden="true">→</span>
              </button>
              {hayPartidaGuardada && (
                <button
                  className={`${styles.startButton} ${styles.newGameButton}`}
                  onClick={handleNuevaPartida}
                  disabled={puntos.length === 0 || !progresoCargado}
                >
                  Nueva partida
                  <span aria-hidden="true">↻</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}