# Cindy Mascota (versión en español)

Mascota de escritorio para **Windows** (estilo hiperrealista, semirrealista o chibi) que acompaña a la IA mientras trabaja. Hace mimos, cambia de ropa, avisa cuando termina una tarea, muestra el uso y el presupuesto de tokens, resume tu proyecto y se sincroniza con [Cindy](https://github.com/makecindy/cindy).

> **Crédito:** es una traducción al español (rioplatense) de **[Cindy Desk Pet](https://github.com/byl132/cindy-pet)**, creada por **byl132** y publicada con licencia MIT. Todo el mérito del diseño y del código es del proyecto original; acá solo se tradujo y se adaptó para quienes hablan español. El README original en chino está en [README.zh-CN.md](README.zh-CN.md).

## Descargas

Las descargas están en [Releases](../../releases/latest):

| Archivo | Qué es |
|---|---|
| `Cindy-Pet-Setup-win-x64.exe` | Instalador de la app de escritorio para Windows (x64) |
| `SHA256SUMS.txt` | Sumas SHA-256 para verificar las descargas |
| `mascota-en-tu-escritorio-0.8.4.cindy` | Plugin **«Cindy en tu escritorio»** para Cindy, que conecta la mascota con tus tareas |

El plugin también se envió al marketplace de plugins de Cindy con el nombre **«Cindy en tu escritorio»** y está esperando revisión.

## Novedades de la 0.8.4

- **Cindy hiperrealista (nuevo estilo predeterminado):** un estilo de muñeca realista en 3D con la misma Cindy de siempre: bob con puntas azul violeta, corona con rosas, vestido gótico negro y carmesí, y el gatito de peluche en el hombro.
- **Semirrealista:** el estilo intermedio sigue disponible en «Cambiar ropa», junto a la lolita gótica chibi y los demás trajes.
- **Animación viva:** respira, parpadea, se inclina hacia el mouse, se balancea un poco y pasa de una pose a otra con un fundido suave. Se puede apagar desde el menú con «Animación viva» y respeta la opción de Windows de reducir el movimiento.
- **Caminata de 8 cuadros:** pasos más fluidos y alineados, con un leve vaivén sincronizado y sin que los pies se deslicen.
- **Pantallas chicas:** en monitores de menos de 800 px de alto ya no se le cortan los pies; la ventana se ajusta sola.
- **Plugin 0.8.4:** acepta los nuevos estilos y ya no ofrece descargar ni instalar otras aplicaciones; solo se conecta con la app de escritorio si ya está abierta.

## Instalación

1. Ejecutá `Cindy-Pet-Setup-win-x64.exe`. El instalador no está firmado, así que Windows puede mostrar una advertencia: tocá «Más información» → «Ejecutar de todas formas».
2. Para conectarla con Cindy, instalá el plugin `.cindy` desde la sección de Plugins de Cindy y abrí la página **«Cindy en tu escritorio»** en el menú izquierdo.
3. La app busca actualizaciones en este repositorio.

## Qué cambia respecto del original

- Todos los textos que ve el usuario están en español: menús, panel, ajustes, notificaciones, frases de la mascota, personajes y prompts.
- Las fechas usan el formato `es-AR`.
- Además de los nombres de los botones de Cindy en chino, ahora también reconoce los nombres en español (Permitir, Rechazar, Enviar…).
- El plugin tiene su propio identificador (`mascota-en-tu-escritorio`), así no choca con el original.
- Las actualizaciones se buscan en `Mariontex/cindy-mascota-es`.

## Compilar

```bash
npm ci
npx electron-builder --win nsis --x64
```

Licencia: MIT (ver [LICENSE](LICENSE)), conservando el aviso del autor original.
