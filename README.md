# Folio

Folio helps Paraguayan notarial offices draft board minutes for vehicle purchases and public deeds offline, with a live preview and editable Word export. The interface is in Spanish.

**[Try the live demo](https://jkkma.github.io/folio/)** · [Download Folio.html](Folio.html) · [Guía en español](docs/README.es.md)

The demo is for drafting and export with fictional data. Scanning requires the local launcher and separately installed models.

![Folio's vehicle purchase minutes editor and live preview, showing fictional meeting data](docs/assets/folio-example.png)

## Try the example offline

Download [Folio.html](Folio.html) using GitHub's download button and open the file in a browser. The editor and Word export need no installation or internet connection.

1. Under **Reunión**, change **Razón social** (company name) and see the preview update.
2. Open **Vehículo**, then **Pegar mensaje**. Choose **Probar con un mensaje de ejemplo** and **Detectar datos**. Select the suggestions and choose **Aplicar selección**. The example changes the vehicle to a used 2024 Nissan Frontier for Gs. 195,000,000.
3. Review **Asistentes** (attendees), **Decisión** (decision and signing authority), and **Revisión** (outstanding items). Choose **Descargar Word** to export an editable document. If the app flags outstanding items, review them or confirm **Descargar borrador**.
4. To continue later, use **Archivo → Guardar borrador** and reopen the JSON through **Archivo → Abrir borrador**. **Nueva acta** starts a blank draft. Select **Escritura pública** to draft a deed instead.

See the [full Spanish guide](docs/README.es.md) for the deed editor, local scanning setup and the optional office deployment.

## How it works

- [Vehicle extraction](src/vehicle.js) uses local rules on pasted or recognized text. Users choose which suggestions replace existing values. For scanned documents, conflicting values are flagged for manual entry, and valid OCR coordinates can link a suggestion to its source block. See the [vehicle tests](tests/vehicle.test.cjs).
- [Word generation](src/word.js) writes the DOCX layout, including page dimensions, margins and exact line spacing. The screen preview is approximate, and Word determines final pagination. [Export tests](tests/word.cjs) inspect generated documents.
- The optional Python [OCR service](ocr/server.py) uses a single worker for CPU inference with PaddleOCR-VL. The WebGPU path prepares pages locally and uses PP-OCRv5 with ONNX Runtime Web in a compatible browser. [Document limits](ocr/document.py) and [OCR tests](tests/test_ocr.py) cover input handling. Recognition and formatting suggestions need human review.
- Vue and Vite produce a [self-contained HTML file](Folio.html), making offline distribution simple. Interface changes require rebuilding the file. See [build configuration](vite.config.js) and [assembly](build.cjs).

## Privacy and review

The standalone editor processes content on the device. Drafts are unencrypted JSON files, so store them appropriately and keep client documents out of the repository. Optional local scanning requires a separate installation and model downloads, after which it can work offline. A separately configured [Runpod option](ocr/RUNPOD.md) sends full page images over the internet, including visible signatures and personal data, and is not part of the default offline workflow.

Folio prepares drafts for professional review. Compare extracted vehicle identifiers and amounts with the source, and have the notarial office review the text, decisions and signing authority before use. Test with fictional data.

## Develop and test

With Node.js 22.12 or later and npm, run from the repository root

```sh
npm ci
npm run build
npx playwright install chromium
npm test
```

`npm run dev` starts the development interface. For the model-free Python service tests, use Python 3.12 in a separate environment

```sh
python3.12 -m venv .venv/folio-tests
.venv/folio-tests/bin/python -m pip install -r requirements-test.txt
.venv/folio-tests/bin/python -m unittest discover -s tests -v
```

The JavaScript test suite rebuilds the standalone file and covers the editing workflow, Word export and browser interactions. Set `CHROMIUM_PATH` if using a system Chromium. The [CI workflow](.github/workflows/checks.yml) also runs model-free Python tests. The [Spanish guide](docs/README.es.md#desarrollo) covers optional OCR setup and real recognition tests that require models.
