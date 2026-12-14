# DESIGN.md — Sistema de Diseño e Identidad Visual de Cerquica

> **Para agentes de IA y colaboradores:** lee este documento antes de crear o modificar cualquier pantalla, componente, icono o estilo en Cerquica. Aquí se recogen las decisiones de marca, tokens visuales, patrones de interacción y reglas de accesibilidad aprobadas para el proyecto.

---

## 1. Filosofía y Dirección Estética: *«Postal Cálida & Marco Vivo»*

**Cerquica** es un marco digital conectado que vive en el salón de casa y recibe en tiempo real fotos, vídeos y notas desde el Erasmus (+3.000 km) para sentirse *«cada día un poquito más cerquica»*.

La estética no debe parecer una app tecnológica fría ni un dashboard SaaS. Combina **dos materiales físicos y emocionales**:

1. **Lienzo de galería en nogal / espresso oscuro (`#161211`):** envuelve las fotografías como un cuadro real iluminado en el salón, evitando el negro puro (`#000`) y los grises azulados fríos.
2. **Papel postal de algodón (`#fbf6ee`):** reservado para cartas, notas de texto, etiquetas de regalo y la postal de cuenta atrás, con tinta espresso (`#3b2a2e`) y borde cálido (`#e7dbc8`).

---

## 2. Identidad de Marca Aprobada

La marca se apoya en un sistema dual implementado en `src/components/CerquicaBrand.tsx`:

### 2.1 Isotipo — **#09 «Dos Polos, Un Latido»**
- **Concepto:** globo de meridianos y paralelos en latón dorado (`#d4a359`) con dos puntos de ciudad en crema y oro (`#fbf6ee` / `#d4a359`) unidos por un trazado continuo terracota (`#c8636b`) que dibuja un corazón en el centro, con un fino halo `#161211` para respirar sobre las líneas del globo.
- **Componente React:** `<CerquicaIsotipo className="h-10 w-10" showBackdrop={true} />`
  - `showBackdrop={true}` (por defecto): incluye la pastilla redondeada `#161211` (ideal en cabeceras, login, splash y vinculación).
  - `showBackdrop={false}`: globo sin fondo, ideal cuando flota sobre superficies oscuras como la barra del mapa (`GloboInteractivo`).
- **Activos maestros:**
  - Vectorial: `public/brand/cerquica-isotipo.svg` y favicon en `src/app/icon.svg`
  - PWA / Apple Touch Icons (siempre sobre cuadrado completo `#161211` **sin** esquinas transparentes para que iOS/Android apliquen su propia máscara sin bordes negros):
    - `public/icons/icon-192.png` (`192×192`)
    - `public/icons/icon-512.png` (`512×512`)
    - `public/icons/icon-maskable-512.png` (`512×512` con margen seguro interior)
    - `public/icons/apple-touch-icon.png` y `src/app/apple-icon.png` (`180×180`)

### 2.2 Logotipo tipográfico (Wordmark) — **#10 «Wordmark Editorial»**
- **Concepto:** la palabra en minúsculas *«cerquica»* en serif cursiva cálida (`Fraunces`), donde el punto de la «i» se sustituye por un pequeño corazón terracota (`#c8636b`), opcionalmente enmarcada por cuatro finas esquinas de visor fotográfico en latón dorado (`#d4a359`).
- **Componente React:** `<CerquicaWordmark size="sm|md|lg|xl" brackets={false} tone="paper|ink" as="span|h1" />`
  - **Con `brackets={true}`:** pantallas de bienvenida, login, vinculación, pantalla de carga, estado vacío, carta de estreno y firma en la postal de cuenta atrás.
  - **Con `brackets={false}`:** cabeceras compactas (`/enviar`), firma discreta en el menú del marco (`ControlesMarco`), pie sutil de `RegaloPendiente` y cabecera del mapa.
  - **`tone="paper"`** sobre fondos oscuros (`#161211` / `#221a1a`); **`tone="ink"`** sobre tarjetas de papel postal (`#fbf6ee`).
- **Contrato técnico y de accesibilidad (no romper):**
  - Visualmente usa la letra `ı` sin punto (`\u0131`) con el corazón SVG posicionado encima; incluye `<span className="sr-only">Cerquica</span>` y `aria-hidden="true"` en los glifos estilizados para que lectores de pantalla y tests lean `"Cerquica"`.
