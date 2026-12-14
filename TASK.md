# Tareas y Roadmap — Cerquica

Lista viva de tareas pendientes, en curso y completadas del proyecto.

---

## Próximas tareas (Backlog)

- [ ] **Soporte multi-marco en la app del emisor (`/enviar`)**
  - Permitir gestionar varios marcos independientes desde un mismo emisor (por ejemplo: un marco para tu familia, otro para tu pareja, otro para amigos).
  - Al subir una foto, vídeo o nota, poder elegir a qué marco (o varios marcos a la vez) se envía el recuerdo.
  - Cada marco tendrá su propia configuración aislada: nombre/etiqueta de destinatario, lista de personas, carta de estreno, cuenta atrás, horario nocturno, galería, globo terráqueo, código de emparejamiento y versión de sincronización (`sync/<frameId>/version.json`).
  - Requiere migración de base de datos (`frames` table + `frame_id` en `memories`, `reactions`, `frame_settings`), selector de marco activo en `/enviar` y cookie de marco vinculada al `frame_id`.

- [ ] **Exportación / archivo de recuerdos (respaldo local)**
  - Botón en `/enviar` para descargar un paquete o listar los vídeos más pesados y liberar espacio en Cloudflare R2 si algún día se acerca al límite gratuito de 10 GB.

- [ ] **Montaje físico definitivo en la tablet Lenovo Tab M10 (3ª Gen)**
  - Activar *Protección de batería* (40 % – 60 %) en ajustes de Lenovo.
  - Configurar Fully Kiosk Browser apuntando a `/marco` en pantalla completa, arranque automático y pantalla siempre encendida.
  - Emparejar mediante enlace mágico y verificar modo offline + modo noche.

---

## Completadas

- [x] **MVP completo de Cerquica (`/marco` y `/enviar`)** — sobre de estreno, buzón acumulativo de regalos FIFO, modo cuadro limpio con pie en esquina inferior derecha, menú con gesto *swipe up*, galería por meses, globo terráqueo 3D offline, modo noche y soporte PWA offline.
- [x] **Auditoría de seguridad y despliegue en producción** — Cloudflare R2 100 % privado con proxy autenticado `/api/media/[...key]`, rate limiting por IP, CSP y cabeceras de seguridad, despliegue en Vercel + Neon Postgres + R2.
- [x] **Despertar temporal de 15 minutos desde Modo Noche** — botón *«Despertar 15 min»* al tocar la pantalla dormida con resincronización inmediata y vuelta automática a descanso.
- [x] **Resúmenes automáticos en la galería** — generación automática de películas por viajes/ciudades y por meses con reproductor a pantalla completa (`ReproductorResumen`).
- [x] **Notificaciones personalizadas y corazones en el punto del toque** — título `{persona} te extraña ❤️`, corazones en fotos sin notificación push y apareciendo exactamente donde se pulsa.
- [x] **Modal superpuesto de edición de recuerdos** — ventana emergente con vista previa de la publicación para editar texto, ubicación y fecha.
- [x] **Fecha del recuerdo junto a la ubicación** — fecha de hoy por defecto, editable al subir y al editar, visible junto a la ubicación en el marco y en los regalos.
- [x] **Nueva paleta de alto contraste en el globo terráqueo** — océano azul marino, continentes verde salvia oscuro y etiquetas de ciudades sobre cápsulas oscuras legibles desde lejos.
- [x] **Mejoras de UX en `/enviar` y Modo Reposo nocturno** — eliminado el scroll horizontal en móvil, tope de 3 abrazos recibidos, historial compacto de 3 recuerdos + modal «Ver más» con buscador por texto/ubicación/fecha, y modo noche siempre visible en modo reposo con reloj tenue y botón de despertar 15 min.
