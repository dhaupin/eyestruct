const test = require('node:test')
const assert = require('node:assert')

const cjs = require('eyestruct')

test('the ESM entry re-exports the CJS surface key for key', async () => {
  const esm = await import('eyestruct')
  const named = Object.keys(esm).filter((k) => k !== 'default').sort()
  assert.deepEqual(named, Object.keys(cjs).sort(), 'a new export must land in lib/index.mjs too')
  assert.equal(esm.default, cjs)
  assert.equal(esm.version, cjs.version)
  assert.equal(esm.ADAPTER_CONTRACT, cjs.ADAPTER_CONTRACT)
  assert.equal(esm.SCHEMA_CARRIER, cjs.SCHEMA_CARRIER)
  assert.equal(typeof esm.dispatch, 'function')
  assert.deepEqual(Object.keys(esm.verbs).sort(), Object.keys(cjs.verbs).sort())
})
