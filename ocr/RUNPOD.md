# Escaneo de Folio con Runpod

**La instalación estándar funciona localmente.** Para usar una GPU en Runpod se necesita una configuración explícita en el [servidor de la oficina](server.py). La PC que lo aloja debe estar encendida. Solo esa PC se conecta a Runpod, incluso cuando el usuario escanea desde otra computadora de la red.

## Qué sale de la oficina

Al elegir **Escanear**, el servidor abre el JPG, PNG o PDF y envía por HTTPS una imagen PNG de cada página al [servicio privado](worker.py). Se eliminan los metadatos del archivo antes de enviarla. **La imagen conserva todo el contenido visible**, incluidas firmas, sellos y datos personales. El servicio devuelve texto y coordenadas. Las vistas previas se generan en la oficina. El editor y la exportación de borradores o archivos de Word no necesitan Runpod.

El código de Folio procesa las páginas en memoria y omite el contenido de los documentos en sus registros. El tratamiento de datos por el proveedor está sujeto a sus condiciones. Revisalas antes de autorizar el procesamiento de documentos reales.

La comprobación de nitidez, reflejos y bordes de una foto se hace en el navegador antes del envío. El resaltado de los recuadros y las sugerencias de negrita para escrituras usan la vista previa local y el texto reconocido. Ninguna de estas funciones requiere una segunda lectura en la GPU.

Las pestañas abiertas con los avisos anteriores siguen usando la CPU. Para ver **Escaneo con Runpod**, guardá los cambios y recargá la página. El servidor requiere tanto la configuración explícita como la cabecera que envía el editor actualizado. Si falla la conexión, el servicio, la autenticación o la lectura de las claves, Folio vuelve a intentar el documento completo en la CPU. Una o más páginas ya pueden haber llegado a Runpod. La respuesta de la API identifica el proveedor utilizado mediante `provider`.

## Qué se puede probar

La prueba genera una [factura ficticia](../tests/vehicle_invoice.py) en JPG y PDF. No acepta rutas de documentos ni crea recursos en Runpod.

| Modo | Dónde se procesa la factura | Qué se mide |
| --- | --- | --- |
| `cpu` | En la CPU de la máquina que ejecuta la prueba | Referencia local con los modelos reales |
| `gpu` | En una GPU NVIDIA de esa máquina o de un Pod privado | Carga de modelos y reconocimiento sin la red externa |
| `endpoint` | En un servicio privado de Runpod ya desplegado | Tiempo desde el cliente, incluida la red y la espera del servicio |

Los tres modos usan el mismo procesamiento de páginas. Ejecutar la prueba o definir variables de entorno para ella no modifica el editor.

## Resultados disponibles

### Comparación con una CPU de referencia

Se comparó la misma factura ficticia en una CPU de cuatro núcleos y en Runpod Serverless Flex con una NVIDIA RTX A4500. Ambos usaron PP-DocLayoutV4 y PaddleOCR-VL-1.8 nativo con los mismos pesos. En la CPU se usó PaddlePaddle 3.3.1. La imagen oficial de PaddleOCR 3.8 para GPU incluía PaddlePaddle 3.2.1 y CUDA 12.6.

| Documento | CPU con modelos cargados | GPU desde el cliente |
| --- | ---: | ---: |
| Primera foto JPG, servicio apagado al empezar | 126,80 s | 30,52 s |
| JPG, dos repeticiones con el servicio activo | — | 3,81–3,97 s |
| PDF, tres solicitudes con el servicio activo | 125,19 s | 3,74–4,62 s |

Las seis respuestas de la GPU coincidieron con sus referencias de CPU, incluido el texto, los seis recuadros y la vista previa. Se comparó la huella SHA-256 del resultado y se verificaron siete valores. Coincidir con la CPU no garantiza una transcripción perfecta. Por ejemplo, ambos leyeron mal la etiqueta del año.