- **Activo vectorial maestro:** `public/brand/cerquica-wordmark.svg`.

---

## 3. Paleta de Color y Tokens (`src/app/globals.css`)

Todos los tokens viven en `@theme` (Tailwind v4) dentro de `src/app/globals.css`. **Usa siempre estos tokens** y evita introducir azules, morados o grises fríos.

| Token Tailwind | Variable CSS | Hex | Rol semántico |
| :--- | :--- | :--- | :--- |
| `bg-canvas` / `text-canvas` | `--color-canvas` | `#161211` | Lienzo principal oscuro (nogal espresso cálido). |
| `bg-paper` / `text-paper` | `--color-paper` | `#fbf6ee` | Texto principal sobre oscuro y fondo de postales/cartas. |
| `border-paper-border` | `--color-paper-border` | `#e7dbc8` | Borde cálido de tarjetas de papel algodón. |
| `text-ink` | `--color-ink` | `#3b2a2e` | Tinta principal sobre papel `#fbf6ee`. |
| `text-ink-muted` | `--color-ink-muted` | `#7a6569` | Fechas, ubicaciones y metadatos sobre papel. |
| `bg-accent` / `text-accent` | `--color-accent` | `#c8636b` | Terracota rosado: CTAs afectivos (*Te echo de menos*, *Abrir*, *Enviar*), corazón de marca, pines activos. |
| `bg-accent-dark` | `--color-accent-dark` | `#a94c54` | Estado hover/pressed del acento terracota. |
| `bg-gold` / `text-gold` | `--color-gold` | `#d4a359` | Latón dorado antiguo: lazos de regalo, arco de vuelo en el mapa, insignias *Buenos días* / *Marco activo* / *Visto en casa*, esquinas de visor. |

### Superficies auxiliares permitidas
- **Tarjetas oscuras elevadas (nogal):** `#1e1817`, `#1f1a19`, `#201a19`, `#221a1a` con borde sutil `border-paper/10` a `border-paper/15`.
- **Cristal esmerilado oscuro (píldoras y docks):** `bg-canvas/75` o `bg-[#1e1817]/95` + `backdrop-blur-md` + `border border-paper/12`.
- **Gradientes radiales emocionales (cartas, cuenta atrás y regalos):** `#2B201E` o `#2E1F21` en el centro fundiendo a `#161211` en los bordes.
- **Modo noche profundo:** `#050404` con reloj tenue `text-paper/25` para no molestar en un dormitorio o salón a oscuras.

---

## 4. Tipografía

Cargada en `src/app/layout.tsx` mediante `next/font/google`:

- **Serif emocional (`font-serif` → `Fraunces`, normal + italic):**
  - Se usa para todo lo que tiene voz humana o valor sentimental: pies de foto sobre el cuadro, notas tipo postal, carta de estreno, número de la cuenta atrás, títulos de sección y el wordmark *cerquica*.
  - En los diseños de Google Stitch se aproxima con `Newsreader` (misma intención editorial cálida en cursiva).
- **Sans funcional (`font-sans` → `Plus Jakarta Sans`):**
  - Se usa para botones táctiles, píldoras de estado, formularios, etiquetas de navegación y metadatos. Prioriza legibilidad inmediata a distancia.

---

## 5. Superficies, Composición y Movimiento

### 5.1 Fotografías y pies de foto (Regla estricta)
- **A sangre (full-bleed):** las fotos apaisadas llenan la pantalla (`object-cover`) sin marcos innecesarios ni botones visibles en reposo.
- **Fotos verticales (portrait):** mostrar la foto completa (`object-contain`) sobre un fondo ambiental desenfocado de la misma imagen (`scale-110 object-cover opacity-45 blur-2xl`).
- **Pie de foto sin caja:** **nunca** encierres el pie de foto en una tarjeta sólida opaca. Colócalo directamente en la esquina inferior derecha sobre una viñeta radial oscura suave (`radial-gradient(ellipse 62% 45% at 100% 100%, rgba(15,11,10,0.78) 0%, rgba(15,11,10,0.34) 55%, rgba(15,11,10,0) 100%)`) con `font-serif text-paper` y sombra sutil.

