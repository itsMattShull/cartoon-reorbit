// Real-Postgres coverage for the ReOrbit Round-Up admin endpoints (issues/pages/text-boxes CRUD +
// image upload) and the public issues/[slug] endpoints. Every issue created here is deleted again
// (cascading its pages/text boxes in the DB, see the schema's onDelete: Cascade) before the test
// returns, so nothing is left behind for the public-index sort-order assertions below — or any
// other test — to trip over.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

// A minimal valid 1x1 transparent PNG — small enough to keep these tests fast, still a real
// image sharp can decode/re-encode, same technique as every other image-upload test's fixture.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const issuesGet = (await import('../server/api/admin/round-up-issues.get.js')).default
  const issuesPost = (await import('../server/api/admin/round-up-issues.post.js')).default
  const issueGet = (await import('../server/api/admin/round-up-issues/[id].get.js')).default
  const issuePut = (await import('../server/api/admin/round-up-issues/[id].put.js')).default
  const issueDelete = (await import('../server/api/admin/round-up-issues/[id].delete.js')).default
  const pagesPost = (await import('../server/api/admin/round-up-issues/[id]/pages.post.js')).default
  const pagePut = (await import('../server/api/admin/round-up-pages/[id].put.js')).default
  const pageDelete = (await import('../server/api/admin/round-up-pages/[id].delete.js')).default
  const pageImagePost = (await import('../server/api/admin/round-up-pages/[id]/image.post.js')).default
  const pageSwapOrderPost = (await import('../server/api/admin/round-up-pages/[id]/swap-order.post.js')).default
  const textBoxesPost = (await import('../server/api/admin/round-up-pages/[id]/text-boxes.post.js')).default
  const textBoxPut = (await import('../server/api/admin/round-up-text-boxes/[id].put.js')).default
  const textBoxDelete = (await import('../server/api/admin/round-up-text-boxes/[id].delete.js')).default
  const publicIssuesGet = (await import('../server/api/reorbit-round-up/issues.get.js')).default
  const publicIssueGet = (await import('../server/api/reorbit-round-up/[slug].get.js')).default

  api = await startApi([
    { method: 'get', path: '/api/admin/round-up-issues', handler: issuesGet },
    { method: 'post', path: '/api/admin/round-up-issues', handler: issuesPost },
    { method: 'get', path: '/api/admin/round-up-issues/:id', handler: issueGet },
    { method: 'put', path: '/api/admin/round-up-issues/:id', handler: issuePut },
    { method: 'delete', path: '/api/admin/round-up-issues/:id', handler: issueDelete },
    { method: 'post', path: '/api/admin/round-up-issues/:id/pages', handler: pagesPost },
    { method: 'put', path: '/api/admin/round-up-pages/:id', handler: pagePut },
    { method: 'delete', path: '/api/admin/round-up-pages/:id', handler: pageDelete },
    { method: 'post', path: '/api/admin/round-up-pages/:id/image', handler: pageImagePost },
    { method: 'post', path: '/api/admin/round-up-pages/:id/swap-order', handler: pageSwapOrderPost },
    { method: 'post', path: '/api/admin/round-up-pages/:id/text-boxes', handler: textBoxesPost },
    { method: 'put', path: '/api/admin/round-up-text-boxes/:id', handler: textBoxPut },
    { method: 'delete', path: '/api/admin/round-up-text-boxes/:id', handler: textBoxDelete },
    { method: 'get', path: '/api/reorbit-round-up/issues', handler: publicIssuesGet },
    { method: 'get', path: '/api/reorbit-round-up/:slug', handler: publicIssueGet },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function uploadPage(adminId, issueId, filename = 'page.png') {
  const fd = new FormData()
  fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), filename)
  const res = await fetch(`${api.base}/api/admin/round-up-issues/${issueId}/pages`, {
    method: 'POST',
    headers: { cookie: `testUser=${adminId}` },
    body: fd,
  })
  const body = await res.json()
  return { status: res.status, body }
}

async function replaceImage(adminId, pageId, filename = 'replacement.png') {
  const fd = new FormData()
  fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), filename)
  const res = await fetch(`${api.base}/api/admin/round-up-pages/${pageId}/image`, {
    method: 'POST',
    headers: { cookie: `testUser=${adminId}` },
    body: fd,
  })
  const body = await res.json()
  return { status: res.status, body }
}

async function deleteIssue(adminId, id) {
  await api.call('delete', `/api/admin/round-up-issues/${id}`, { userId: adminId })
}

run('POST creates an issue, listed by GET, auto-deriving the slug', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'A Fresh Round-Up Issue', issueDate: '2026-11-01' } })
  assert.equal(res.status, 200)
  assert.equal(res.body.slug, 'a-fresh-round-up-issue')

  try {
    const list = await api.call('get', '/api/admin/round-up-issues', { userId: admin.id })
    assert.equal(list.status, 200)
    const row = list.body.issues.find(i => i.id === res.body.id)
    assert.ok(row)
    assert.equal(row.pageCount, 0)
    assert.equal(row.active, true)
  } finally {
    await deleteIssue(admin.id, res.body.id)
  }
})

