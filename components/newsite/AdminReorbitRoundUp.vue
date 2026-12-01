<template>
  <div class="admin-round-up bg-gray-50 text-xs">
    <div class="px-2 py-2 space-y-4">
      <div class="flex items-center justify-between flex-wrap gap-2">
        <h1 class="text-base font-semibold">Manage ReOrbit Round-Up</h1>
        <NuxtLink to="/reorbit-round-up" target="_blank" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50">
          View page ↗
        </NuxtLink>
      </div>
      <p class="text-gray-500">
        The monthly newsletter, reachable from the Encyclopedia nav dropdown. Each issue is a
        sequence of full-page images a visitor scrolls through top to bottom; every image can
        carry a toggleable caption below it, plus any number of text boxes dragged onto it.
      </p>

      <!-- ── LIST VIEW ─────────────────────────────────────────── -->
      <template v-if="view === 'list'">
        <p v-if="loadError" class="text-red-600">{{ loadError }}</p>

        <div class="space-y-2">
          <div v-for="i in issues" :key="i.id" class="bg-white rounded border p-3 flex items-center gap-3 flex-wrap">
            <div class="min-w-0 flex-1">
              <div class="font-semibold break-words">
                {{ i.title }}
                <span v-if="!i.active" class="ml-2 text-[10px] font-normal text-gray-500">(inactive)</span>
              </div>
              <div class="text-[11px] text-gray-600">
                {{ formatIssueDate(i.issueDate) }} · {{ i.pageCount }} page{{ i.pageCount === 1 ? '' : 's' }} · /reorbit-round-up/{{ i.slug }}
              </div>
            </div>
            <div class="flex items-center gap-3 flex-shrink-0">
              <button type="button" class="text-indigo-600 hover:underline" @click="openEditor(i.id)">Edit</button>
              <button type="button" class="text-red-600 hover:underline disabled:opacity-40" :disabled="deletingIssueId === i.id" @click="removeIssue(i)">
                {{ deletingIssueId === i.id ? 'Deleting…' : 'Delete' }}
              </button>
            </div>
          </div>
          <p v-if="!loading && !issues.length" class="text-gray-500">No issues yet.</p>
        </div>

        <!-- New issue -->
        <div class="bg-white border rounded p-3 space-y-3">
          <h2 class="font-semibold text-sm">New issue</h2>
          <p v-if="createError" class="text-red-600">{{ createError }}</p>
          <div class="flex gap-3 flex-wrap">
            <div class="flex-1 min-w-[200px]">
              <label class="block text-xs font-medium mb-1">Title</label>
              <input v-model="newIssue.title" maxlength="120" class="w-full border rounded px-2 py-1" placeholder="e.g. November 2026 Round-Up" />
            </div>
            <div class="w-40">
              <label class="block text-xs font-medium mb-1">Issue date</label>
              <input v-model="newIssue.issueDate" type="date" class="w-full border rounded px-2 py-1" />
            </div>
            <div class="flex items-end pb-1.5">
              <label class="flex items-center gap-2">
                <input type="checkbox" v-model="newIssue.active" />
                <span class="text-xs font-medium">Active</span>
              </label>
            </div>
          </div>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="creatingIssue" @click="createIssue"
          >{{ creatingIssue ? 'Creating…' : 'Create issue' }}</button>
        </div>
      </template>

      <!-- ── EDITOR VIEW ───────────────────────────────────────── -->
      <template v-else-if="issue">
        <button type="button" class="text-indigo-600 hover:underline" @click="backToList">← Back to issues</button>

        <!-- Issue meta -->
        <div class="bg-white border rounded p-3 space-y-3">
          <h2 class="font-semibold text-sm">Issue details</h2>
          <p v-if="issueFormError" class="text-red-600">{{ issueFormError }}</p>

          <div>
            <label class="block text-xs font-medium mb-1">Title</label>
            <input v-model="issueForm.title" maxlength="120" class="w-full border rounded px-2 py-1" @input="onTitleInput" />
          </div>
          <div>
            <label class="block text-xs font-medium mb-1">
              Slug (URL) — /reorbit-round-up/<span class="font-mono">{{ issueForm.slug || '…' }}</span>
            </label>
            <input v-model="issueForm.slug" maxlength="96" class="w-full border rounded px-2 py-1 font-mono" @input="slugTouched = true" />
            <p class="text-[11px] text-gray-500 mt-1">Changing this breaks any existing links/bookmarks pointing at the old slug.</p>
          </div>
          <div class="flex gap-3 flex-wrap">
            <div class="w-40">
              <label class="block text-xs font-medium mb-1">Issue date</label>
              <input v-model="issueForm.issueDate" type="date" class="w-full border rounded px-2 py-1" />
            </div>
            <div class="flex items-end pb-1.5">
              <label class="flex items-center gap-2">
                <input type="checkbox" v-model="issueForm.active" />
                <span class="text-xs font-medium">Active</span>
              </label>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="savingIssue" @click="saveIssueMeta"
            >{{ savingIssue ? 'Saving…' : 'Save issue details' }}</button>
            <button
              type="button" class="text-red-600 hover:underline disabled:opacity-40"
              :disabled="deletingIssue" @click="deleteIssue"
            >{{ deletingIssue ? 'Deleting…' : 'Delete issue' }}</button>
          </div>
        </div>

        <!-- Pages -->
        <div class="space-y-3">
          <h2 class="font-semibold text-sm">Pages ({{ issue.pages.length }})</h2>

          <div v-for="(page, idx) in issue.pages" :key="page.id" class="bg-white border rounded p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-medium">Page {{ idx + 1 }}</span>
              <div class="flex items-center gap-2">
                <button type="button" class="px-2 py-1 text-[11px] border rounded hover:bg-gray-50 disabled:opacity-40" :disabled="idx === 0" @click="movePage(page, -1)">↑ Move up</button>
                <button type="button" class="px-2 py-1 text-[11px] border rounded hover:bg-gray-50 disabled:opacity-40" :disabled="idx === issue.pages.length - 1" @click="movePage(page, 1)">↓ Move down</button>
                <button type="button" class="text-red-600 hover:underline disabled:opacity-40" :disabled="deletingPageId === page.id" @click="deletePage(page)">
                  {{ deletingPageId === page.id ? 'Deleting…' : 'Delete page' }}
                </button>
              </div>
            </div>

            <!-- Image preview + text box overlay editor -->
            <div
              class="rup-page-preview"
              :ref="el => setPreviewRef(page.id, el)"
            >
              <img :src="page.imagePath" alt="" draggable="false" />
              <div
                v-for="tb in page.textBoxes" :key="tb.id"
                class="rup-text-box"
                :class="{ 'rup-text-box--selected': selectedTextBoxId === tb.id }"
                :style="textBoxStyle(tb)"
                @pointerdown="startDrag($event, page, tb, 'move')"
              >
                <span class="rup-text-box-label">{{ tb.text || '(empty)' }}</span>
                <div class="rup-text-box-resize" @pointerdown.stop="startDrag($event, page, tb, 'resize')"></div>
              </div>
            </div>
            <p class="text-[10px] text-gray-500">Drag a text box to move it; drag its bottom-right corner to resize. Click one to edit its text/style below.</p>

            <!-- Selected text box editor -->
            <div v-if="selectedTextBoxId && page.textBoxes.some(t => t.id === selectedTextBoxId)" class="border rounded p-2 bg-gray-50 space-y-2">
              <textarea v-model="textBoxDraft.text" maxlength="500" rows="2" class="w-full border rounded px-2 py-1" placeholder="Text box content"></textarea>
              <div class="flex items-center gap-3 flex-wrap">
                <label class="flex items-center gap-1">
                  <span>Font size</span>
                  <input v-model.number="textBoxDraft.fontSizePx" type="number" min="8" max="72" class="w-16 border rounded px-1 py-0.5" />
                </label>
                <label class="flex items-center gap-1">
                  <span>Color</span>
                  <input v-model="textBoxDraft.color" type="color" class="border rounded h-6 w-10" />
                </label>
                <button type="button" class="px-2 py-1 text-[11px] font-semibold rounded bg-blue-600 text-white disabled:opacity-50" :disabled="savingTextBox" @click="saveTextBoxDraft(page)">
                  {{ savingTextBox ? 'Saving…' : 'Save text box' }}
                </button>
                <button type="button" class="text-red-600 hover:underline" @click="deleteTextBox(page)">Delete text box</button>
                <button type="button" class="text-gray-500 hover:underline" @click="selectedTextBoxId = null">Done</button>
              </div>
              <p v-if="textBoxError" class="text-red-600">{{ textBoxError }}</p>
            </div>

            <button type="button" class="px-2 py-1 text-[11px] border rounded hover:bg-gray-50" @click="addTextBox(page)">+ Add text box</button>

            <!-- Caption -->
            <div class="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t">
              <label class="flex items-center gap-2 shrink-0">
                <input type="checkbox" v-model="pageCaptionDraft[page.id].enabled" />
                <span class="text-xs font-medium">Show caption</span>
              </label>
              <input v-model="pageCaptionDraft[page.id].text" maxlength="300" class="flex-1 min-w-0 border rounded px-2 py-1" placeholder="Caption text (shown below the image)" />
              <button
                type="button" class="px-2 py-1 text-[11px] font-semibold rounded bg-blue-600 text-white disabled:opacity-50 shrink-0"
                :disabled="savingCaption[page.id]" @click="saveCaption(page)"
              >{{ savingCaption[page.id] ? 'Saving…' : 'Save caption' }}</button>
            </div>

            <!-- Replace image -->
            <div class="flex items-center gap-2 pt-1 border-t">
              <input type="file" accept="image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif" class="text-xs" @change="onReplaceImageFile(page, $event)" />
              <button
                type="button" class="px-2 py-1 text-[11px] font-semibold rounded bg-blue-600 text-white disabled:opacity-50 shrink-0"
                :disabled="!replaceFiles[page.id] || uploadingPageImage[page.id]" @click="replaceImage(page)"
              >{{ uploadingPageImage[page.id] ? 'Uploading…' : 'Replace image' }}</button>
              <span v-if="pageImageError[page.id]" class="text-red-600">{{ pageImageError[page.id] }}</span>
            </div>
          </div>

          <!-- Add page -->
          <div class="bg-white border rounded p-3 space-y-2">
            <h3 class="font-semibold text-sm">Add a page</h3>
            <p class="text-[10px] text-gray-500">JPG, PNG, or animated GIF. Shown at its own size and shape — never cropped. Downscaled only if larger than 2000×4000. Max 5MB.</p>
            <input type="file" accept="image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif" class="block w-full text-xs" @change="onNewPageFile" />
            <p v-if="addPageError" class="text-red-600">{{ addPageError }}</p>
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="!newPageFile || addingPage" @click="addPage"
            >{{ addingPage ? 'Uploading…' : 'Add page' }}</button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'
