const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const adopt = require('../lib/adopt')

test('adopt shape: an escaping target is UNSAFE_PATH before the shape check', () => {
  assert.throws(() => adopt.assertEscape('../x'), /escapes the eyes home/)
  assert.throws(() => adopt.assertEscape('/etc/passwd'), /escapes the eyes home/)
  assert.doesNotThrow(() => adopt.assertEscape('home/desktop-1280/current.png'))
})

test('adopt shape: a slot name is refused, the capture path passes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adopt-shape-'))
  assert.throws(() => adopt.assertShape(dir, 'home/desktop-1280'), /slot name/)
  assert.doesNotThrow(() => adopt.assertShape(dir, 'home/desktop-1280/current.png'))
  fs.mkdirSync(path.join(dir, 'home', 'desktop-1280', 'current.png'), { recursive: true })
  assert.throws(() => adopt.assertShape(dir, 'home/desktop-1280/current.png'), /directory under the eyes home/)
})
