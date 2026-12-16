"use client";

import { MapContainer, TileLayer, Marker, Popup, Circle, Polyline, useMap } from "react-leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import L, { Map, map } from "leaflet";

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

const ICONO_PREGUNTA = L.divIcon({
  className: "question-marker",
  html: "?",
  iconSize: [36, 44],
  iconAnchor: [18, 44],
  popupAnchor: [0, -40],
});

const ICONO_CORRECTO = L.divIcon({
  className: "question-marker correcto",
  html: "✓",
  iconSize: [36, 44],
  iconAnchor: [18, 44],
  popupAnchor: [0, -40],
});

const ICONO_INCORRECTO = L.divIcon({
  className: "question-marker incorrecto",
  html: "✕",
  iconSize: [36, 44],
  iconAnchor: [18, 44],
  popupAnchor: [0, -40],
});

// Punto azul con borde blanco, como en las apps de mapas
const ICONO_USUARIO = L.divIcon({
  className: "marcador-usuario",
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 2px rgba(26,115,232,0.35),0 1px 4px rgba(0,0,0,0.4)"></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

const VALDIVIA_CENTER = [-39.8142, -73.2459];
const VALDIVIA_BOUNDS = [
  [-39.95, -73.45],
  [-39.68, -73.04],
];

function dentroDeLimites({ lat, lng }) {
  return (
    lat >= VALDIVIA_BOUNDS[0][0]
    && lat <= VALDIVIA_BOUNDS[1][0]
    && lng >= VALDIVIA_BOUNDS[0][1]
    && lng <= VALDIVIA_BOUNDS[1][1]
  );
}

function mezclar(lista) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function ControlarZoom({ habilitado }) {
  const map = useMap();
  const controlZoomRef = useRef(null);

  useEffect(() => {
    const interacciones = [
      map.scrollWheelZoom,
      map.doubleClickZoom,
      map.touchZoom,
      map.boxZoom,
      map.keyboard,
    ];

    interacciones.forEach((interaccion) => {
      if (habilitado) {
        interaccion.enable();
      } else {
        interaccion.disable();
      }
    });

    if (habilitado && !controlZoomRef.current) {
      controlZoomRef.current = L.control.zoom();
      controlZoomRef.current.addTo(map);
    } else if (!habilitado && controlZoomRef.current) {
      map.removeControl(controlZoomRef.current);
      controlZoomRef.current = null;
    }

    return () => {
      if (controlZoomRef.current) {
        try {
          map.removeControl(controlZoomRef.current);
        } catch (e) {}
        controlZoomRef.current = null;
      }
    };
  }, [habilitado, map]);

  return null;
}

function RegistrarInteracciones({ onEvento }) {
  const map = useMap();

  useEffect(() => {
    const registrarZoom = () => {
      onEvento("mapa_zoom_cambiado", { zoom: map.getZoom() });
    };
    const registrarDesplazamiento = () => {
      const centro = map.getCenter();
      onEvento("mapa_desplazado", { lat: centro.lat, lng: centro.lng });
    };

    map.on("zoomend", registrarZoom);
    map.on("dragend", registrarDesplazamiento);

    return () => {
      map.off("zoomend", registrarZoom);
      map.off("dragend", registrarDesplazamiento);
    };
  }, [map, onEvento]);

  return null;
}

function AutoPanPopup() {
  const map = useMap();

  useEffect(() => {
    const handlePopupOpen = (e) => {
      const marker = e.popup._source;
      if (marker) {
        const latLng = marker.getLatLng();

        // Desplaza ligeramente el centro para que el popup (que abre hacia arriba) tenga espacio.
        map.setView([latLng.lat + 0.003, latLng.lng], map.getZoom(), {
          animate: true,
          duration: 0.3,
        });
      }
    };

    map.on("popupopen", handlePopupOpen);
    return () => {
      map.off("popupopen", handlePopupOpen);
    };
  }, [map]);

  return null;
}

// Mueve el mapa a la ubicación del usuario cuando cambia `solicitud`
function CentrarEnUsuario({ ubicacion, solicitud }) {
  const map = useMap();
  const ultimaSolicitud = useRef(solicitud);

  useEffect(() => {
    if (solicitud === ultimaSolicitud.current) return;
    ultimaSolicitud.current = solicitud;

    if (!ubicacion || !dentroDeLimites(ubicacion)) return;

    map.flyTo([ubicacion.lat, ubicacion.lng], Math.max(map.getZoom(), 16), {
      duration: 0.8,
    });
  }, [solicitud, ubicacion, map]);

  return null;
}

function ZoomAlNuevoPunto({ marcadores }) {
  const map = useMap();
  const puntosAnteriores = useRef(new Set());
  useEffect(() => {
    const puntosActuales = new Set(
      marcadores.map((punto) => punto.id)
    );
    const puntoNuevo = marcadores.find(
      (punto) => !puntosAnteriores.current.has(punto.id)
    );
    puntosAnteriores.current = puntosActuales;
    if (puntoNuevo && dentroDeLimites(puntoNuevo.position)) {
      map.flyTo(
        [
          puntoNuevo.position.lat,
          puntoNuevo.position.lng
        ],
        17,
        {
          animate: true,
          duration: 1.5
        }
      );
    }
  }, [marcadores, map]);
  return null;
}

// Las opciones se mezclan una sola vez por punto, no en cada render
function OpcionesRespuesta({ punto, onElegir }) {
  const opciones = useMemo(
    () => mezclar(
      [punto.respuesta1, punto.respuesta2 ?? punto.repsuesta2, punto.respuesta3].filter(Boolean),
    ),
    [punto.respuesta1, punto.respuesta2, punto.repsuesta2, punto.respuesta3],
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px" }}>
      <p style={{ margin: 0, fontSize: "12px", fontWeight: "bold" }}>Selecciona una respuesta:</p>
      {opciones.map((opcion) => (
        <button
          key={opcion}
          onClick={() => onElegir(punto, opcion)}
          style={{
            padding: "6px 10px",
            background: "#f0f0f0",
            border: "1px solid #ccc",
            borderRadius: "4px",
            cursor: "pointer",
            textAlign: "left",
            fontSize: "13px",
          }}
        >
          {opcion}
        </button>
      ))}
    </div>
  );
}

function PopupConScroll({ children }) {
  const map = useMap();
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);

    const bloquearMapa = () => {
      map.dragging.disable();
      map.touchZoom.disable();
    };
    const liberarMapa = () => {
      map.dragging.enable();
      map.touchZoom.enable();
    };

    el.addEventListener("pointerdown", bloquearMapa);
    el.addEventListener("touchstart", bloquearMapa, { passive: true });
    window.addEventListener("pointerup", liberarMapa);
    window.addEventListener("pointercancel", liberarMapa);
    window.addEventListener("touchend", liberarMapa);
    window.addEventListener("touchcancel", liberarMapa);

    return () => {
      el.removeEventListener("pointerdown", bloquearMapa);
      el.removeEventListener("touchstart", bloquearMapa);
      window.removeEventListener("pointerup", liberarMapa);
      window.removeEventListener("pointercancel", liberarMapa);
      window.removeEventListener("touchend", liberarMapa);
      window.removeEventListener("touchcancel", liberarMapa);
      liberarMapa();
    };
  }, [map]);

  return (
    <div
      ref={ref}
      style={{
        maxHeight: "40vh",
        overflowY: "auto",
        touchAction: "pan-y",
        overscrollBehavior: "contain",
        WebkitOverflowScrolling: "touch",
        paddingRight: "6px",
      }}
    >
      {children}
    </div>
  );
}

