const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { findExec } = require('../lib/engine')

test('findExec refuses a directory and a non-executable file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exec-'))
  assert.throws(() => findExec({ argv: ['--browser-exec', dir], pin: {} }), /not a file/)
  const plain = path.join(dir, 'chrome')
  fs.writeFileSync(plain, 'x', { mode: 0o644 })
  assert.throws(() => findExec({ argv: ['--browser-exec', plain], pin: {} }), /not executable/)
})
