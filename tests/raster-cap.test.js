const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const raster = require('../lib/raster')

test('raster: an over-cap payload refuses before the renderer loads', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raster-cap-'))
  const file = path.join(dir, 'big.svg')
  fs.writeFileSync(file, Buffer.alloc(raster.RASTER_BYTE_CAP + 1, 0x20))
  assert.throws(() => raster.run({ argv: [file] }), /RASTER_TOO_LARGE/)
})

test('raster: a directory is MISSING_INPUT, not a renderer question', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raster-dir-'))
  assert.throws(() => raster.run({ argv: [dir] }), /MISSING_INPUT/)
})