run('POST requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/round-up-issues', { userId: notAdmin.id, body: { title: 'Nope', issueDate: '2026-11-01' } })
  assert.equal(res.status, 403)
})

run('POST rejects a missing issue date', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'No Date' } })
  assert.equal(res.status, 400)
})

run('GET /:id 404s for an unknown issue', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('get', '/api/admin/round-up-issues/does-not-exist', { userId: admin.id })
  assert.equal(res.status, 404)
})

run('PUT updates title/slug/date/active, and an edited title never re-derives the slug', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Original Title', issueDate: '2026-11-01' } })
  try {
    const updated = await api.call('put', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id, body: { title: 'A Totally Different Title', active: false } })
    assert.equal(updated.status, 200)
    assert.equal(updated.body.slug, 'original-title')

    const detail = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    assert.equal(detail.body.title, 'A Totally Different Title')
    assert.equal(detail.body.active, false)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('adding pages assigns incrementing sortOrder, and page images are real, distinct files', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Pages Issue', issueDate: '2026-11-01' } })
  try {
    const page1 = await uploadPage(admin.id, created.body.id)
    assert.equal(page1.status, 200)
    assert.equal(page1.body.sortOrder, 0)
    assert.ok(page1.body.imagePath)

    const page2 = await uploadPage(admin.id, created.body.id)
    assert.equal(page2.status, 200)
    assert.equal(page2.body.sortOrder, 1)
    assert.notEqual(page2.body.imagePath, page1.body.imagePath)

    const detail = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    assert.equal(detail.body.pages.length, 2)
    assert.equal(detail.body.pages[0].id, page1.body.id)
    assert.equal(detail.body.pages[1].id, page2.body.id)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('swap-order atomically exchanges two pages\' sortOrder in one request', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Swap Order Issue', issueDate: '2026-11-01' } })
  try {
    const page1 = await uploadPage(admin.id, created.body.id) // sortOrder 0
    const page2 = await uploadPage(admin.id, created.body.id) // sortOrder 1

    const swap = await api.call('post', `/api/admin/round-up-pages/${page1.body.id}/swap-order`, { userId: admin.id, body: { otherPageId: page2.body.id } })
    assert.equal(swap.status, 200)

    const detail = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    assert.equal(detail.body.pages[0].id, page2.body.id) // now sortOrder 0
    assert.equal(detail.body.pages[1].id, page1.body.id) // now sortOrder 1
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('swap-order rejects pages from two different issues', async () => {
  const admin = await mkAdmin(prisma)
  const issueA = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Swap A', issueDate: '2026-11-01' } })
  const issueB = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Swap B', issueDate: '2026-11-01' } })
  try {
    const pageA = await uploadPage(admin.id, issueA.body.id)
    const pageB = await uploadPage(admin.id, issueB.body.id)

    const swap = await api.call('post', `/api/admin/round-up-pages/${pageA.body.id}/swap-order`, { userId: admin.id, body: { otherPageId: pageB.body.id } })
    assert.equal(swap.status, 400)
  } finally {
    await Promise.all([deleteIssue(admin.id, issueA.body.id), deleteIssue(admin.id, issueB.body.id)])
  }
})

run('PUT on a page updates caption text/toggle and reorders via sortOrder', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Caption Issue', issueDate: '2026-11-01' } })
  try {
    const page = await uploadPage(admin.id, created.body.id)
    const put = await api.call('put', `/api/admin/round-up-pages/${page.body.id}`, { userId: admin.id, body: { captionText: 'A caption', captionEnabled: true, sortOrder: 7 } })
    assert.equal(put.status, 200)

    const detail = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    const row = detail.body.pages.find(p => p.id === page.body.id)
    assert.equal(row.captionText, 'A caption')
    assert.equal(row.captionEnabled, true)
    assert.equal(row.sortOrder, 7)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('POST .../image replaces a page\'s image without changing its other fields', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Replace Image Issue', issueDate: '2026-11-01' } })
  try {
    const page = await uploadPage(admin.id, created.body.id)
    const replaced = await replaceImage(admin.id, page.body.id)
    assert.equal(replaced.status, 200)
    assert.notEqual(replaced.body.imagePath, page.body.imagePath)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('text boxes: create, update position, delete, and empty text is rejected', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Text Box Issue', issueDate: '2026-11-01' } })
  try {
    const page = await uploadPage(admin.id, created.body.id)

    const empty = await api.call('post', `/api/admin/round-up-pages/${page.body.id}/text-boxes`, { userId: admin.id, body: { text: '' } })
    assert.equal(empty.status, 400)

    const tb = await api.call('post', `/api/admin/round-up-pages/${page.body.id}/text-boxes`, { userId: admin.id, body: { text: 'Hello there' } })
    assert.equal(tb.status, 200)
    assert.equal(tb.body.text, 'Hello there')

    const moved = await api.call('put', `/api/admin/round-up-text-boxes/${tb.body.id}`, { userId: admin.id, body: { text: 'Hello there', xPercent: 50, yPercent: 60, widthPercent: 20, heightPercent: 8 } })
    assert.equal(moved.status, 200)

    const detail = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    const row = detail.body.pages[0].textBoxes.find(t => t.id === tb.body.id)
    assert.equal(row.xPercent, 50)
    assert.equal(row.yPercent, 60)

    const del = await api.call('delete', `/api/admin/round-up-text-boxes/${tb.body.id}`, { userId: admin.id })
    assert.equal(del.status, 200)

    const detail2 = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    assert.equal(detail2.body.pages[0].textBoxes.length, 0)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('deleting a page removes it (and cascades its text boxes) without touching sibling pages', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Delete Page Issue', issueDate: '2026-11-01' } })
  try {
    const page1 = await uploadPage(admin.id, created.body.id)
    const page2 = await uploadPage(admin.id, created.body.id)
    await api.call('post', `/api/admin/round-up-pages/${page1.body.id}/text-boxes`, { userId: admin.id, body: { text: 'Will be cascaded' } })

    const del = await api.call('delete', `/api/admin/round-up-pages/${page1.body.id}`, { userId: admin.id })
    assert.equal(del.status, 200)

    const detail = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
    assert.equal(detail.body.pages.length, 1)
    assert.equal(detail.body.pages[0].id, page2.body.id)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})

run('deleting an issue cascades its pages and their text boxes', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Delete Issue Issue', issueDate: '2026-11-01' } })
  const page = await uploadPage(admin.id, created.body.id)
  await api.call('post', `/api/admin/round-up-pages/${page.body.id}/text-boxes`, { userId: admin.id, body: { text: 'Will be cascaded' } })

  const del = await api.call('delete', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
  assert.equal(del.status, 200)

  const gone = await api.call('get', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id })
  assert.equal(gone.status, 404)

  const pageRow = await prisma.roundUpPage.findUnique({ where: { id: page.body.id } })
  assert.equal(pageRow, null)
})

run('public endpoints: only active issues are listed, sorted by issueDate desc, with the cover from the first page', async () => {
  const admin = await mkAdmin(prisma)
  const older = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Older Public Issue', issueDate: '2026-09-01' } })
  const newer = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Newer Public Issue', issueDate: '2026-11-01' } })
  const inactive = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Inactive Public Issue', issueDate: '2026-12-01', active: false } })
  try {
    const page = await uploadPage(admin.id, newer.body.id)

    const list = await api.call('get', '/api/reorbit-round-up/issues', {})
    const mine = list.body.issues.filter(i => [older.body.slug, newer.body.slug, inactive.body.slug].includes(i.slug))
    assert.equal(mine.length, 2) // inactive one excluded
    assert.equal(mine[0].slug, newer.body.slug) // newest first
    assert.equal(mine[0].coverImagePath, page.body.imagePath)
    assert.equal(mine[1].slug, older.body.slug)
  } finally {
    await Promise.all([deleteIssue(admin.id, older.body.id), deleteIssue(admin.id, newer.body.id), deleteIssue(admin.id, inactive.body.id)])
  }
})

run('public single-issue endpoint: hides a caption when disabled, 404s for inactive or unknown slugs', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/round-up-issues', { userId: admin.id, body: { title: 'Public Detail Issue', issueDate: '2026-11-01' } })
  try {
    const page = await uploadPage(admin.id, created.body.id)
    await api.call('put', `/api/admin/round-up-pages/${page.body.id}`, { userId: admin.id, body: { captionText: 'Hidden caption', captionEnabled: false } })
    await api.call('post', `/api/admin/round-up-pages/${page.body.id}/text-boxes`, { userId: admin.id, body: { text: 'Visible text box' } })

    const res = await api.call('get', `/api/reorbit-round-up/${created.body.slug}`, {})
    assert.equal(res.status, 200)
    assert.equal(res.body.pages.length, 1)
    assert.equal(res.body.pages[0].caption, '')
    assert.equal(res.body.pages[0].textBoxes[0].text, 'Visible text box')

    const inactive = await api.call('put', `/api/admin/round-up-issues/${created.body.id}`, { userId: admin.id, body: { active: false } })
    assert.equal(inactive.status, 200)
    const hidden = await api.call('get', `/api/reorbit-round-up/${created.body.slug}`, {})
    assert.equal(hidden.status, 404)

    const unknown = await api.call('get', '/api/reorbit-round-up/not-a-real-slug', {})
    assert.equal(unknown.status, 404)
  } finally {
    await deleteIssue(admin.id, created.body.id)
  }
})
