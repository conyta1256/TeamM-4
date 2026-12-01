## El proyecto
La pagina se creó con el proposito de facilitar el aprendizaje y turismo de diferentes estructuras emblematicas de la ciudad de Valdivia a traves de un juego tipo Quiz dirigido especialmente a turistas que esten interesados en aprender datos historicos y/o conocer nuevas rutas de turismo para futuros viajes.

## Como se juega

(implementado)
(*a implementar*)

Al abrir la pagina se presenta la pantalla principal con el titulo y dos o 3 botones dependiendo si a jugado antes, *el botón con una interrogante abre una pestaña guia para aprender a jugar* , el botón verde de en medio es para comenzar partida. En caso de que si ha jugado antes se volverá un botón para continuar la partida pasada y aparece un botón blanco debajo de este con la opción de crear una partida nueva.

Al iniciar la partida *el juego hace zoom a un punto de interés* el cual será aleatorio que si se presiona abre un popup con una pregunta relacionada con el lugar. Hay 3 respuestas posible de las cuales una es correcta abriendo dos casos posibles:

  1.- Al presionar la respuesta correcta el punto de interés se volverá verde,*te mostrará informcación pertinente al lugar y que guarda relación con la pregunta*, te dará su puntaje correspondiente en función de su dificultad y *el juego te llevará al siguiente punto debloqueado para continuar el juego*.

  2.- Al presionar la respuesta incorrecta *el punto de interés se cerrará temporalmente*, te mostrará informcación pertinente al lugar y que guarda relación con la pregunta y *el juego te llevará a un punto nuevo para continuar*

*Acabado todos los puntos se abre una pestaña mostrando su puntaje conseguido según la cantidad de respuestas correctas y si ha fallado en alguna.*

## Antes de comenzar

  ## Es necesario tener instalado:
  .
  .
  .
  .
  ## Configurar el spreedsheat
  .
  .
  .
  ## Almacenamiento del log en Neon

  La aplicación acumula los eventos en `localStorage` y envía un lote al servidor cada 20 acciones. Los lotes incompletos se envían al salir de la página o al volver a abrirla. Si Neon no confirma el guardado, la cola permanece en el navegador para reintentarla; cada lote tiene un ID único para que esos reintentos no dupliquen datos.

  Se puede Configurar en `DATABASE_URL` en `.env.local` con la cadena de conexión de Neon. La variable solo se usa en la API del servidor.

  Crea la tabla que usa la API en Neon:

  ```sql
  CREATE TABLE public.log_batches (
    session_id text NOT NULL,
    batch_id uuid PRIMARY KEY,
    events jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  ```

  La ruta `app/api/log/route.js` acepta hasta 20 eventos por lote. Su endpoint `GET /api/log` devuelve los eventos almacenados en formato individual.

## Estructura y arquitectura del codigo
.
.
.
## problemas prendientes
Es necesario mejorar las facilidades visuales del juego tales como el zoom, la apertura de los popup, etc... Hacer el juego mas dinamico.

Implementar el sistema de rutas en base al GPS

Configurar la pagina para que sea jugable tambien en dispositivos celulares

Depurar el codigo, documentarlo correctamente

Definir y comenzar plan de pruebas donde se verificaran posibles errores (debug)

Testeo de usuarios externos al proyecto y obtener retroalimentación