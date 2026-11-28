/**
 * Ohio 2026 (draft IT 1040 / SD 100 instructions, accurate as of November 10, 2026): one 2.75% rate over $26,050,
 * and the $500,000 MAGI limit for the exemption and the joint filing credit. The 2026 forms are not out yet, so Ohio
 * is calculation only for 2026: the figures are shown and no return is printed.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeReturn } from './compute.ts'
import { emptyReturn, emptyW2 } from './model.ts'
import type { TaxReturnInput } from './model.ts'
import { computeOhio, ohExemption, ohTax } from './oh2025.ts'
import { stateCalculationOnly, stateReady } from './rules.ts'

const person = { ...emptyReturn().taxpayer, firstName: 'Test', lastName: 'Payer', age: 35 }
const w2 = (wages: number, owner: 'taxpayer' | 'spouse' = 'taxpayer') =>
  ({ ...emptyW2(owner), employer: 'Acme', wages, socialSecurityWages: wages, medicareWages: wages, socialSecurityWithheld: Math.min(wages, 184500) * 0.062, medicareWithheld: wages * 0.0145 })
const base = (year: 2025 | 2026, patch: Partial<TaxReturnInput> = {}): TaxReturnInput =>
  ({ ...emptyReturn(), taxYear: year, residentState: 'OH', taxpayer: { ...person }, spouse: { ...person, firstName: 'Pat' }, ...patch })
const oh = (ret: TaxReturnInput) => computeOhio(ret, computeReturn(ret))

test('2026 brackets: the booklet example ($68,050 → $1,487) and one rate above $100,000', () => {
  assert.equal(ohTax(26050, 2026), 0)
  assert.equal(ohTax(68050, 2026), 1487)
  assert.equal(ohTax(120000, 2026), Math.round(332 + (120000 - 26050) * 0.0275))
  assert.equal(ohTax(68050, 2025), 1497)
})

test('2026 exemption: none at MAGI of $500,000 or more', () => {
  assert.equal(ohExemption(499999, 2026), 1900)
  assert.equal(ohExemption(500000, 2026), 0)
  assert.equal(ohExemption(600000, 2025), 1900)
})

test('2026 return: tax on line 7 and the joint filing credit limit', () => {
  const single = oh(base(2026, { w2s: [w2(70000)] }))
  assert.equal(single.lines['4'], 2150)
  assert.equal(single.lines['8a'], ohTax(70000 - 2150, 2026))
  const rich = (y: 2025 | 2026) => oh(base(y, { filingStatus: 'mfj', w2s: [w2(400000), w2(200000, 'spouse')] }))
  assert.equal(rich(2026).credits['12'], 0)
  assert.ok(rich(2025).credits['12'] > 0)
})

test('Ohio 2026 is calculation only: figures shown, no return printed', async () => {
  assert.equal(stateReady('OH', 2026), true)
  assert.equal(stateCalculationOnly('OH', 2026), true)
  assert.equal(stateCalculationOnly('OH', 2025), false)
  assert.equal(stateCalculationOnly('WI', 2026), false)
  assert.equal(stateReady('OH', 2025), true)
})