También se probó la [Gazeta de Madrid del 25 de marzo de 1800, número 24, página impresa 237](https://www.boe.es/gazeta/dias/1800/03/25/pdfs/GMD-1800-24.pdf). Se separó la primera página del PDF y se procesó su imagen de 1533 × 2138 píxeles sin usar la capa de texto. Una solicitud directa con el servicio apagado al inicio tardó 45,61 s y devolvió 14 bloques con recuadros. La fecha y el número de página coincidieron visualmente con el original. Aparecieron caracteres extra antes del último encabezado y una letra repetida en el nombre de un país.

En una segunda prueba a través del servidor de Folio, el JPG tardó 31,31 s con la GPU apagada al inicio. El PDF siguiente tardó 4,47 s. La página de la Gazeta tardó 68,23 s con una consulta de disponibilidad fallida y un reintento. El texto y las coordenadas coincidieron con el resultado directo.

El arranque medido parte de una máquina con la imagen ya disponible. Preparar una máquina nueva tardó entre un minuto con la imagen en caché y varios minutos al descargarla. Las pruebas iniciales también mostraron bloqueos de CUDA y dos respuestas HTTP 502 antes de la inferencia. Se activó [la carga anticipada de CUDA](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/lazy-loading.html) y se agregó una consulta de disponibilidad antes de enviar la primera página. Solo se reintenta la consulta sin documento si se obtiene un error 502 o 503. Los tiempos varían con el documento, la red y la disponibilidad de GPU.

## Repetir la prueba sin contratar recursos

Para repetir la referencia local, activá el [entorno de OCR](../README.md#escaneo-local-opcional) con los modelos descargados y `httpx` instalado. Desde la raíz del proyecto, ejecutá

```sh
python -m tests.benchmark_ocr --mode cpu --repeat 0
python -m unittest discover -s tests -p "test_*.py"
```

Si ya tenés Docker para Linux x86-64 con acceso a una GPU NVIDIA compatible con CUDA 12.6, podés probar la [imagen de GPU](../Dockerfile.gpu) localmente. La compilación descarga las dependencias y los dos modelos fijados en [models.py](models.py). La prueba exige CUDA y verifica que PaddlePaddle haya asignado memoria en la GPU.

```sh
docker build -f Dockerfile.gpu -t folio-ocr:gpu .
docker run --rm --network none --gpus '"device=0"' folio-ocr:gpu python -m tests.benchmark_ocr --mode gpu --repeat 3
```

## Evaluar Runpod con presupuesto limitado

Consultá el [saldo y las condiciones de facturación](https://docs.runpod.io/accounts-billing/billing) y las [tarifas vigentes](https://www.runpod.io/pricing) antes de crear recursos. El importe de una recarga puede superar el costo de la prueba. El programa no impone un tope de gasto. Si el saldo o los controles disponibles no permiten respetar el presupuesto, mantené la prueba local.

### Pod privado para medir la GPU

Para una prueba aislada, usá la imagen desde un registro privado. Reemplazá el comando de inicio de la imagen por `python -m tests.benchmark_ocr --mode gpu --repeat 0`. El comando predeterminado inicia el servicio HTTP y requiere un secreto. La prueba en el Pod genera su propio secreto temporal y funciona sin puertos públicos ni credenciales de Runpod dentro del contenedor.

Elegí una sola GPU y evitá los volúmenes persistentes. Como ejemplo, a USD 0,50 por hora, media hora de GPU costaría USD 0,25 más almacenamiento y otros cargos aplicables. Reservá margen para el arranque y la instalación. Configurá la [detención automática del Pod](https://docs.runpod.io/pods/pod-lifecycle) antes de empezar. Al terminar, guardá el informe, eliminá el Pod y comprobá los cargos y el almacenamiento restante.

### Runpod Serverless para medir el recorrido completo

Para escaneos ocasionales, elegí un [endpoint privado con balanceo de carga](https://docs.runpod.io/serverless/load-balancing/overview) que se apague cuando quede inactivo. La primera solicitud después del apagado puede demorar mientras se cargan los modelos. Si Runpod cambia de máquina, la descarga inicial de la imagen puede tardar varios minutos.

1. Generá un secreto aleatorio de al menos 32 caracteres ASCII. Configurá solo su huella SHA-256 hexadecimal en el servicio como `FOLIO_TOKEN_SHA256`. Para la prueba, cargá el secreto original como `FOLIO_WORKER_TOKEN` y una [clave de API restringida](https://docs.runpod.io/get-started/credentials) como `RUNPOD_API_KEY` en el cliente. Limitá el permiso de la clave a ese endpoint. Mantené ambos secretos fuera del repositorio, la línea de comandos, la imagen y el navegador.
2. Configurá cero workers activos, un máximo de uno y cinco segundos de espera antes del apagado.
3. Desplegá la imagen preparada con su comando predeterminado `python -m ocr.worker`. Usá `PORT=8000`, `PORT_HEALTH=8000`, `CUDA_MODULE_LOADING=EAGER` y `GET /ping` para comprobar que esté lista. La prueba de Runpod usó la [imagen oficial sin conexión de PaddleOCR](https://www.paddleocr.ai/latest/en/version3.x/pipeline_usage/PaddleOCR-VL.html) con el código del worker suministrado de forma privada. La imagen alternativa de este repositorio no se compiló en esa prueba.
4. Desde el cliente, reemplazá `ID_DEL_ENDPOINT` por el identificador del servicio y hacé una primera prueba con dos solicitudes, una por formato.

```sh
python -m tests.benchmark_ocr --mode endpoint --endpoint-id ID_DEL_ENDPOINT --repeat 0
```

Este modo consume saldo. Para calcular el costo por documento, sumá los cargos de GPU y almacenamiento de la prueba y dividí el total por los documentos procesados. Revisá el [tiempo facturado](https://docs.runpod.io/serverless/pricing), incluida la carga de los modelos y la espera antes del apagado. Al finalizar, comprobá que no queden workers activos y eliminá los recursos que hayas creado solo para la prueba.

Como estimación, a USD 0,58 por hora, 35 segundos de GPU cuestan USD 0,0056. Un disco temporal de 30 GB facturado por un intervalo de cinco minutos a USD 0,10 por GB al mes suma aproximadamente USD 0,00035. La facturación se hace por tiempo de servicio. Varias solicitudes consecutivas pueden compartir el arranque y el mismo intervalo de disco. No se necesita un volumen persistente.

## Conectar la instalación de Windows

1. Prepará los modelos locales y la interfaz actualizada con los pasos del [README](../README.md). Instalá también `httpx>=0.28,<1` en el entorno del servidor. Probá el endpoint con la factura ficticia y verificá la lectura después de que el servicio se apague.
2. En el servidor, prepará una carpeta de configuración fuera del sitio web y del repositorio. Permití el acceso de lectura solo a la cuenta del servicio, SYSTEM y los administradores. Cifrá localmente con DPAPI en modo `LocalMachine` un objeto JSON UTF-8 con los campos `endpoint` (solo el identificador), `key` (clave restringida) y `token` (secreto original). Guardá solo los bytes cifrados en `settings.bin`. La protección de los permisos de archivo es esencial, porque la clave de DPAPI corresponde a toda la máquina.
3. En el script de inicio del servicio, pasá esa ruta a `serve(8765, office_settings=ruta_de_configuración)`. El [lector de configuración](office.py) no expone las credenciales al navegador. Conservá el acceso local y el enlace cifrado de la red. No publiques el puerto de Folio.
4. Reiniciá el servicio cuando esté libre, comprobá la salud en `/api/health` y verificá los avisos antes de escanear. La salud confirma que los modelos locales están instalados. Para comprobar la GPU, verificá `provider: runpod` en una respuesta de prueba de `/api/ocr`. En caso de error externo se devuelve `provider: local`. La espera de lectura de cada solicitud remota es de hasta 110 segundos por período sin respuesta, además de la conexión y la subida.
5. Para volver al modo local, quitá el argumento `office_settings`, reiniciá el servicio una vez libre y recargá las pestañas después de guardar. Para retirar el servicio externo, revocá su clave y eliminá el endpoint desde Runpod.

## Cómo comparar los resultados

El programa escribe el informe JSON en la salida estándar. Guardá una copia por ejecución y compará las huellas SHA-256 de los archivos de entrada.

- `first_result_s` mide el tiempo hasta el primer JPG. En CPU y GPU incluye `worker_startup_s`, pero excluye la preparación del Pod y la descarga de la imagen. En modo `endpoint` incluye la red. Verificá en Runpod si el servicio estaba apagado antes de clasificar la medición como arranque en frío.
- `--repeat 0` procesa un JPG y un PDF. Con `--repeat 3` se hacen ocho solicitudes en total. `repeat_median_s` muestra la mediana de las tres repeticiones posteriores por formato.
- `passed` exige que cada lectura conserve los siete valores esperados, al menos un recuadro válido y la vista previa. Revisá también los campos `missing`, `blocks` y `boxes` antes de comparar tiempos.
