const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDocument } = require('../src/vehicle.js')

const page = (...blocks) => ({
  image: 'data:image/png;base64,',
  width: 800,
  height: 1000,
  blocks: blocks.map(block => typeof block === 'string' ? { text: block, bbox: null } : block),
})
const source = (page, block) => ({ page, block })

test('reads a vehicle quote with boxed label/value and inline OCR text', () => {
  const found = parseDocument([page(
    'PRESUPUESTO\nFecha de emisión: 12/12/2026',
    'Tipo de vehículo: Camioneta',
    { text: 'Marca:', bbox: [10, 20, 60, 36] },
    { text: 'Toyota', bbox: [62, 21, 110, 37] },
    'Modelo: Hilux SRV\nAño de fabricación: 2024\nCondición: Usada',
    'Chapa: ABCD-007\nN.º de chasis: JTDBR32E700001234',
    'Vendedor: Río Níspero & Cía. S.A.',
    'Entrega inicial: Gs. 25.000.000\nCuota: Gs. 5.000.000\nIVA: Gs. 16.818.182',
    'Precio de compra: Gs. 185.000.000,00\nForma de pago: A crédito',
  )])
  assert.deepEqual(found.fields, {
    kind: 'Camioneta', make: 'Toyota', model: 'Hilux SRV', year: '2024',
    state: 'Usado', plate: 'ABCD-007', vin: 'JTDBR32E700001234',
    seller: 'Río Níspero & Cía. S.A.', price: '185.000.000', currency: 'PYG', pay: 'A crédito',
  })
  assert.deepEqual(found.sources.make, source(0, 3))
  assert.deepEqual(found.sources.vin, source(0, 5))
  assert.deepEqual(found.sources.price, source(0, 8))
  assert.deepEqual(found.conflicts, [])
})

test('reads paired and column-header table text, including currencies on a separate row', () => {
  const found = parseDocument([page('', 'Ficha del vehículo'), page(
    'Marca\tModelo\tAño\tChasis\nNissan\tKicks\t2025\tNK25-000045',
    'Matrícula\t007 ABCD\nMoneda\tDólares estadounidenses',
    'Precio total\t24 000,5\nCondición de venta\tContado',
  )])
  assert.deepEqual(found.fields, {
    make: 'Nissan', model: 'Kicks', year: '2025', vin: 'NK25-000045',
    plate: '007 ABCD', currency: 'USD', price: '24.000,50', pay: 'Al contado',
  })
  assert.deepEqual(found.sources.year, source(1, 0))
  assert.deepEqual(found.sources.price, source(1, 2))
  assert.deepEqual(found.sources.currency, source(1, 1))
})

test('omits unsupported, incomplete and markup-looking values', () => {
  const result = parseDocument([page(
    'Fecha: 06/01/2026\nFecha de compra: 2026',
    'Marca: <b>Toyota</b>\nModelo:',
    'VIN: JTDBR32E7O0001234',
    'Chapa: ABCD-O07',
    'Vendedor: <script>x</script>',
    'Anticipo: Gs. 50.000.000\nCuotas: US$ 300\nTotal de IVA: Gs. 70.000',
    'Precio: 19.800',
  )])
  assert.deepEqual(result, { fields: {}, sources: {}, conflicts: [] })
  assert.deepEqual(parseDocument(null), result)
})

test('accepts an invoice total and omits a receipt total', () => {
  const facture = parseDocument([page(
    'FACTURA ELECTRÓNICA\nFecha: 26/04/2026',
    'Marca: Kia; Modelo: Rio',
    'Total IVA: Gs. 5.000.000; Total factura: Gs. 55.000.000',
  )])
  assert.equal(facture.fields.price, '55.000.000')
  assert.equal(facture.fields.year, undefined)
  const receipt = parseDocument([page(
    'RECIBO\nMarca: Kia\nModelo: Rio\nPor entrega inicial\nTotal: ₲ 25.000.000',
  )])
  assert.equal(receipt.fields.price, undefined)
  assert.equal(receipt.fields.currency, undefined)
})

test('withholds conflicting values and keeps provenance of agreeing values', () => {
  const found = parseDocument([page(
    'Marca: Nissan\nAño: 2024/2025\nChapa: ABCD 100\nPrecio: USD 27.000',
  ), page(
    'Marca: NISSAN\nChapa: ABCD-100\nPrecio: USD 28.000',
  )])
  assert.deepEqual(found.fields, { make: 'Nissan', plate: 'ABCD 100', currency: 'USD' })
  assert.deepEqual(found.conflicts.sort(), ['price', 'year'])
  assert.deepEqual(found.sources.plate, source(0, 0))

  const currency = parseDocument([page('Moneda: guaraníes', 'Precio: US$ 29.000')])
  assert.deepEqual(currency.fields, {})
  assert.deepEqual(currency.conflicts.sort(), ['currency', 'price'])
})

test('detects different values in consecutive rows of a vehicle table', () => {
  const result = parseDocument([page('Marca\tModelo\tAño\nToyota\tCorolla\t2022\nToyota\tHilux\t2023')])
  assert.deepEqual(result.fields, { make: 'Toyota' })
  assert.deepEqual(result.conflicts.sort(), ['model', 'year'])
})

test('recognizes observed OCR year labels on a page with corroborating vehicle fields', () => {
  const describe = text => text === 'Toyota Hilux' ? { make: 'Toyota', model: 'Hilux' } : {}
  for (const label of ['Aºo', 'Aio']) {
    const found = parseDocument([page('Vehículo: Toyota Hilux', `${label}: 2025`, 'Precio total: USD 45.000')], describe)
    assert.deepEqual(found.fields, { make: 'Toyota', model: 'Hilux', year: '2025', price: '45.000,00', currency: 'USD' })
    assert.deepEqual(found.sources.year, source(0, 1))
    assert.deepEqual(parseDocument([page('Marca: Toyota', `${label}: 2O24`)]).fields, { make: 'Toyota' })
  }
})

test('does not treat OCR year aliases in administrative dates as vehicle years', () => {
  for (const label of ['Aºo', 'Aio']) {
    const administrative = page('Fecha de emisión: 27/04/2025', `${label}: 2025`, 'Precio: USD 45.000')
    const identified = page('Marca: Toyota', 'Modelo: Hilux', 'Fecha de emisión: 27/04/2025', `${label} de emisión: 2025`)
    assert.equal(parseDocument([administrative]).fields.year, undefined)
    assert.equal(parseDocument([administrative, identified]).fields.year, undefined)
    assert.equal(parseDocument([identified]).fields.year, undefined)
  }
})

test('omits distant unrelated boxes and conflicting alternatives', () => {
  const found = parseDocument([page(
    { text: 'Marca', bbox: [10, 10, 80, 30] },
    { text: 'Texto fuera de la fila', bbox: [380, 550, 600, 580] },
    'Condición: Usado / 0 km\nChapa: ABCD-999 o ABCD-998',
  )])
  assert.deepEqual(found.fields, {})
  assert.deepEqual(found.conflicts.sort(), ['plate', 'state'])
})
