# Folio

Prototipo en español para redactar actas de directorio sobre la compra de vehículos en Paraguay. Funciona sin conexión y genera un borrador editable en Word.

## Probar el ejemplo

Descargá [Folio.html](./Folio.html) con el botón de descarga de GitHub y abrilo en el navegador. No hace falta instalar nada.

1. Cambiá el nombre de la sociedad y comprobá cómo cambia la vista previa.
2. En **Vehículo → Pegar mensaje**, probá el mensaje de ejemplo. Elegí **Detectar datos** y marcá las sugerencias que querés aplicar.
3. Revisá los asistentes, la votación y las facultades de firma. En **Revisión**, comprobá los datos pendientes y descargá el archivo de Word.

Para empezar de cero, elegí **Nueva acta**. Usá **Archivo → Guardar borrador** antes de cerrar y **Archivo → Abrir borrador** para retomar el trabajo.

## Datos y alcance

El ejemplo usa datos ficticios. La detección de datos usa reglas locales. La aplicación no se conecta a WhatsApp ni a servicios de inteligencia artificial. Los borradores se guardan en archivos JSON sin cifrar. Usá datos ficticios durante las pruebas y mantené los documentos de clientes fuera del repositorio.

La escribanía debe revisar el texto, las decisiones y las facultades de firma antes de utilizar el documento.

## Desarrollo

Con Node.js 22 o posterior y npm, ejecutá en la raíz del repositorio

```sh
npm ci
npm run build
```

El código de la aplicación está en `src/`. La compilación integra el código, los estilos, la ilustración, los íconos de Lucide y las fuentes en `Folio.html`. Las licencias de las fuentes y los íconos se incluyen al final de ese archivo. Si cambiás el código, volvé a generar el HTML y guardá ambos cambios en el mismo commit.

Para probar con Chromium y Playwright, ejecutá

```sh
npx playwright install chromium
npm test
```

Si ya tenés Chromium instalado, podés indicar su ruta con la variable de entorno `CHROMIUM_PATH`. Las pruebas verifican el flujo sin conexión, la revisión de sugerencias, las validaciones, las descargas, la reapertura de borradores y el diseño en distintos tamaños de pantalla. Los archivos de prueba quedan en `test-results/` y se excluyen de Git.
