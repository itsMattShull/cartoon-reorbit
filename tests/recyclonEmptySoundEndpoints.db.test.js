// Real-Postgres coverage for the admin upload/delete endpoints behind the "Empty sound effect"
// field — server/api/admin/reorbit-recyclon-empty-sound.post.js / .delete.js. Mirrors the
// multipart-fetch pattern tests/roundUpAdminEndpoints.db.test.js already uses for image uploads,
// adapted for audio's magic-byte sniffing (server/utils/audioUploadValidation.js) instead of
// imageUploadValidation.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, unlink } from 'node:fs/promises'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'
import { uploadFsPath } from '../server/utils/uploadStorage.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, admin, nonAdmin

// A minimal, real WAV file: "RIFF" + riffSize + "WAVE" + "fmt " — satisfies isWav() in
// audioUploadValidation.js (16 bytes is exactly its length floor).
function tinyWav() {
  const buf = Buffer.alloc(16)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(8, 4)
  buf.write('WAVE', 8, 'ascii')
  buf.write('fmt ', 12, 'ascii')
  return buf
}

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  p.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function uploadEmptySound(userId, buf, filename = 'empty.wav') {
  const fd = new FormData()
  fd.append('audio', new Blob([buf], { type: 'audio/wav' }), filename)
  const res = await fetch(`${api.base}/api/admin/reorbit-recyclon-empty-sound`, {
    method: 'POST',
    headers: { cookie: `testUser=${userId}` },
    body: fd,
  })
  const body = await res.json()
  return { status: res.status, body }
}

async function deleteEmptySound(userId) {
  const res = await fetch(`${api.base}/api/admin/reorbit-recyclon-empty-sound`, {
    method: 'DELETE',
    headers: { cookie: `testUser=${userId}` },
  })
  const body = await res.json()
  return { status: res.status, body }
}

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const postHandler = (await import('../server/api/admin/reorbit-recyclon-empty-sound.post.js')).default
  const deleteHandler = (await import('../server/api/admin/reorbit-recyclon-empty-sound.delete.js')).default
  api = await startApi([
    { method: 'post', path: '/api/admin/reorbit-recyclon-empty-sound', handler: postHandler },
    { method: 'delete', path: '/api/admin/reorbit-recyclon-empty-sound', handler: deleteHandler },
  ])
  admin = await mkAdmin(prisma)
  nonAdmin = await mkUser(prisma)
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

run('rejects a non-admin', async () => {
  const res = await uploadEmptySound(nonAdmin.id, tinyWav())
  assert.equal(res.status, 403)
})

run('rejects bytes that are not real audio, even with an audio/wav Content-Type and .wav filename', async () => {
  const res = await uploadEmptySound(admin.id, Buffer.from('<html>not audio</html>'), 'fake.wav')
  assert.equal(res.status, 400)
})

run('rejects a file over the 3MB cap', async () => {
  const big = Buffer.concat([tinyWav(), Buffer.alloc(3 * 1024 * 1024)])
  const res = await uploadEmptySound(admin.id, big)
  assert.equal(res.status, 413)
})

run('uploads a valid WAV, sets emptySoundPath, and cleans up the old file on re-upload', async () => {
  const first = await uploadEmptySound(admin.id, tinyWav())
  assert.equal(first.status, 200)
  assert.ok(first.body.emptySoundPath)

  const configAfterFirst = await prisma.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })
  assert.equal(configAfterFirst.emptySoundPath, first.body.emptySoundPath)

  const firstFsPath = uploadFsPath('reorbit-recyclon', first.body.emptySoundPath.split('/').pop())
  await readFile(firstFsPath) // throws if the file wasn't actually written

  const second = await uploadEmptySound(admin.id, tinyWav())
  assert.equal(second.status, 200)
  assert.notEqual(second.body.emptySoundPath, first.body.emptySoundPath, 'a fresh upload gets a fresh filename')

  const configAfterSecond = await prisma.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })
  assert.equal(configAfterSecond.emptySoundPath, second.body.emptySoundPath)

  await assert.rejects(() => readFile(firstFsPath), 'the old file is unlinked once superseded')

  // cleanup
  await deleteEmptySound(admin.id)
})

run('delete clears emptySoundPath and unlinks the file; no-ops when already null', async () => {
  const uploaded = await uploadEmptySound(admin.id, tinyWav())
  assert.equal(uploaded.status, 200)
  const fsPath = uploadFsPath('reorbit-recyclon', uploaded.body.emptySoundPath.split('/').pop())
  await readFile(fsPath)

  const del = await deleteEmptySound(admin.id)
  assert.equal(del.status, 200)
  assert.equal(del.body.ok, true)

  const config = await prisma.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })
  assert.equal(config.emptySoundPath, null)
  await assert.rejects(() => readFile(fsPath))

  const again = await deleteEmptySound(admin.id)
  assert.equal(again.status, 200)
  assert.equal(again.body.ok, true)
})
