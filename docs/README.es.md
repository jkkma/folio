# Folio

Aplicación en español para redactar actas de directorio sobre la compra de vehículos en Paraguay y editar borradores de escrituras públicas. Funciona sin conexión y exporta documentos editables en Word.

## Probar el ejemplo

Descargá [Folio.html](../Folio.html) con el botón de descarga de GitHub y abrilo en el navegador. No hace falta instalar nada.

1. Cambiá el nombre de la sociedad y comprobá cómo cambia la vista previa.
2. En **Vehículo → Pegar mensaje**, probá el mensaje de ejemplo. Elegí **Detectar datos** y marcá las sugerencias que querés aplicar.
3. Revisá los asistentes, la votación y las facultades de firma. En **Revisión**, comprobá los datos pendientes y descargá el archivo de Word.

Para empezar de cero, elegí **Nueva acta**. Usá **Archivo → Guardar borrador** antes de cerrar y **Archivo → Abrir borrador** para retomar el trabajo.

## Redactar una escritura

Elegí **Escritura pública** en el selector de documentos. Completá el título, el número, el folio y el registro. Redactá la comparecencia, las cláusulas y el cierre en los campos correspondientes. Para destacar texto en el cuerpo, encerralo entre dos asteriscos a cada lado (`**texto**`). Revisá la vista previa y elegí **Descargar Word**. Podés guardar y abrir el borrador desde **Archivo**.

Las actas y las escrituras se exportan en papel de 21,59 × 33,02 cm con márgenes simétricos e interlineado exacto de 27,8 pt, para 25 renglones por página completa. El texto usa Times New Roman de 12 pt en cursiva.

## Escaneo local opcional

La edición local puede leer imágenes JPG o PNG y documentos PDF con la GPU del navegador o con la CPU. Admite archivos de hasta 16 MiB, PDF de hasta 5 páginas e imágenes de hasta 32 megapíxeles. Una vez instalados los archivos del método que elegiste, el escaneo funciona sin conexión a internet.

### GPU local con WebGPU

Folio prepara las páginas en el servidor local y las reconoce en el navegador con PP-OCRv5 y ONNX Runtime Web. En Linux, necesitás Chromium con una GPU compatible con WebGPU, Python 3.12, `uv`, `curl` y Node.js 22.12 o posterior. Desde la raíz del repositorio, ejecutá estos comandos para compilar Folio e instalar los archivos de reconocimiento

```sh
npm ci
npm run build
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements-ocr-webgpu.txt
.venv/bin/python -m ocr.webgpu_assets
./launch-folio --webgpu
```

La instalación guarda unos 42 MB de modelos y componentes de ejecución en `~/.local/share/folio/models/webgpu/`, o en `$XDG_DATA_HOME/folio/models/webgpu/` si configuraste esa variable. Para volver a abrir Folio con **GPU local (WebGPU)** seleccionada, ejecutá `./launch-folio --webgpu`. Este comando abre Chromium con Vulkan y un perfil propio de Folio. Si el navegador no encuentra una GPU compatible, podés elegir **CPU local** si instalaste ese método.

### CPU local

