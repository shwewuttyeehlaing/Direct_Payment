// 08-Dec-26  ShweWYH
// node tools/import-suppliers.mjs   (master doc\DirectPaymentRequest(SupplierPayment)_List.csv -> src/suppliers.json)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CSV = path.resolve(HERE, '..', '..', 'master doc', 'DirectPaymentRequest(SupplierPayment)_List.csv')
const OUT = path.resolve(HERE, '..', 'src', 'suppliers.json')

const text = fs.readFileSync(CSV, 'utf8').replace(/^﻿/, '')
const rows = []
for (const line of text.split(/\r?\n/).slice(1)) {
  if (!line.trim()) continue
  const cells = [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim())
  const [name, comtype] = cells
  const type = { local: 'LOCAL', foreign: 'IMPORT', import: 'IMPORT' }[String(comtype).toLowerCase()]
  if (!name || !type) { console.warn('skipped:', line); continue }
  rows.push({ name, type })
}
const seen = new Set()
const list = rows.filter((r) => !seen.has(r.name) && seen.add(r.name))
  .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
fs.writeFileSync(OUT, JSON.stringify(list, null, 1) + '\n')
console.log(`${list.length} suppliers (${list.filter((r) => r.type === 'LOCAL').length} local, ${list.filter((r) => r.type === 'IMPORT').length} import) -> ${OUT}`)
