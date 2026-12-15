# Extensión de Chrome: avance de Udemy

Trae a Lincoyán el temario y tu avance de un curso de Udemy con el botón **Actualizar desde Udemy** (Estudio → Biblioteca).

Udemy no tiene una API para que un alumno lea su propio avance, y su API interna solo responde con tu sesión iniciada. Esta extensión
usa la sesión que ya tienes en Chrome: no guarda tu contraseña ni se salta ninguna verificación.

## Instalar (una vez, en Chrome o Edge del computador)

1. Abre `chrome://extensions` y activa **Modo de desarrollador**.
2. **Cargar descomprimida** → elige esta carpeta (`tools/udemy`).
3. Recarga Lincoyán.

Chrome en Android no acepta extensiones: en el teléfono, el botón solo abre el curso en Udemy.

## Usar

1. En Estudio → Biblioteca, agrega o edita el curso y pega su link de Udemy (`https://www.udemy.com/course/<nombre>/`).
   Al agregar un curso nuevo con link, basta el título: el temario llega con la primera actualización.
2. Toca **Actualizar desde Udemy**. La extensión abre el curso en una pestaña de fondo, lee el temario y lo que marcaste como completo,
   cierra la pestaña y la app actualiza el curso.
3. Si Udemy pide iniciar sesión o una verificación, la pestaña queda abierta: complétala y vuelve a tocar el botón.

## Qué guarda en el curso (`lib.books`)

- `udemy`: el link del curso.
- `unit: "lecciones"`, `total` y `secs: [{t, n, min, done}]`: cada sección con sus lecciones (clases, cuestionarios y prácticas),
  minutos estimados por Udemy y las que completaste.
- `current`: lecciones completas. Si subió y el curso ya estaba en lecciones, la diferencia queda registrada hoy como avance (sin minutos).
- `udemySync` (cuándo se leyó) y `udemyNext` (`{t, sec}`: la siguiente lección por hacer y su sección).

## Cómo funciona

- `app.js` corre en las páginas de Lincoyán (`tracker.` y `jere.yerkolincoyan.cl`, `localhost`): marca `<html data-lincoyan-udemy>`
  para que la app sepa que está instalada y lleva los pedidos (`window.postMessage`) al service worker.
- `background.js` solo atiende pedidos de esas páginas y solo abre links `*.udemy.com/course/…`. En la pestaña del curso ejecuta
  `readUdemy()`, que consulta como la web de Udemy:
  - `/api-2.0/courses/<slug>/` (o la página, o `/users/me/subscribed-courses/`) para el id del curso;
  - `/api-2.0/courses/<id>/subscriber-curriculum-items/` para el temario y la duración (`asset.time_estimation`);
  - `/api-2.0/users/me/subscribed-courses/<id>/progress/` para `completed_lecture_ids`, `completed_quiz_ids` y `completed_assignment_ids`;
    si no responde, usa `completion_ratio` (solo el porcentaje, marcado como aproximado).

Es la API interna de Udemy: puede cambiar sin aviso. Si deja de funcionar, el error aparece en el aviso de la app y en la consola
del service worker (`chrome://extensions` → la extensión → "service worker").

Después de cambiar un archivo, toca el botón de recargar de la extensión en `chrome://extensions`.
