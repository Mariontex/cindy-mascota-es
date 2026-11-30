# Cindy Mascota (versión en español)

Mascota de escritorio chibi para **Windows** que acompaña a la IA mientras trabaja. Hace mimos, cambia de ropa, avisa cuando termina una tarea, muestra el uso y el presupuesto de tokens, resume tu proyecto y se sincroniza con [Cindy](https://github.com/makecindy/cindy).

> **Crédito:** es una traducción al español (rioplatense) de **[Cindy Desk Pet](https://github.com/byl132/cindy-pet)**, creada por **byl132** y publicada con licencia MIT. Todo el mérito del diseño y del código es del proyecto original; acá solo se tradujo y se adaptó para quienes hablan español. El README original en chino está en [README.zh-CN.md](README.zh-CN.md).

## Descargas

Las descargas están en [Releases](../../releases/latest):

| Archivo | Qué es |
|---|---|
| `Cindy-Pet-Setup-win-x64.exe` | Instalador de la app de escritorio para Windows (x64) |
| `mascota-en-tu-escritorio-0.8.3.cindy` | Plugin **«Cindy en tu escritorio»** para Cindy, que conecta la mascota con tus tareas |

El plugin también se envió al marketplace de plugins de Cindy con el nombre **«Cindy en tu escritorio»** y está esperando revisión.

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
