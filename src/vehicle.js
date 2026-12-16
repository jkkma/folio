const ocrYearLabels = ['aºo', 'aio']
const fieldLabels = {
  kind: ['tipo de vehículo', 'clase de vehículo', 'tipo', 'clase'],
  make: ['marca del vehículo', 'marca'],
  model: ['modelo del vehículo', 'modelo'],
  year: ['año de fabricación', 'año del vehículo', 'año de modelo', 'año modelo', 'año fab.', 'año', ...ocrYearLabels],
  state: ['condición del vehículo', 'estado del vehículo', 'condición', 'estado'],
  plate: ['número de chapa', 'número de matrícula', 'chapa', 'matrícula', 'patente', 'placa'],
  vin: ['número de chasis', 'número de chassis', 'número de bastidor', 'nro. de chasis', 'n.º de chasis', 'n° de chasis', 'nº de chasis', 'nº chasis', 'chasis/vin', 'chasis', 'chassis', 'bastidor', 'vin'],
  seller: ['razón social del vendedor', 'nombre del vendedor', 'empresa vendedora', 'vendedor', 'vendedora', 'proveedor', 'proveedora', 'emisor'],
  price: ['precio de compra', 'precio de venta', 'precio del vehículo', 'precio total', 'valor del vehículo', 'valor de venta', 'precio'],
  total: ['total de la factura', 'total factura', 'total general', 'total a pagar', 'importe total', 'monto total', 'total'],
  currency: ['moneda de la operación', 'moneda'],
  pay: ['forma de pago', 'condición de pago', 'condiciones de pago', 'modalidad de pago', 'condición de venta', 'pago'],
  vehicle: ['descripción del vehículo', 'vehículo'],
  ignored: [
    'precio unitario', 'total iva', 'total impuestos', 'total cuotas', 'total de cuotas', 'total anticipo',
    'total de anticipo', 'total entrega', 'total de entrega', 'total financiado', 'total abonado',
    'total pagado', 'total saldo', 'monto total financiado', 'importe total financiado', 'saldo a pagar',
    'fecha de emisión', 'fecha de compra', 'fecha de expedición', 'año de emisión', 'fecha',
    'cliente', 'comprador', 'compradora', 'razón social', 'titular', 'domicilio', 'dirección', 'ciudad',
    'ruc', 'cédula', 'teléfono', 'color', 'motor', 'combustible', 'kilometraje', 'cantidad', 'descripción',
    'subtotal', 'sub total', 'anticipo', 'seña', 'entrega inicial', 'entrega', 'cuotas', 'cuota',
    'saldo', 'iva', 'impuestos', 'descuento', 'intereses', 'gastos', 'importe', 'observaciones',
  ],
}

const clean = text => text.trim().replace(/\s+/g, ' ')
const fold = text => text.toLowerCase().replace(/[áéíóúüñ]/g, c => 'aeiouun'['áéíóúüñ'.indexOf(c)])
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const limit = { kind: 55, make: 48, model: 64, seller: 150 }
const labels = new Map(Object.entries(fieldLabels).flatMap(([key, aliases]) =>
  aliases.map(alias => [fold(alias), key])))
const alternatives = [...labels.keys()].sort((a, b) => b.length - a.length).map(escapeRegex).join('|')
const leadingLabel = new RegExp(`^(${alternatives})(?=$|[\\s:=])\\s*[:=]?\\s*`)
const inlineLabel = new RegExp(`[\\s;,|]+(${alternatives})\\s*[:=]\\s*`, 'g')

function splitCell(cell) {
  const text = clean(cell)
  const folded = fold(text)
  const first = leadingLabel.exec(folded)
  if (!first) return []
  const tags = [first, ...folded.slice(first[0].length).matchAll(inlineLabel)]
  return tags.map((match, index) => {
    const offset = index === 0 ? 0 : first[0].length
    const end = tags[index + 1]?.index
    return {
      key: labels.get(match[1]),
      label: match[1],
      text: text.slice(offset + match.index + match[0].length, end === undefined ? undefined : first[0].length + end).trim(),
    }
  })
}

function pageRows(page) {
  return (page?.blocks ?? []).flatMap((block, index) =>
    typeof block?.text !== 'string' ? [] : block.text.normalize('NFC').split(/\r\n?|\n/).filter(line => line.trim())
      .map(line => ({ block: index, bbox: block.bbox, cells: line.split('\t').map(cell => ({ text: clean(cell), records: splitCell(cell) })) })))
}

function nearby(labelRow, valueRow) {
  if (labelRow.block === valueRow.block) return true
  const boxes = [labelRow.bbox, valueRow.bbox]
  if (!boxes.every(box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite))) return true
  const [[left, top, right, bottom], [x0, y0, x1, y1]] = boxes
  const h = Math.max(bottom - top, y1 - y0, 1)
  const sameLine = Math.min(bottom, y1) > Math.max(top, y0) && x0 >= left
  const nextLine = y0 >= top && y0 - bottom <= 3 * h && Math.min(right, x1) > Math.max(left, x0)
  return sameLine || nextLine
}