import { slugifyRoundUp } from '@/utils/roundUpSlug'

const view = ref('list')
const issues = ref([])
const loading = ref(false)
const loadError = ref('')
const deletingIssueId = ref('')

const newIssue = reactive({ title: '', issueDate: todayStr(), active: true })
const creatingIssue = ref(false)
const createError = ref('')

const issue = ref(null)
const issueForm = reactive({ title: '', slug: '', issueDate: '', active: true })
const slugTouched = ref(false)
const savingIssue = ref(false)
const issueFormError = ref('')
const deletingIssue = ref(false)

const newPageFile = ref(null)
const addingPage = ref(false)
const addPageError = ref('')
const deletingPageId = ref('')

const replaceFiles = reactive({})
const uploadingPageImage = reactive({})
const pageImageError = reactive({})

const pageCaptionDraft = reactive({})
const savingCaption = reactive({})

const selectedTextBoxId = ref(null)
const textBoxDraft = reactive({ text: '', fontSizePx: 18, color: '#ffffff' })
const savingTextBox = ref(false)
const textBoxError = ref('')

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

function formatIssueDate(d) {
  return new Date(d).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function toDateInputValue(d) {
  return new Date(d).toISOString().slice(0, 10)
}

async function loadIssues() {
  loading.value = true
  loadError.value = ''
  try {
    const res = await $fetch('/api/admin/round-up-issues')
    issues.value = res?.issues || []
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to load Round-Up issues'
  } finally {
    loading.value = false
  }
}

async function createIssue() {
  createError.value = ''
  if (!newIssue.title.trim()) { createError.value = 'Title is required.'; return }
  creatingIssue.value = true
  try {
    const res = await $fetch('/api/admin/round-up-issues', {
      method: 'POST',
      body: { title: newIssue.title.trim(), issueDate: newIssue.issueDate, active: newIssue.active },
    })
    Object.assign(newIssue, { title: '', issueDate: todayStr(), active: true })
    await loadIssues()
    await openEditor(res.id)
  } catch (e) {
    createError.value = e?.data?.statusMessage || 'Failed to create issue'
  } finally {
    creatingIssue.value = false
  }
}

async function openEditor(id) {
  issueFormError.value = ''
  try {
    const res = await $fetch(`/api/admin/round-up-issues/${id}`)
    issue.value = res
    slugTouched.value = true
    Object.assign(issueForm, { title: res.title, slug: res.slug, issueDate: toDateInputValue(res.issueDate), active: !!res.active })
    for (const p of res.pages) {
      pageCaptionDraft[p.id] = { text: p.captionText || '', enabled: !!p.captionEnabled }
    }
    view.value = 'editor'
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to load issue'
  }
}

function backToList() {
  view.value = 'list'
  issue.value = null
  selectedTextBoxId.value = null
  loadIssues()
}

function onTitleInput() {
  if (!slugTouched.value) issueForm.slug = slugifyRoundUp(issueForm.title)
}

async function saveIssueMeta() {
  issueFormError.value = ''
  if (!issueForm.title.trim()) { issueFormError.value = 'Title is required.'; return }
  if (!issueForm.slug.trim()) { issueFormError.value = 'Slug is required.'; return }
  savingIssue.value = true
  try {
    await $fetch(`/api/admin/round-up-issues/${issue.value.id}`, {
      method: 'PUT',
      body: {
        title: issueForm.title.trim(),
        slug: issueForm.slug.trim().toLowerCase(),
        issueDate: issueForm.issueDate,
        active: issueForm.active,
      },
    })
    issue.value.title = issueForm.title.trim()
    issue.value.slug = issueForm.slug.trim().toLowerCase()
  } catch (e) {
    issueFormError.value = e?.data?.statusMessage || 'Failed to save issue details'
  } finally {
    savingIssue.value = false
  }
}

async function deleteIssue() {
  if (!confirm(`Delete "${issue.value.title}"? This deletes all of its pages and can't be undone.`)) return
  deletingIssue.value = true
  try {
    await $fetch(`/api/admin/round-up-issues/${issue.value.id}`, { method: 'DELETE' })
    backToList()
  } catch (e) {
    issueFormError.value = e?.data?.statusMessage || 'Failed to delete issue'
  } finally {
    deletingIssue.value = false
  }
}

async function removeIssue(i) {
  if (!confirm(`Delete "${i.title}"? This deletes all of its pages and can't be undone.`)) return
  deletingIssueId.value = i.id
  try {
    await $fetch(`/api/admin/round-up-issues/${i.id}`, { method: 'DELETE' })
    await loadIssues()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete issue'
  } finally {
    deletingIssueId.value = ''
  }
}

function onNewPageFile(e) {
  addPageError.value = ''
  newPageFile.value = e.target.files?.[0] || null
}

async function addPage() {
  if (!newPageFile.value) return
  addingPage.value = true
  addPageError.value = ''
  try {
    const fd = new FormData()
    fd.append('image', newPageFile.value)
    const page = await $fetch(`/api/admin/round-up-issues/${issue.value.id}/pages`, { method: 'POST', body: fd })
    page.textBoxes = []
    issue.value.pages.push(page)
    pageCaptionDraft[page.id] = { text: '', enabled: false }
    newPageFile.value = null
  } catch (e) {
    addPageError.value = e?.data?.statusMessage || 'Upload failed'
  } finally {
    addingPage.value = false
  }
}

async function deletePage(page) {
  if (!confirm('Delete this page? This can\'t be undone.')) return
  deletingPageId.value = page.id
  try {
    await $fetch(`/api/admin/round-up-pages/${page.id}`, { method: 'DELETE' })
    issue.value.pages = issue.value.pages.filter(p => p.id !== page.id)
    delete pageCaptionDraft[page.id]
    if (selectedTextBoxId.value && page.textBoxes.some(t => t.id === selectedTextBoxId.value)) selectedTextBoxId.value = null
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete page'
  } finally {
    deletingPageId.value = ''
  }
}

async function movePage(page, direction) {
  const pages = issue.value.pages
  const idx = pages.findIndex(p => p.id === page.id)
  const otherIdx = idx + direction
  if (otherIdx < 0 || otherIdx >= pages.length) return
  const other = pages[otherIdx]
  const [a, b] = [page.sortOrder, other.sortOrder]
  try {
    // One request, swapped in a single DB transaction server-side — never two independent PUTs
    // that could leave the pair half-swapped if one succeeded and the other didn't.
    await $fetch(`/api/admin/round-up-pages/${page.id}/swap-order`, { method: 'POST', body: { otherPageId: other.id } })
    page.sortOrder = b
    other.sortOrder = a
    pages.sort((x, y) => x.sortOrder - y.sortOrder)
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to reorder pages'
  }
}

function onReplaceImageFile(page, e) {
  pageImageError[page.id] = ''
  replaceFiles[page.id] = e.target.files?.[0] || null
}

async function replaceImage(page) {
  const file = replaceFiles[page.id]
  if (!file) return
  uploadingPageImage[page.id] = true
  pageImageError[page.id] = ''
  try {
    const fd = new FormData()
    fd.append('image', file)
    const res = await $fetch(`/api/admin/round-up-pages/${page.id}/image`, { method: 'POST', body: fd })
    page.imagePath = res.imagePath
    replaceFiles[page.id] = null
  } catch (e) {
    pageImageError[page.id] = e?.data?.statusMessage || 'Upload failed'
  } finally {
    uploadingPageImage[page.id] = false
  }
}

async function saveCaption(page) {
  savingCaption[page.id] = true
  try {
    const draft = pageCaptionDraft[page.id]
    await $fetch(`/api/admin/round-up-pages/${page.id}`, {
      method: 'PUT',
      body: { captionText: draft.text.trim(), captionEnabled: draft.enabled },
    })
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to save caption'
  } finally {
    savingCaption[page.id] = false
  }
}

async function addTextBox(page) {
  textBoxError.value = ''
  try {
    const tb = await $fetch(`/api/admin/round-up-pages/${page.id}/text-boxes`, {
      method: 'POST',
      body: { text: 'New text' },
    })
    page.textBoxes.push(tb)
    selectTextBox(tb)
  } catch (e) {
    textBoxError.value = e?.data?.statusMessage || 'Failed to add text box'
  }
}

function selectTextBox(tb) {
  selectedTextBoxId.value = tb.id
  Object.assign(textBoxDraft, { text: tb.text, fontSizePx: tb.fontSizePx, color: tb.color })
}

async function saveTextBoxDraft(page) {
  const tb = page.textBoxes.find(t => t.id === selectedTextBoxId.value)
  if (!tb) return
  if (!textBoxDraft.text.trim()) { textBoxError.value = 'Text box content cannot be empty'; return }
  savingTextBox.value = true
  textBoxError.value = ''
  try {
    await $fetch(`/api/admin/round-up-text-boxes/${tb.id}`, {
      method: 'PUT',
      body: {
        text: textBoxDraft.text.trim(),
        fontSizePx: Math.trunc(Number(textBoxDraft.fontSizePx)) || 18,
        color: textBoxDraft.color,
        xPercent: tb.xPercent,
        yPercent: tb.yPercent,
        widthPercent: tb.widthPercent,
        heightPercent: tb.heightPercent,
      },
    })
    tb.text = textBoxDraft.text.trim()
    tb.fontSizePx = Math.trunc(Number(textBoxDraft.fontSizePx)) || 18
    tb.color = textBoxDraft.color
  } catch (e) {
    textBoxError.value = e?.data?.statusMessage || 'Failed to save text box'
  } finally {
    savingTextBox.value = false
  }
}

async function deleteTextBox(page) {
  const tb = page.textBoxes.find(t => t.id === selectedTextBoxId.value)
  if (!tb) return
  if (!confirm('Delete this text box?')) return
  try {
    await $fetch(`/api/admin/round-up-text-boxes/${tb.id}`, { method: 'DELETE' })
    page.textBoxes = page.textBoxes.filter(t => t.id !== tb.id)
    selectedTextBoxId.value = null
  } catch (e) {
    textBoxError.value = e?.data?.statusMessage || 'Failed to delete text box'
  }
}

function textBoxStyle(tb) {
  return {
    left: tb.xPercent + '%',
    top: tb.yPercent + '%',
    width: tb.widthPercent + '%',
    height: tb.heightPercent + '%',
    fontSize: tb.fontSizePx + 'px',
    color: tb.color,
  }
}

/* ── Drag-to-move / drag-to-resize text boxes on the preview ── */
const previewRefs = {}
function setPreviewRef(pageId, el) {
  if (el) previewRefs[pageId] = el
  else delete previewRefs[pageId]
}

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)) }