### 5.2 Radios y espaciado
- **Píldoras, botones principales y docks:** `rounded-full`.
- **Tarjetas hero, postales y modales:** `rounded-3xl` (`24px`–`32px`).
- **Inputs, banners compactos y miniaturas:** `rounded-2xl`.

### 5.3 Animaciones (`src/app/globals.css`)
El movimiento debe sentirse pausado, sereno y afectuoso (nunca elástico ni frenético):
- `.animate-float-heart` (`1.8s ease-out`): corazón flotante al reaccionar con doble toque en el marco.
- `.animate-soft-pulse` (`2.8s ease-in-out infinite`): respiración suave en el regalo pendiente, sobre de estreno y splash de carga.
- `.animate-ken-burns` (`6.5s ease-out forwards`): zoom sutil (`1 → 1.07`) en presentaciones/recaps.

---

## 6. Arquitectura Visual por Pantalla y Referencia en Google Stitch

El sistema de diseño y las 4 pantallas de referencia están guardados en Google Stitch:
- **Proyecto Stitch:** `Cerquica — Marco Digital Conectado`
- **Design System Stitch:** `Cerquica — Postal Cálida & Marco Vivo`

### 6.1 Modo Marco (`/marco` — Pantalla táctil horizontal en casa)
Pensado para padres, madres y abuelos. Debe ser imposible perderse:
- **Visor principal (`VisorCuadro.tsx`):** foto limpia a pantalla completa + pie de foto en viñeta inferior derecha. En reposo no hay UI flotante.
- **Menú táctil (`ControlesMarco.tsx` — Stitch `Cerquica - Marco Digital`):** se abre deslizando hacia arriba.
  - Arriba izquierda: píldoras de cristal espresso con cuenta atrás y clima de la ciudad Erasmus.
  - Arriba derecha: `<CerquicaWordmark size="md" />` + botón `Cerrar menú`.
  - Abajo centro: dock flotante de nogal esmerilado encabezado por el botón terracota **`Te echo de menos`** (con selector de quién envía el abrazo si hay familiares configurados), junto a `Mapa`, `Galería`, `Carta`, `Fijar foto` y control de audio si hay vídeo.
- **Regalo pendiente (`RegaloPendiente.tsx` — Stitch `Cerquica - Regalo Pendiente`):** cuando llegan recuerdos sin abrir, el marco se convierte en un ritual de desempaquetado con caja terracota + lazo dorado, insignia `Buenos días` (si es regalo matinal), etiqueta de papel algodón (`#fbf6ee`) con *«{senderName} os ha mandado algo»*, CTA grande `Toca para abrir` y firma discreta `<CerquicaWordmark size="sm" />` abajo.
- **Postal de cuenta atrás (`PostalCuentaAtras.tsx`) y Carta de estreno (`CartaEstreno.tsx`):** tarjetas centradas de papel algodón `#fbf6ee` sobre fondo radial oscuro, rematadas con `<CerquicaWordmark tone="ink" brackets />` o firma inferior.
- **Mapa Globo Interactivo (`GloboInteractivo.tsx` — Stitch `Cerquica - Mapa de Recuerdos`):** globo 3D editorial en tonos cálidos con arco dorado entre casa y la ciudad Erasmus, cabecera con `<CerquicaIsotipo showBackdrop={false} />` + `<CerquicaWordmark />`, controles táctiles grandes (`+`, `-`, centrar en Europa) y panel lateral con miniaturas y notas del lugar seleccionado.
- **Galería (`GaleriaMarco.tsx`) y Modo Noche (`ModoNoche.tsx`):** filtros táctiles grandes agrupados por mes y modo noche ultra-tenue con opción de despertar temporalmente.