function pageRecords(rows) {
  const records = []
  const add = (record, text, block) => {
    if (text && record.key !== 'ignored') records.push({ ...record, text, block })
  }
  for (const [index, row] of rows.entries()) {
    const { cells, block } = row
    const header = cells.length > 1 && cells.every(cell => cell.records.length === 1 && !cell.records[0].text)
    if (header) {
      for (let next = index + 1; next < rows.length; next++) {
        const data = rows[next]
        if (data.cells.length !== cells.length || data.cells.some(cell => cell.records.length)) break
        cells.forEach((cell, column) => add(cell.records[0], data.cells[column].text, data.block))
      }
      continue
    }
    for (const [column, cell] of cells.entries()) {
      for (const record of cell.records) {
        if (record.text) add(record, record.text, block)
        else if (cell.records.length === 1) {
          const adjacent = cells[column + 1]
          const following = cells.length === 1 && rows[index + 1]?.cells.length === 1 ? rows[index + 1] : null
          if (adjacent && !adjacent.records.length) add(record, adjacent.text, block)
          else if (following && nearby(row, following) && !following.cells[0].records.length) add(record, following.cells[0].text, following.block)
        }
      }
    }
  }
  return records
}

const kinds = {
  automovil: 'Automóvil', auto: 'Automóvil', camioneta: 'Camioneta', camion: 'Camión',
  furgon: 'Furgón', motocicleta: 'Motocicleta', moto: 'Motocicleta', utilitario: 'Utilitario',
  omnibus: 'Ómnibus', minibus: 'Minibús', suv: 'SUV', sedan: 'Sedán',
  'pick-up': 'Camioneta', pickup: 'Camioneta', hatchback: 'Hatchback',
}
const moneyUnit = '(₲|pyg|g(?:s)?\\.?|guaranies|usd|us\\$|u\\$s|dolares(?: estadounidenses)?)'
const currencyOnly = new RegExp(`^${moneyUnit}$`)
const moneyPattern = new RegExp(`^(?:${moneyUnit}\\s*)?(\\d{1,3}(?:\\.\\d{3})+|\\d{1,3}(?: \\d{3})+|\\d+)(?:,(\\d{1,2}))?(?:\\s*${moneyUnit})?$`)
const currencyCode = unit => /^(?:u|dolares)/.test(unit) ? 'USD' : 'PYG'
const plateValue = /^[a-z]{3,4}[ -]?\d{3,4}$|^\d{3,4}[ -]?[a-z]{3,4}$/i
const modernVin = /^[a-hj-npr-z\d]{17}$/i
const legacyChassis = /^[a-z\d]{2,}(?:-[a-z\d]+)*$/i
const yearValue = text => /^\d{4}$/.test(text) && +text >= 1886 && +text <= new Date().getFullYear() + 2

function valueOf({ key, label, text }) {
  const folded = fold(text)
  if (!text || /^(?:sin datos?|sin chapa|sin matricula|no (?:consta|aplica)|por confirmar|n\/?d|n\/?a)$/i.test(folded)) return ''
  if (key === 'kind') return Object.hasOwn(kinds, folded) ? kinds[folded] : ''
  if (key === 'year') return yearValue(text) ? text : ''
  if (key === 'plate') return plateValue.test(text) ? text.toUpperCase() : ''
  if (key === 'vin') {
    if (label.includes('vin') || /^[a-z\d]{17}$/i.test(text)) return modernVin.test(text) && /\d/.test(text) ? text.toUpperCase() : ''
    return text.length >= 6 && text.length <= 40 && legacyChassis.test(text) && /\d/.test(text) && !/^\d+-/.test(text) ? text.toUpperCase() : ''
  }
  if (key === 'state') {
    if (/^(?:0\s*km|cero kilometros|nuev[oa](?: sin uso)?|sin uso)$/.test(folded)) return '0 km'
    if (/^(?:usad[oa]|seminuev[oa]|(?:de )?segunda mano)$/.test(folded)) return 'Usado'
  }
  if (key === 'pay') {
    if (/^(?:al )?contado$|^(?:en )?efectivo$/.test(folded)) return 'Al contado'
    if (/^(?:a )?credito$|^(?:en )?cuotas$|^financiad[oa]$/.test(folded)) return 'A crédito'
    if (/^a convenir$/.test(folded)) return 'A convenir'
    if (/^otra modalidad$/.test(folded)) return 'Otra modalidad'
  }
  if (key === 'currency') return currencyOnly.test(folded) ? currencyCode(folded) : ''
  if (/^\d{1,4}(?:[/-]\d{1,4}){2}$/.test(text)) return ''
  if (Object.hasOwn(limit, key) && text.length <= limit[key] && /[\p{L}\d]/u.test(text) &&
      !/[<>\u0000-\u001f\u007f]/.test(text) && !/^(?:factura|recibo|presupuesto|cotizacion|comprobante)\b/.test(folded) &&
      (key === 'model' || /\p{L}/u.test(text))) return text
  return ''
}