let dragState = null

function startDrag(e, page, tb, mode) {
  selectTextBox(tb)
  const rect = previewRefs[page.id]?.getBoundingClientRect()
  if (!rect) return
  dragState = {
    page, tb, mode,
    rect,
    startClientX: e.clientX,
    startClientY: e.clientY,
    startX: tb.xPercent, startY: tb.yPercent,
    startWidth: tb.widthPercent, startHeight: tb.heightPercent,
  }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', stopDrag, { once: true })
}

function onDragMove(e) {
  if (!dragState) return
  const { tb, mode, rect, startClientX, startClientY, startX, startY, startWidth, startHeight } = dragState
  const dxPct = ((e.clientX - startClientX) / rect.width) * 100
  const dyPct = ((e.clientY - startClientY) / rect.height) * 100
  if (mode === 'move') {
    tb.xPercent = clamp(startX + dxPct, 0, 100 - tb.widthPercent)
    tb.yPercent = clamp(startY + dyPct, 0, 100 - tb.heightPercent)
  } else {
    tb.widthPercent = clamp(startWidth + dxPct, 5, 100 - tb.xPercent)
    tb.heightPercent = clamp(startHeight + dyPct, 5, 100 - tb.yPercent)
  }
}

async function stopDrag() {
  window.removeEventListener('pointermove', onDragMove)
  if (!dragState) return
  const { tb } = dragState
  dragState = null
  try {
    await $fetch(`/api/admin/round-up-text-boxes/${tb.id}`, {
      method: 'PUT',
      body: {
        text: tb.text,
        xPercent: tb.xPercent,
        yPercent: tb.yPercent,
        widthPercent: tb.widthPercent,
        heightPercent: tb.heightPercent,
        fontSizePx: tb.fontSizePx,
        color: tb.color,
      },
    })
  } catch (e) {
    textBoxError.value = e?.data?.statusMessage || 'Failed to save text box position'
  }
}

onMounted(loadIssues)
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onDragMove)
})
</script>

<style scoped>
.rup-page-preview {
  position: relative;
  display: inline-block;
  max-width: 100%;
  touch-action: none;
}
.rup-page-preview img {
  display: block;
  width: 420px;
  max-width: 100%;
  height: auto;
}
.rup-text-box {
  position: absolute;
  box-sizing: border-box;
  border: 1px dashed rgba(99, 102, 241, 0.8);
  background: rgba(0, 0, 0, 0.15);
  overflow: hidden;
  cursor: move;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 2px;
  user-select: none;
}
.rup-text-box--selected {
  border-color: #4f46e5;
  border-style: solid;
  background: rgba(79, 70, 229, 0.2);
}
.rup-text-box-label {
  font-weight: 700;
  line-height: 1.1;
  word-break: break-word;
  pointer-events: none;
}
.rup-text-box-resize {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 12px;
  height: 12px;
  background: #4f46e5;
  cursor: nwse-resize;
}
</style>
