// Checks how loan CSV files are read. Needs no database.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { COLUMNS, parseLoanCsv } from '../lib/loan-csv.ts'

const sample = (name) => fs.readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8')
const header = COLUMNS.join(',')
const base = { ref: 'B1', name: 'Asha', phone: '0000000001', loan: 'L1', principal: '100', outstanding: '90', overdue: '10', due: '2027-01-05' }
const line = (change = {}) => Object.values({ ...base, ...change }).join(',')
const parse = (...lines) => parseLoanCsv([header, ...lines].join('\n'))
const problemsOf = (change) => parse(line(change)).errors[0]?.problems.join(' ') ?? ''

test('the clean sample has 10 valid loans', () => {
  const { rows, errors } = parseLoanCsv(sample('sample-loans.csv'))
  assert.equal(rows.length, 10)
  assert.deepEqual(errors, [])
  assert.equal(rows[1].outstanding_paise, 6125050)
  assert.equal(rows[2].principal_paise, 12500000)
})

test('the sample with errors reports the right rows', () => {
  const { rows, errors } = parseLoanCsv(sample('sample-loans-with-errors.csv'))
  // Row 9 is caught later, by comparing with loans already saved.
  assert.deepEqual(rows.map((r) => r.row), [2, 9, 10])
  assert.deepEqual(errors.map((e) => e.row), [3, 4, 5, 6, 7, 8])
})

test('amounts', () => {
  for (const [text, paise] of [['0.29', 29], ['1.1', 110], ['₹500', 50000], ['"1,00,000"', 10000000], ['"100,000"', 10000000]]) {
    const { rows } = parse(line({ principal: text, outstanding: '0', overdue: '0' }))
    assert.equal(rows[0]?.principal_paise, paise, text)
  }
  for (const bad of ['', '-5', '1.234', '"1,50"', '1e5', 'abc']) assert.match(problemsOf({ principal: bad }), /principal/, bad)
  assert.match(problemsOf({ principal: '0' }), /more than 0/)
  assert.match(problemsOf({ overdue: '91' }), /more than outstanding/)
})

test('phones', () => {
  for (const good of ['0000000001', '+910000000001', '910000000001', '00000 00001', '+91-00000-00001']) {
    assert.equal(parse(line({ phone: good })).rows[0]?.phone, '+910000000001', good)
  }
  for (const bad of ['', '12345', '9.1E+11', '+10000000001']) assert.match(problemsOf({ phone: bad }), /phone/, bad)
})

test('dates', () => {
  const due = (text) => parse(line({ due: text })).rows[0]?.next_due_date
  assert.equal(due('2027-01-05'), '2027-01-05')
  assert.equal(due('05-01-2027'), '2027-01-05')
  assert.equal(due('05/01/2027'), '2027-01-05')
  assert.equal(due(''), null)
  for (const bad of ['2027-02-30', '31/02/2027', '1/5/2027', '2027-13-01', 'soon']) assert.match(problemsOf({ due: bad }), /next_due_date/, bad)
})

test('repeats and conflicts inside one file', () => {
  assert.match(parse(line(), line()).errors[0].problems[0], /already used on row 2/)
  assert.match(parse(line(), line({ loan: 'L2', name: 'Other' })).errors[0].problems[0], /different name or phone on row 2/)
  assert.equal(parse(line(), line({ loan: 'L2' })).rows.length, 2)
})

test('row numbers match the spreadsheet when blank lines are present', () => {
  assert.equal(parse(line(), '', line({ loan: 'L2', phone: 'x' })).errors[0].row, 4)
})

test('unquoted commas are explained', () => {
  assert.match(problemsOf({ principal: '1,000' }), /Put quotes/)
})

test('whole-file problems', () => {
  assert.match(parseLoanCsv('').problem, /Missing/)
  assert.match(parseLoanCsv('borrower_ref,phone\na,b').problem, /Missing: borrower_name/)
  assert.match(parseLoanCsv(header).problem, /no loans/)
  assert.match(parse(line({ name: '"Asha' })).problem, /quotation mark/)
  assert.match(parse(line({ name: 'A�sha' })).problem, /UTF-8/)
  const many = (n) => parse(...Array.from({ length: n }, (_, i) => line({ loan: `L${i}` })))
  assert.equal(many(1000).rows.length, 1000)
  assert.match(many(1001).problem, /limit is 1000/)
})

test('Excel extras: byte-order mark, Windows line ends, capitals, spare columns', () => {
  const { rows } = parseLoanCsv(`﻿${header.toUpperCase()},notes\r\n${line()},hello\r\n`)
  assert.equal(rows.length, 1)
})