function vehiclePrice(text, currency) {
  const match = fold(text).match(moneyPattern)
  if (!match) return null
  const [, before, amount, cents, after] = match
  if (before && after && currencyCode(before) !== currencyCode(after)) return null
  const unit = before || after
  const code = unit ? currencyCode(unit) : currency
  const whole = Number(amount.replace(/[. ]/g, ''))
  if (!code || whole > 9999999999999 || (whole === 9999999999999 && +cents > 0) ||
      (!whole && !+cents) || (code === 'PYG' && +cents > 0)) return null
  const price = new Intl.NumberFormat('es-PY', { useGrouping: 'always' }).format(whole)
  const decimal = code === 'USD' ? ',' + (cents || '').padEnd(2, '0') : ''
  return { price: price + decimal, currency: code, explicit: Boolean(unit) }
}

export function parseDocument(pages, parseVehicle) {
  const candidates = new Map()
  const result = { fields: {}, sources: {}, conflicts: [] }
  const add = (key, value, source) => {
    if (!value) return
    if (!candidates.has(key)) candidates.set(key, new Map())
    const values = candidates.get(key)
    const comparable = key === 'plate' ? value.replace(/[ -]/g, '') : value.toLowerCase()
    if (!values.has(comparable)) values.set(comparable, { value, source })
  }

  for (const [page, input] of (pages ?? []).entries()) {
    const rows = pageRows(input)
    const records = pageRecords(rows)
    const declared = records.filter(record => record.key === 'currency' && valueOf(record))
    const codes = new Set(declared.map(valueOf))
    const hasVehicle = records.some(record => ['make', 'model', 'vin', 'plate', 'vehicle'].includes(record.key))
    const descriptions = new Map()
    if (parseVehicle) {
      for (const record of records) {
        if (record.key === 'vehicle') descriptions.set(record, parseVehicle(record.text))
      }
    }
    const corroboratedVehicle = records.some(record =>
      ['kind', 'make', 'model', 'vin', 'plate'].includes(record.key) && valueOf(record)
    ) || [...descriptions.values()].some(description => description.make && description.model)
    const pageText = fold(rows.map(row => row.cells.map(cell => cell.text).join(' ')).join('\n'))
    const invoice = /(?:^|\n)\s*(?:factura|proforma|presupuesto|cotizacion)\b/.test(pageText)
    const paymentDocument = /(?:^|\n)\s*(?:recibo|comprobante de pago|plan de (?:pagos|cuotas)|saldo a pagar)\b/.test(pageText)
    for (const record of records) {
      const { key, label, text, block } = record
      if (key === 'year' && ocrYearLabels.includes(label) && !corroboratedVehicle) continue
      const source = { page, block }
      if (key === 'price' || key === 'total') {
        if (paymentDocument || (key === 'total' && !(invoice && hasVehicle))) continue
        const money = vehiclePrice(text, codes.size === 1 ? [...codes][0] : '')
        if (!money) continue
        add('price', money.price, source)
        add('currency', money.currency, money.explicit ? source : { page, block: declared[0].block })
      } else if (descriptions.has(record)) {
        // The message parser supplies descriptive hints only for an explicitly identified vehicle.
        const parsed = descriptions.get(record)
        for (const field of ['kind', 'make', 'model', 'state']) {
          if (parsed[field]) add(field, valueOf({ key: field, text: parsed[field] }), source)
        }
      } else if (['year', 'plate', 'vin', 'state', 'pay'].includes(key) && /\s*(?:\/|\s+o\s+)\s*/i.test(text)) {
        const options = text.split(/\s*(?:\/|\s+o\s+)\s*/i).map(text => valueOf({ key, label, text }))
        if (options.every(Boolean)) for (const option of options) add(key, option, source)
      } else if (key === 'year' && /^\d{4}\s*[–-]\s*\d{4}$/.test(text)) {
        const years = text.match(/\d{4}/g)
        if (years.every(yearValue)) for (const year of years) add(key, year, source)
      } else {
        add(key, valueOf(record), source)
      }
    }
  }

  for (const [key, values] of candidates) {
    if (values.size > 1) result.conflicts.push(key)
    else {
      const [{ value, source }] = values.values()
      result.fields[key] = value
      result.sources[key] = source
    }
  }
  if (result.conflicts.includes('currency') && result.fields.price) {
    delete result.fields.price
    delete result.sources.price
    result.conflicts.push('price')
  }
  return result
}