La CPU usa PaddleOCR-VL-1.8. En Linux x86-64 necesitás Python 3.12, `uv`, `curl` y el archivo `Folio.html` en la raíz del repositorio. Si cambiaste el código de la interfaz, compilalo con los pasos de [Desarrollo](#desarrollo). Ejecutá estos comandos desde la raíz del repositorio

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements-ocr.txt
.venv/bin/python -m ocr.models
./launch-folio
```

La instalación descarga unos 2,1 GB en modelos desde Hugging Face. Los archivos quedan en `~/.local/share/folio/models/` o en `$XDG_DATA_HOME/folio/models/` si configuraste esa variable. Si se interrumpe una descarga, repetí `.venv/bin/python -m ocr.models` para continuar.

### Revisar y aplicar resultados

`./launch-folio` inicia Folio en `http://127.0.0.1:8765` y lo abre en el navegador predeterminado. La primera lectura incluye la carga de los modelos en memoria. Podés detener el servidor con **Ctrl+C** en la terminal desde la que se abrió.

- En el acta, abrí **Vehículo → Escanear documento** y marcá las sugerencias que querés aplicar.
- En **Escritura pública**, elegí **Escanear documento**. Revisá y corregí la transcripción, elegí en qué campo de la escritura querés incorporar el texto y seleccioná **Insertar texto**.

Al elegir una foto JPG o PNG, el navegador comprueba localmente si hay poca nitidez, reflejos o bordes que podrían estar cortados. Estos avisos son orientativos y no bloquean el escaneo. No se aplican a PDF.

Para cotejar un dato sugerido del vehículo, usá **Ver en el documento**. En una escritura, abrí **Ubicar texto de esta página** y elegí el fragmento original. Folio resalta el bloque de texto en su página cuando el OCR devuelve coordenadas válidas. La transcripción que editaste puede diferir del bloque reconocido.

Al transcribir una escritura, el navegador analiza la vista previa y marca las posibles negritas con `**asteriscos dobles**`. Las marcas son sugerencias. Podés elegir **Quitar negritas sugeridas** o **Volver a agregar negritas** antes de editar. Si ya corregiste el texto, ajustá los asteriscos directamente para conservar tus cambios. Compará siempre las palabras y el formato con el documento original.

En Linux Mint, agregá **Folio · Escaneo local** al menú de aplicaciones y al Escritorio con

```sh
./launch-folio --install-shortcuts
```

Los accesos apuntan a esta copia del repositorio. Si la movés, volvé a instalarlos desde su nueva ubicación. Si el puerto 8765 está ocupado, podés elegir otro con `--port 8766` al abrir Folio o instalar los accesos directos.

### Escaneo opcional con Runpod

**La instalación normal procesa los documentos localmente.** En una instalación de oficina configurada para Runpod, el editor muestra **Escaneo con Runpod**. Cuando elegís ese método, Folio envía por internet una imagen completa de cada página, con firmas y datos personales. Si falla el servicio externo, el servidor de la oficina intenta hacer el reconocimiento en su CPU. También podés elegir **CPU local** o **GPU local (WebGPU)** si están disponibles. Esas dos opciones procesan los archivos dentro de la oficina.

La [guía de Runpod](../ocr/RUNPOD.md) explica cómo funciona la conexión, cómo resguardar las claves, qué consume saldo y cómo comprobar el reconocimiento con una factura ficticia.

## Datos y alcance

El ejemplo usa datos ficticios. Folio aplica reglas locales al texto pegado o reconocido y no se conecta a WhatsApp. Folio mantiene en memoria el archivo y las imágenes de la revisión, y el servidor no registra el contenido de los documentos. Los borradores se guardan en archivos JSON sin cifrar. Usá datos ficticios durante las pruebas y mantené los documentos de clientes fuera del repositorio.

Compará los datos detectados con el documento original, especialmente el chasis, la matrícula y los importes. La escribanía debe revisar el texto, las decisiones y las facultades de firma antes de utilizar el acta.

## Desarrollo

Con Node.js 22.12 o posterior y npm, ejecutá en la raíz del repositorio

```sh
npm ci
npm run build
```

La interfaz usa Vue, Vite y componentes de shadcn-vue. El código está en `src/`. La compilación integra el código, los estilos, la ilustración, los íconos de Lucide y las fuentes en `Folio.html`. Las licencias correspondientes se incluyen al final de ese archivo. Si cambiás el código, volvé a generar el HTML y guardá ambos cambios en el mismo commit.

Usá `npm run dev` para trabajar en la interfaz. Para probar el escaneo con el servidor local, ejecutá `npm run build` y abrí la aplicación con `./launch-folio`.

Para probar con Chromium y Playwright, ejecutá

```sh
npx playwright install chromium
npm test
```

Si ya tenés Chromium instalado, podés indicar su ruta con la variable de entorno `CHROMIUM_PATH`. Las pruebas verifican el flujo sin conexión, la detección y revisión de datos, las validaciones, las descargas, la reapertura de borradores y el diseño en distintos tamaños de pantalla. Usá `node tests/ocr.cjs` después de compilar para probar el diálogo de escaneo con una respuesta simulada. Los archivos de prueba quedan en `test-results/` y se excluyen de Git.

Para ejecutar las pruebas de Python sin modelos, creá un entorno separado con Python 3.12

```sh
python3.12 -m venv .venv/folio-tests
.venv/folio-tests/bin/python -m pip install -r requirements-test.txt
.venv/folio-tests/bin/python -m unittest discover -s tests -v
```

Con los modelos instalados en `.venv`, instalá también `httpx` en ese entorno y ejecutá una prueba de reconocimiento de datos ficticios en JPG y PDF

```sh
uv pip install --python .venv/bin/python httpx
FOLIO_REAL_OCR=1 .venv/bin/python -m unittest discover -s tests -p test_ocr.py
```

Para probar el flujo completo de escaneo y exportación en el navegador, compilá la interfaz y dejá abierta la edición local en el puerto 8765

```sh
./launch-folio --no-open --port 8765
```

En otra terminal, ejecutá la prueba con Chromium y `unzip`. El reconocimiento en CPU puede tardar varios minutos.

```sh
node tests/real-ocr.cjs
```

Para repetir la prueba con la GPU física en Linux, usá una sesión gráfica, Chromium con soporte de Vulkan y la fuente DejaVu Sans para el documento ficticio

```sh
CHROMIUM_PATH=/usr/bin/chromium FOLIO_REAL_WEBGPU=1 node tests/real-ocr.cjs
```
