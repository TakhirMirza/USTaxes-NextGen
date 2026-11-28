/**
 * Illinois 2026 (IDOR's draft IL-1040, Schedule M and IL-1040 instructions): the $2,925 exemption and the packet on the
 * drafts in public/forms/2026, where the 2025 fields were placed on the 2026 lines.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import * as lib from 'pdf-lib'
import { computeReturn } from '../engine/compute.ts'
import { emptyDependent, emptyReturn, emptyW2 } from '../engine/model.ts'
import type { IlInput, TaxReturnInput } from '../engine/model.ts'
import { computeIllinois } from '../engine/il2025.ts'
import { stateDraft, stateReady } from '../engine/rules.ts'
import { buildIlPacket } from './il2025.ts'
import { buildPdf, fillForm } from './fill.ts'
import type { FillProblem } from './fill.ts'

const formsDir = new URL('../../public/forms/2026/', import.meta.url)
const load = (file: string): Promise<Uint8Array> => readFile(new URL(file, formsDir))
const person = { ...emptyReturn().taxpayer, firstName: 'Test', lastName: 'Payer', ssn: '123456789', age: 35 }
const w2 = (wages: number, owner: 'taxpayer' | 'spouse' = 'taxpayer') =>
  ({ ...emptyW2(owner), employer: 'Acme', wages, socialSecurityWages: wages, medicareWages: wages, socialSecurityWithheld: wages * 0.062, medicareWithheld: wages * 0.0145 })
const base = (year: 2025 | 2026, patch: Partial<TaxReturnInput> = {}, il: Partial<IlInput> = {}): TaxReturnInput => {
  const r = { ...emptyReturn(), taxYear: year, residentState: 'IL', taxpayer: { ...person }, spouse: { ...person, firstName: 'Pat', ssn: '987654321' }, contact: { ...emptyReturn().contact, street: '1 State St', city: 'Chicago', state: 'IL', zip: '60601' }, ...patch }
  return { ...r, il: { ...r.il, ...il } }
}
const run = (ret: TaxReturnInput) => { const res = computeReturn(ret); return { il: computeIllinois(ret, res), res } }

test('2026: Illinois is on as a draft', () => {
  assert.equal(stateReady('IL', 2026), true)
  assert.equal(stateDraft('IL', 2026), true)
})

test('2026 exemption is $2,925; the rate stays 4.95%', () => {
  const { il } = run(base(2026, { w2s: [w2(50000)] }))
  assert.equal(il.lines['10'], 2925)
  assert.equal(il.lines['11'], 50000 - 2925)
  assert.equal(il.lines['12'], Math.round((50000 - 2925) * 0.0495))
  const mfj = run(base(2026, { filingStatus: 'mfj', w2s: [w2(60000), w2(40000, 'spouse')], dependents: [{ ...emptyDependent(), name: 'Kid Payer', relationship: 'Son', age: 6, ssn: '111223333', hasSsn: true, monthsLivedWithYou: 12, childRelationship: true }] })).il
  assert.equal(mfj.lines['10a'], 5850)
  assert.equal(mfj.lines['10d'], 2925)
  assert.equal(run(base(2025, { w2s: [w2(50000)] })).il.lines['10'], 2850)
  assert.equal(run(base(2026, { w2s: [w2(260000)] })).il.lines['10'], 0) // over $250,000
})

test('2026 packet: IL-1040, Schedule M and Schedule IL-E/EITC fill on the drafts', async () => {
  const ret = base(2026, {
    filingStatus: 'mfj', w2s: [w2(80000), w2(30000, 'spouse')],
    dependents: [{ ...emptyDependent(), name: 'Kid Payer', relationship: 'Son', age: 6, ssn: '111223333', hasSsn: true, monthsLivedWithYou: 12, childRelationship: true }]
  }, { withholding: 4000, useTaxTable: true, collegeSavings: 4000 })
  const { il, res } = run(ret)
  assert.ok(il.lines['7'] > 0)
  const packet = buildIlPacket(ret, res, il)
  assert.deepEqual(packet.forms.filter((f) => f.file.endsWith('.pdf')).map((f) => f.id), ['il1040', 'ilschm', 'ilschie'])
  assert.equal(packet.forms[2].values['Mutiplied total number of dependents'], '2925')
  const problems: FillProblem[] = []
  for (const f of packet.forms.filter((x) => x.file.endsWith('.pdf'))) await fillForm(lib, await load(f.file), { ...f }, problems)
  assert.deepEqual(problems, [])
  const { bytes, problems: p2 } = await buildPdf(lib, packet.forms, load, '2026 Illinois Form IL-1040 (draft)')
  assert.deepEqual(p2, [])
  if (process.env.WRITE_PDF) await writeFile(process.env.WRITE_PDF, bytes)
})

test('the Illinois 2026 drafts are labeled 2026 drafts and keep their fields', async () => {
  for (const f of ['il1040.pdf', 'ilschm.pdf', 'ilschie.pdf']) {
    const doc = await lib.PDFDocument.load(await load(f))
    assert.match(doc.getTitle() ?? '', /^2026 Illinois .*draft/)
    assert.ok(doc.getForm().getFields().length > 100, f)
  }
})

test('2026 Illinois Expanded EITC worksheet (age 19, no child) fills pages 3–4', async () => {
  const ret = base(2026, { taxpayer: { ...person, age: 19 }, w2s: [w2(9000)] })
  const { il, res } = run(ret)
  assert.equal(il.eitc.expanded, true)
  assert.equal(il.lines['29'], Math.round(il.eitc.federal * 0.2))
  const packet = buildIlPacket(ret, res, il)
  const ie = packet.forms.find((f) => f.id === 'ilschie')!
  const problems: FillProblem[] = []
  await fillForm(lib, await load(ie.file), { ...ie }, problems)
  assert.deepEqual(problems, [])
  if (process.env.WRITE_PDF2) { const { bytes } = await buildPdf(lib, [ie], load, 'IL-E'); await writeFile(process.env.WRITE_PDF2, bytes) }
})