### 6.2 Modo Emisor (`/enviar` — PWA móvil vertical)
Pensado para enviar un recuerdo en menos de 10 segundos con el pulgar (`EnviarClient.tsx` — Stitch `Cerquica - Modo Emisor` y pantalla aprobada para la pestaña **Marco**):
- **Cabecera limpia:** `<CerquicaIsotipo />` + `<CerquicaWordmark as="h1" />` + píldora dorada `Marco activo` (si el marco ha reportado actividad) + subtítulo *«Enviando desde {ciudad} a {casa}»* + botón circular de cierre de sesión (sin píldora `Ver marco` en la cabecera ni banner de abrazos recibidos).
- **Pestaña «Marco» compacta en 2 niveles (sin scroll infinito):**
  - Tarjeta superior **`MARCO ACTIVO`** con el nombre del marco seleccionado, píldoras rápidas de cambio cuando el usuario pertenece a 2 o más Hogares, cajón desplegable `+ Gestionar` (renombrar/eliminar/crear Hogar con formulario BYO-R2) y botón ancho **`Ver marco`** situado justo debajo enlazando a `/marco?frameId=<activeFrameId>`.
  - Banner rápido de recuerdo fijado (*«Fijado en el marco»* + *«Volver al carrusel»*) visible solo para `owner` cuando el marco está fijado.
  - 4 botones táctiles de acceso a subvistas dedicadas con barra superior **`← Volver`**: **Estado del marco** (estado, enlace de tablet, recarga remota, push y miembros/invitación del Hogar), **Ajustes del marco** (`owner`), **Respaldo y espacio en R2** (`owner`) y **Recuerdos enviados (`n`)** (buscador integrado directo + lista filtrada + modal de edición).
- **Navegación inferior:** dock flotante en forma de píldora (`rounded-full border-paper/12 bg-[#1e1817]/95 backdrop-blur-md`) con 3 pestañas: **`Subir`**, **`Nota`** y **`Marco`** (la pestaña activa en píldora `bg-accent text-paper`).

---

## 7. Accesibilidad Táctil, Tono de Voz y Contratos de Tests

### 7.1 Ergonomía y accesibilidad
- En `/marco`, todo botón principal interactivo debe mantener al menos **`min-h-14` (`56px`)** (y los secundarios `min-h-12` / `48px`) para facilitar el toque a cualquier persona de la familia.
- Contraste alto siempre: `#fbf6ee` sobre `#161211`, `#3b2a2e` sobre `#fbf6ee`, `#fbf6ee` sobre `#c8636b`.
- Respetar `overscroll-behavior: none` y `-webkit-tap-highlight-color: transparent` para sensación de app nativa / kiosko.

### 7.2 Tono de voz (Español de España, cálido y cercano)
- Usar lenguaje doméstico y afectuoso: *recuerdos*, *postal*, *un abrazo*, *te echo de menos*, *cada día un poquito más cerquica*.
- Evitar jerga técnica visible para la familia (*sync*, *upload*, *cache*, *feed*, *dashboard*).

### 7.3 Contratos de tests a preservar al editar UI
Antes de dar por terminada cualquier modificación visual, ejecutar en `la raíz del repositorio`:
1. `npm run typecheck`
2. `npm run test`
3. `npm run lint`

Textos y nombres accesibles verificados por los tests actuales (no renombrar sin actualizar los tests):
- En `EnviarClient`: botones de pestaña con nombre accesible `Subir`, `Nota` y `Marco`; flujo de onboarding `Paso X de 4`.
- En `MarcoClient`: botones `Toca para abrir`, `Entrar a Cerquica`, `Abrir regalo`, `Abrir siguiente`, `¡Todo visto! Volver al marco`.
- En `CerquicaBrand`: mantener `"Cerquica"` como texto accesible en `<CerquicaWordmark />`.

---

## 8. Reglas de Oro para Futuros Agentes (Sí / No)

### SÍ hacer
- Reutilizar `<CerquicaIsotipo />` y `<CerquicaWordmark />` en lugar de escribir `"Cerquica"` con estilos ad-hoc o duplicar SVGs.
- Mantener la dualidad **nogal oscuro (`#161211`) para fotos** y **papel algodón (`#fbf6ee`) para cartas/postales**.
- Usar `Fraunces` en cursiva para mensajes emocionales y `Plus Jakarta Sans` para controles.
- Priorizar pantallas despejadas en `/marco` donde la fotografía siempre sea la protagonista absoluta.

### NO hacer
- No introducir paletas frías (azules eléctricos, púrpuras neon, blancos puros `#ffffff` de fondo en el marco).
- No colocar tarjetas sólidas o cajas opacas encima de las fotos para mostrar el pie de foto.
- No reducir los botones táctiles del marco por debajo de `48–56px`.
- No dejar bordes transparentes en los iconos PNG de la PWA (`public/icons/*.png`) ni alterar el corazón sobre la `ı` del wordmark.
