const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const bundle = require('../lib/bundle')

test('entryEscapes refuses absolute, drive-lettered, and .. entries', () => {
  assert.equal(bundle.entryEscapes('chrome-linux64/chrome'), false)
  assert.equal(bundle.entryEscapes('./chrome-linux64/chrome'), false)
  assert.equal(bundle.entryEscapes('../evil'), true)
  assert.equal(bundle.entryEscapes('a/../../evil'), true)
  assert.equal(bundle.entryEscapes('/etc/passwd'), true)
  assert.equal(bundle.entryEscapes('C:\\evil'), true)
  assert.equal(bundle.entryEscapes('..\\evil'), true)
  assert.equal(bundle.entryEscapes(''), false)
})

test('install refuses a tarball whose entry escapes the cache dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-slip-'))
  fs.writeFileSync(path.join(dir, 'chrome'), 'x')
  const tarball = path.join(dir, 'bundle.tgz')
  const made = spawnSync('tar', ['-czf', tarball, '-C', dir, '--transform', 's|^|../|', 'chrome'])
  if (made.status !== 0) return // a tar without --transform still gets the helper leg above
  const prev = process.env.EYESTRUCT_BUNDLE_CACHE
  process.env.EYESTRUCT_BUNDLE_CACHE = path.join(dir, 'cache')
  try {
    assert.throws(() => bundle.install(tarball), /escapes the cache dir/)
  } finally {
    if (prev === undefined) delete process.env.EYESTRUCT_BUNDLE_CACHE
    else process.env.EYESTRUCT_BUNDLE_CACHE = prev
  }
})