export default function Mapa({
  marcadores = [],
  zoomHabilitado = false,
  ubicacionUsuario = null,
  solicitudCentrado = 0,
  ruta = null,
  rutaAproximada = false,
  onEvento = () => {},
  onRespuestaCorrecta = () => {},
}) {
  const [mensajesFeedback, setMensajesFeedback] = useState({});
  const [estadosPuntos, setEstadosPuntos] = useState({});
  const temporizadores = useRef([]);

  useEffect(() => {
    const pendientes = temporizadores.current;
    return () => pendientes.forEach(clearTimeout);
  }, []);

  const manejarRespuesta = (punto, opcionSeleccionada) => {
    // Un punto ya acertado no puede volver a puntuar
    if (punto.respondido || estadosPuntos[punto.id] === "correcto") return;

    const esCorrecta = opcionSeleccionada === punto.respuesta3;

    if (esCorrecta) {
      setEstadosPuntos((prev) => ({ ...prev, [punto.id]: "correcto" }));
      setMensajesFeedback((prev) => ({
        ...prev,
        [punto.id]: { texto: "¡Correcto! Nuevo punto desbloqueado.", esError: false },
      }));

      temporizadores.current.push(
        setTimeout(() => {
          onRespuestaCorrecta(punto.id, punto.puntaje || 10);
        }, 1000),

      );
    } else {
      setEstadosPuntos((prev) => ({ ...prev, [punto.id]: "incorrecto" }));
      setMensajesFeedback((prev) => ({
        ...prev,
        [punto.id]: { texto: "Incorrecto, prueba otra vez.", esError: true },
      }));
    }
  };

  const mostrarUsuario = ubicacionUsuario && dentroDeLimites(ubicacionUsuario);

  return (
    <MapContainer
      center={VALDIVIA_CENTER}
      zoom={13}
      minZoom={12}
      maxZoom={18}
      maxBounds={VALDIVIA_BOUNDS}
      maxBoundsViscosity={1}
      zoomControl={false}
      style={{ height: "100%", width: "100%" }}
    >
      <ControlarZoom habilitado={zoomHabilitado} />
      <RegistrarInteracciones onEvento={onEvento} />
      <AutoPanPopup />
      <CentrarEnUsuario ubicacion={ubicacionUsuario} solicitud={solicitudCentrado} />
      <ZoomAlNuevoPunto marcadores={marcadores} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> | Rutas: <a href="https://routing.openstreetmap.de/about.html">OSRM / FOSSGIS</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {ruta && ruta.length > 1 && (
        <Polyline
          positions={ruta}
          interactive={false}
          pathOptions={{
            color: "#1a73e8",
            weight: 5,
            opacity: 0.8,
            // Línea punteada cuando es una recta aproximada y no una ruta real
            dashArray: rutaAproximada ? "8 10" : undefined,
          }}
        />
      )}

      {mostrarUsuario && (
        <>
          <Circle
            center={[ubicacionUsuario.lat, ubicacionUsuario.lng]}
            radius={ubicacionUsuario.precision || 0}
            interactive={false}
            pathOptions={{
              color: "#1a73e8",
              weight: 1,
              fillColor: "#1a73e8",
              fillOpacity: 0.12,
            }}
          />
          <Marker
            position={[ubicacionUsuario.lat, ubicacionUsuario.lng]}
            icon={ICONO_USUARIO}
            interactive={false}
            keyboard={false}
            zIndexOffset={1000}
          />
        </>
      )}

      {marcadores
        .filter(({ position }) => dentroDeLimites(position))
        .map((punto) => {
          const feedback = mensajesFeedback[punto.id];
          const estado = estadosPuntos[punto.id];
          const yaRespondido = punto.respondido || estado === "correcto";
          

          let iconoActual = ICONO_PREGUNTA;
          if (yaRespondido) {
            iconoActual = ICONO_CORRECTO;
          } else if (estado === "incorrecto") {
            iconoActual = ICONO_INCORRECTO;
          }

          return (
            <Marker
              key={punto.id}
              position={punto.position}
              icon={iconoActual}
              title={punto.nombre}
              eventHandlers={{
                click: () => onEvento("marcador_seleccionado", {
                  puntoId: punto.id,
                  nombre: punto.nombre,
                  lat: punto.position.lat,
                  lng: punto.position.lng,
                }),
              }}
            >
              <Popup autoPan={true} autoPanPadding={[50, 50]}>
                <PopupConScroll>
                {punto.fecha && <p><strong>Fecha:</strong> {punto.fecha}</p>}
                {punto.info && <p>{punto.info}</p>}
                {punto.pregunta && <p><strong>Pregunta:</strong> {punto.pregunta}</p>}

                {!yaRespondido && (
                  <OpcionesRespuesta punto={punto} onElegir={manejarRespuesta} />
                )}

                {feedback && (
                  <p style={{
                    marginTop: "8px",
                    fontWeight: "bold",
                    color: feedback.esError ? "red" : "green",
                    fontSize: "13px",
                  }}>
                    {feedback.texto}
                  </p>
                )}

                {yaRespondido && (
                  <p style={{ color: "green", fontWeight: "bold", marginTop: "8px" }}>
                    ¡Pregunta respondida con éxito!
                  </p>
                )}

                {punto.puntaje != null && (
                  <p style={{ marginTop: "8px" }}><strong>Puntaje:</strong> {punto.puntaje}</p>
                )}
                </PopupConScroll>
              </Popup>
            </Marker>
          );
        })}
    </MapContainer>
  );
}