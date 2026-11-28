/**
 * Wisconsin 2026 (2026 Form 1, Schedules SB, AD, CR, OS, WD and the Form 1 instructions): the 2026 brackets (every row
 * of the 2026 tax table), the 2026 Standard Deduction Table, and the packet with the fields moved to the 2026 lines.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import * as lib from 'pdf-lib'
import { computeReturn } from '../engine/compute.ts'
import { emptyDependent, emptyReturn, emptyW2 } from '../engine/model.ts'
import type { TaxReturnInput, WiInput } from '../engine/model.ts'
import { computeWisconsin, wiStandardDeduction, wiTax } from '../engine/wi2025.ts'
import { stateDraft, stateReady } from '../engine/rules.ts'
import { buildWiPacket } from './wi2025.ts'
import { buildPdf, fillForm } from './fill.ts'
import type { FillProblem } from './fill.ts'

const formsDir = new URL('../../public/forms/2026/', import.meta.url)
const load = (file: string): Promise<Uint8Array> => readFile(new URL(file, formsDir))
const w2 = (wages: number, owner: 'taxpayer' | 'spouse' = 'taxpayer') =>
  ({ ...emptyW2(owner), employer: 'Acme', wages, socialSecurityWages: wages, medicareWages: wages, socialSecurityWithheld: wages * 0.062, medicareWithheld: wages * 0.0145 })
const base = (year: 2025 | 2026, patch: Partial<TaxReturnInput>): TaxReturnInput => {
  const r = emptyReturn()
  return {
    ...r, taxYear: year, filingStatus: 'single', residentState: 'WI',
    taxpayer: { ...r.taxpayer, firstName: 'Pat', lastName: 'Doe', ssn: '123456789', age: 40 },
    spouse: { ...r.spouse, firstName: 'Sam', lastName: 'Doe', ssn: '987654321', age: 40 },
    contact: { ...r.contact, street: '1 State St', city: 'Madison', state: 'WI', zip: '53703', phone: '608-555-0100' },
    ...patch
  }
}
const run = (ret: TaxReturnInput, w: Partial<WiInput> = {}) => {
  const x = { ...ret, wi: { ...ret.wi, ...w } }
  const res = computeReturn(x)
  return { wi: computeWisconsin(x, res), res, ret: x }
}

test('2026: Wisconsin is on as a draft', () => {
  assert.equal(stateReady('WI', 2026), true)
  assert.equal(stateDraft('WI', 2026), true)
})

test('2026 tax: every row of the tax table and the Tax Computation Worksheet', async () => {
  const rows: number[][] = JSON.parse(await readFile(new URL('../engine/wi2026-tax-table.json', import.meta.url), 'utf8'))
  assert.equal(rows.length, 1002)
  for (const [lo, , single, mfj, mfs] of rows) assert.deepEqual([wiTax(lo, 'single', 2026), wiTax(lo, 'mfj', 2026), wiTax(lo, 'mfs', 2026), wiTax(lo, 'hoh', 2026)], [single, mfj, mfs, single], `row ${lo}`)
  assert.equal(wiTax(28653, 'mfj', 2026), 1079) // the instructions' example
  assert.equal(wiTax(200000, 'single', 2026), Math.round(200000 * 0.053 - 603.54))
  assert.equal(wiTax(500000, 'mfj', 2026), Math.round(500000 * 0.0765 - 11230))
  assert.equal(wiTax(250000, 'mfs', 2026), Math.round(250000 * 0.0765 - 5615.16))
})

test('2026 Standard Deduction Table', () => {
  const s = (x: number, st: 'single' | 'mfj' | 'mfs' | 'hoh') => { computeReturn(base(2026, {})); return wiStandardDeduction(x, st) }
  assert.equal(s(10000, 'single'), 13960)
  assert.equal(s(10000, 'mfj'), 25840)
  assert.equal(s(10000, 'hoh'), 18030)
  assert.equal(s(43200, 'mfs'), 6451)
  assert.equal(s(159600, 'mfj'), 19)
  assert.equal(s(159700, 'mfj'), 0)
})

test('2026 packet: Form 1 fields on the 2026 lines', async () => {
  const kid = { ...emptyDependent(), name: 'Kid Doe', relationship: 'Son', age: 8, ssn: '111223333', monthsLivedWithYou: 12, childRelationship: true }
  const a = w2(45000); const b = w2(38000, 'spouse')
  const ret = base(2026, {
    filingStatus: 'mfj', w2s: [a, b], dependents: [kid], deductionChoice: 'itemized',
    itemized: { ...emptyReturn().itemized, mortgageInterest: 22000, realEstateTax: 6000, charityCash: 4000, medical: 9000 }
  })
  const { wi, res, ret: x } = run(ret, { w2: { [a.id]: { ein: '39-1234567', stateId: '', stateIncome: null, stateTax: 1500 }, [b.id]: { ein: '39-7654321', stateId: '', stateIncome: null, stateTax: 1200 } }, propertyTaxes: 6000 })
  assert.equal(wi.lines['8'], wiStandardDeduction(wi.lines['7'], 'mfj'))
  assert.ok(wi.lines['18'] > 0, 'married couple credit')
  const packet = buildWiPacket(x, res, wi)
  const problems: FillProblem[] = []
  for (const f of packet.forms.filter((y) => y.file.endsWith('.pdf'))) await fillForm(lib, await load(f.file), { ...f }, problems)
  assert.deepEqual(problems, [])
  const { bytes, problems: p2 } = await buildPdf(lib, packet.forms, load, '2026 Wisconsin Form 1 (draft)')
  assert.deepEqual(p2, [])
  if (process.env.WRITE_PDF) await writeFile(process.env.WRITE_PDF, bytes)
})

test('the Wisconsin 2026 forms are labeled 2026', async () => {
  for (const f of ['wi1.pdf', 'wi-sb.pdf', 'wi-ad.pdf', 'wi-cr.pdf', 'wi-os.pdf', 'wi-wd.pdf']) {
    const doc = await lib.PDFDocument.load(await load(f))
    assert.match(doc.getTitle() ?? '', /^2026 Wisconsin /)
  }
})
