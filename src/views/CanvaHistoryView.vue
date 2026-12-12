<template>
  <div class="view-container">
    <div class="settings-content canva-history-content">
      <RouterLink :to="{ name: 'Projects' }">回專題總覽</RouterLink>
      <h2>Canva 版本紀錄</h2>
      <p v-if="loadError" class="conversation-error" role="alert">{{ loadError }}</p>
      <p v-else-if="!project" role="status">載入專題中…</p>
      <template v-else>
        <section class="settings-card card canva-history-card">
          <h3>同步到「{{ project.title }}」</h3>
          <ol class="canva-history-instructions">
            <li>把「同步 Canva 版本紀錄」拖到桌面瀏覽器的書籤列。</li>
            <li>在 Canva 開啟設計的「檔案 → 版本紀錄」，點書籤，等清單讀取完成。</li>
            <li>開啟「影片亮點變更」並點「掃描差異頁」。工具會讀取編輯者、改動範圍和可用的版本縮圖。</li>
            <li>點「送到 TeamFlow 核對」，對應編輯者後再儲存。</li>
          </ol>
          <div class="canva-history-actions">
            <a :href="bookmarklet" draggable="true" class="btn btn-primary" @click.prevent="notice = '請將此連結拖到瀏覽器書籤列。'">
              <AppIcon name="history" /> 同步 Canva 版本紀錄
            </a>
            <button class="btn btn-secondary" type="button" @click="copyBookmarklet">複製書籤程式</button>
          </div>
          <label class="conversation-field">
            <span>或匯入書籤下載的 JSON</span>
            <input class="form-input" type="file" accept=".json,application/json" @change="readFile" />
          </label>
          <p v-if="relayId && !draft && !notice" class="conversation-note" role="status">等待 Canva 傳來紀錄。</p>
          <p v-if="notice" class="conversation-note" role="status">{{ notice }}</p>
          <p v-if="draftError" class="conversation-error" role="alert">{{ draftError }}</p>
        </section>

        <form v-if="draft" ref="mappingForm" class="settings-card card canva-history-card" @submit.prevent="save">
          <h3>{{ editingMappings ? '補填這批紀錄的組員對應' : '核對這批紀錄' }}</h3>
          <p>Canva 設計 {{ draft.designId }} · {{ draft.records.length }} 筆{{ draft.reachedEnd ? '' : ' · 未讀到清單末尾' }}</p>
          <p class="conversation-note">版本時間、編輯者與已取得的亮點會分享給此專題組員，可用於 Canva 簡報評分。</p>
          <p v-if="jointVersionCount" class="conversation-note">已辨識 {{ jointVersionCount }} 筆多人共編版本。各編輯者可依姓名分別對應。</p>
          <div v-if="authors.length && !editingMappings" class="canva-history-mappings">
            <label v-for="author in authors" :key="author" class="conversation-field">
              <span>{{ author }}</span>
              <select v-model="mapping[author]" class="form-select" :disabled="saving">
                <option value="">未對應組員</option>
                <option v-for="member in project.members" :key="member.id" :value="member.id">{{ member.name }}</option>
              </select>
            </label>
          </div>
          <template v-if="unknownVersions.length">
            <h4>對應未辨識編輯者</h4>
            <p v-if="(draft.collectorRevision ?? 0) < 2" class="conversation-note">
              這批紀錄使用較舊的書籤。若 Canva 有顯示編輯者姓名，請換成上方的新書籤後重新同步。
            </p>
            <div class="canva-history-preview-grid">
              <article v-for="{ record, index } in unknownVersions" :key="index" class="canva-history-preview-card">
                <p class="conversation-note" :id="`canva-version-${index}`">
                  {{ record.timestamp }} · {{ record.changedPreview?.page ? `第 ${record.changedPreview.page} 頁` : '頁次未辨識' }}
                </p>
                <div v-if="record.changedPreview?.imageUrl && !failedPreviews.has(index)" class="canva-history-preview">
                  <img :src="record.changedPreview.imageUrl" alt="Canva 投影片版本預覽"
                    loading="lazy" referrerpolicy="no-referrer" @error="failedPreviews.add(index)" />
                  <span v-for="(region, regionIndex) in record.changedPreview.regions" :key="regionIndex"
                    class="canva-history-preview-region" aria-hidden="true"
                    :style="{ inset: `${region.top}% ${100 - region.right}% ${100 - region.bottom}% ${region.left}%` }" />
                </div>
                <p v-else class="conversation-note">
                  {{ record.changedPreview?.imageUrl ? '預覽照片無法載入，可回 Canva 依時間與頁次核對。' : '這個版本沒有照片，可用新版書籤重新同步。' }}
                </p>
                <label class="conversation-field">
                  <span>{{ record.changedPreview?.regions?.length ? '這個區域是誰做的？' : '誰編輯了這個版本？' }}</span>
                  <select v-model="recordMapping[index]" class="form-select" :disabled="saving" :aria-describedby="`canva-version-${index}`">
                    <option value="">選擇組員</option>
                    <option v-for="member in project.members" :key="member.id" :value="member.id">{{ member.name }}</option>
                  </select>
                </label>
              </article>
            </div>
          </template>
          <CanvaHistoryTimeline :records="mappedRecords" :members="project.members" :mappings="selectedMappings" />
          <div class="canva-history-actions">
            <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? '儲存中…' : editingMappings ? '儲存組員對應' : '儲存到專題' }}</button>
            <button type="button" class="btn btn-secondary" :disabled="saving" @click="discardDraft">取消</button>
          </div>
        </form>

        <section class="settings-card card canva-history-card">
          <h3>已匯入的版本紀錄</h3>
          <p v-if="historyError" class="conversation-error" role="alert">{{ historyError }}</p>
          <p v-else-if="!imports.length" class="conversation-note" role="status">{{ loading ? '載入中…' : '還沒有匯入紀錄。' }}</p>
          <details v-for="snapshot in imports" :key="snapshot.importId" class="canva-history-entry"
            @toggle="($event.target as HTMLDetailsElement).open && loadContribution(snapshot.importId)">
            <summary>{{ new Date(snapshot.importedAt).toLocaleString('zh-TW') }} · {{ snapshot.importedByName || '原匯入者' }} · {{ snapshot.records.length }} 筆</summary>
            <p class="conversation-note">Canva 設計 {{ snapshot.designId }}{{ snapshot.reachedEnd ? '' : ' · 未讀到清單末尾' }}</p>
            <button v-if="snapshot.canEditMappings && snapshot.records.some(record => !record.author && !record.authors?.length)"
              class="btn btn-secondary btn-sm" type="button" :disabled="!!draft || saving" @click="editRecordMappings(snapshot)">
              對應未辨識編輯者
            </button>
            <SlideGradeReport v-if="contributions[snapshot.importId]?.grade" :grade="contributions[snapshot.importId].grade!"
              :member-name="memberName" initially-open contributions-only />
            <p v-else-if="contributions[snapshot.importId]?.loading" class="conversation-note" role="status">正在載入組員成果。</p>
            <p v-else-if="contributions[snapshot.importId]?.error" class="conversation-error" role="alert">目前無法載入組員成果。</p>
            <p v-else class="conversation-note">完成 Canva 簡報評分後，這裡會顯示這批紀錄中可查閱的組員成果。</p>
            <CanvaHistoryTimeline :records="snapshot.records" :members="project.members" :mappings="snapshot.mappings" />
          </details>
          <button v-if="nextCursor || historyError" type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadHistory(!historyError)">
            {{ historyError ? '重新載入' : '載入更多紀錄' }}
          </button>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import AppIcon from '../components/common/AppIcon.vue';
import CanvaHistoryTimeline from '../components/dashboard/CanvaHistoryTimeline.vue';
import SlideGradeReport from '../components/dashboard/SlideGradeReport.vue';
import collector from '../utils/canva-history-bookmarklet.js?raw';
import { isCanvaPreviewImageUrl } from '../utils/canva-preview-image.mjs';
import type { CanvaHistoryDraft, CanvaSlideRegion, ConversationGrade, Project, SavedCanvaHistory } from '../types';

defineOptions({ name: 'CanvaHistoryView' });
const route = useRoute();
const router = useRouter();
const projectId = computed(() => String(route.params.projectId));
const relayId = computed(() => new URLSearchParams(route.hash.slice(1)).get('canvaSync'));
const project = ref<Project | null>(null);
const loadError = ref('');
const draft = ref<CanvaHistoryDraft | null>(null);
const draftError = ref('');
const notice = ref('');
const mapping = ref<Record<string, string>>(Object.create(null));
const recordMapping = ref<Record<number, string>>({});
const failedPreviews = ref(new Set<number>());
const editingMappings = ref(false);
const mappingForm = ref<HTMLFormElement>();
const saving = ref(false);
const imports = ref<SavedCanvaHistory[]>([]);
const loading = ref(false);
const historyError = ref('');
const nextCursor = ref<string | null>(null);
const contributions = ref<Record<string, { loading?: boolean; error?: boolean; grade?: ConversationGrade }>>({});
let projectRequest = 0;
let historyRequest = 0;
let acknowledgedId: string | null = null;
const authors = computed(() => Array.from(new Set(draft.value?.records.flatMap(record => record.authors || [record.author]).filter(Boolean))));
const jointVersionCount = computed(() => draft.value?.records.filter(record => record.authors?.length).length ?? 0);
const selectedMappings = computed(() => authors.value
  .filter(author => mapping.value[author]).map(author => ({ author, memberId: mapping.value[author] })));
const unknownVersions = computed(() => draft.value?.records.flatMap((record, index) => record.author.trim() || record.authors?.length ? [] : [{ record, index }]) ?? []);
const mappedRecords = computed(() => draft.value?.records.map((record, index) =>
  record.author.trim() || record.authors?.length ? record : { ...record, mappedMemberId: recordMapping.value[index] || undefined }) ?? []);
const memberName = (id: string) => project.value?.members.find(member => member.id === id)?.name || '已離開的成員';

async function loadContribution(importId: string) {
  const target = projectId.value;
  if (contributions.value[importId]?.loading) return;
  contributions.value[importId] = { loading: true };
  try {
    const { grades } = await api.getConversationGrades(target, null, undefined, false, importId);
    if (projectId.value === target) contributions.value[importId] = {
      grade: grades.find(grade => grade.contributionReport?.members.some(member => member.changes.some(change => change.observed))) || grades[0]
    };
  } catch {
    if (projectId.value === target) contributions.value[importId] = { error: true };
  }
}
const bookmarklet = computed(() => {
  const path = router.resolve({ name: 'CanvaHistory', params: { projectId: projectId.value } }).href;
  const destination = new URL(path, window.location.origin);
  return 'javascript:' + encodeURIComponent(`void (${collector.trim()})(${JSON.stringify(destination.href)}, ${isCanvaPreviewImageUrl.toString()});`);
});

function readDraft(input: unknown): CanvaHistoryDraft {
  const value = input as Partial<CanvaHistoryDraft> | null;
  if (!value || value.version !== 1 || typeof value.importId !== 'string' ||
      (value.collectorRevision !== undefined && (!Number.isSafeInteger(value.collectorRevision) || value.collectorRevision < 1)) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.importId) ||
      typeof value.designId !== 'string' || !/^[A-Za-z0-9_-]{6,80}$/.test(value.designId) ||
      typeof value.reachedEnd !== 'boolean' || !Array.isArray(value.records) || value.records.length < 1 ||
      value.records.length > 1000 || value.records.some(record =>
        !record || typeof record.author !== 'string' || record.author.length > 160 ||
        typeof record.timestamp !== 'string' || !record.timestamp.trim() || record.timestamp.length > 120 ||
        /[\u0000-\u001f]/.test(record.author + record.timestamp) ||
        (record.authors !== undefined && (!Array.isArray(record.authors) || !!record.author.trim() ||
          record.authors.length < 2 || record.authors.length > 50 || record.authors.some(name =>
            typeof name !== 'string' || !name.trim() || name.length > 160 || /[\u0000-\u001f]/.test(name)) ||
          new Set(record.authors.map(name => name.trim())).size !== record.authors.length)) ||
        (record.changedPages !== undefined && (!Array.isArray(record.changedPages) || record.changedPages.length > 1000 ||
          record.changedPages.some(item => !item || !Number.isInteger(item.page) || item.page < 1 || item.page > 1000 ||
            (item.regions !== undefined && !validRegions(item.regions))) ||
          new Set(record.changedPages.map(item => item.page)).size !== record.changedPages.length)) ||
        (record.minute !== null && (!Number.isSafeInteger(record.minute) || Math.abs(record.minute) > 200_000_000)) ||
        (record.visualScan !== undefined && !validVisualScan(record.visualScan)) ||
        (record.changedPreview !== undefined && (!record.changedPreview || typeof record.changedPreview.hasHighlight !== 'boolean' ||
          (record.changedPreview.imageUrl !== undefined &&
            (record.changedPreview.page === null || !isCanvaPreviewImageUrl(record.changedPreview.imageUrl))) ||
          (record.changedPreview.matchedThumbnail !== undefined &&
            (record.changedPreview.matchedThumbnail !== true || record.changedPreview.page === null)) ||
          (record.changedPreview.page !== null && (!Number.isInteger(record.changedPreview.page) ||
            record.changedPreview.page < 1 || record.changedPreview.page > 1000)) ||
          (record.changedPreview.regions !== undefined && (!Array.isArray(record.changedPreview.regions) ||
            record.changedPreview.regions.length > 12 ||
            record.changedPreview.hasHighlight !== (record.changedPreview.regions.length > 0) ||
            record.changedPreview.regions.some(region => !region ||
              ![region.left, region.top, region.right, region.bottom].every(point => Number.isInteger(point) && point >= 0 && point <= 100) ||
              region.left >= region.right || region.top >= region.bottom))))) ||
        (record.highlights !== undefined && (!Array.isArray(record.highlights) || record.highlights.length > 12 ||
          record.highlights.some(item => !item || typeof item.label !== 'string' || item.label.length > 120 ||
            /[\u0000-\u001f]/.test(item.label) ||
            (item.visual !== undefined && item.visual !== true) ||
            (item.page === null ? !item.label.trim() : !Number.isInteger(item.page) || item.page < 1 || item.page > 1000)))))) {
    throw new Error('無法讀取版本紀錄，請重新使用 Canva 同步書籤。');
  }
  return {
    version: 1, importId: value.importId, designId: value.designId, reachedEnd: value.reachedEnd,
    ...(value.collectorRevision ? { collectorRevision: value.collectorRevision } : {}),
    records: value.records.map(({ timestamp, author, authors, minute, highlights, visualScan, changedPreview, changedPages }) => ({
      timestamp, author, minute, ...(authors ? { authors: authors.map(name => name.trim()) } : {}),
      ...(changedPages ? { changedPages: changedPages.map(({ page, regions }) => ({ page,
        ...(regions ? { regions: regions.map(({ left, top, right, bottom }) => ({ left, top, right, bottom })) } : {}) })) } : {}),
      ...(changedPreview ? { changedPreview: { page: changedPreview.page, hasHighlight: changedPreview.hasHighlight,
        ...(changedPreview.imageUrl ? { imageUrl: changedPreview.imageUrl } : {}),
        ...(changedPreview.matchedThumbnail ? { matchedThumbnail: true } : {}),
        ...(changedPreview.regions ? { regions: changedPreview.regions.map(({ left, top, right, bottom }) => ({ left, top, right, bottom })) } : {}) } } : {}),
      ...(visualScan ? { visualScan: { inspected: visualScan.inspected, changed: visualScan.changed, reachedEnd: visualScan.reachedEnd } } : {}),
      ...(highlights ? { highlights: highlights.map(({ page, label, visual }) => ({ page, label, ...(visual ? { visual } : {}) })) } : {})
    }))
  };
}

function validRegions(regions: CanvaSlideRegion[]) {
  return Array.isArray(regions) && regions.length <= 12 && regions.every(region => region &&
    [region.left, region.top, region.right, region.bottom].every(point => Number.isInteger(point) && point >= 0 && point <= 100) &&
    region.left < region.right && region.top < region.bottom);
}

function validVisualScan(value: NonNullable<CanvaHistoryDraft['records'][number]['visualScan']>) {
  if (!value || typeof value.reachedEnd !== 'boolean' || !Array.isArray(value.inspected) ||
      !Array.isArray(value.changed) || value.inspected.length > 1000 || value.changed.length > value.inspected.length ||
      value.inspected.some(page => !Number.isInteger(page) || page < 1 || page > 1000)) return false;
  const pages = new Set(value.inspected);
  return value.changed.every(page => pages.has(page));
}

function setDraft(value: CanvaHistoryDraft) {
  draft.value = value;
  failedPreviews.value.clear();
  editingMappings.value = false;
  recordMapping.value = Object.fromEntries(unknownVersions.value.map(({ index }) => [index, '']));
  mapping.value = Object.create(null);
  for (const author of authors.value) {
    const matches = project.value?.members.filter(member => member.name.trim() === author) ?? [];
    mapping.value[author] = matches.length === 1 ? matches[0].id : '';
  }
  draftError.value = '';
  notice.value = '已收到紀錄，請核對編輯者和對應組員。';
}

async function editRecordMappings(snapshot: SavedCanvaHistory) {
  setDraft(snapshot);
  editingMappings.value = true;
  mapping.value = Object.assign(Object.create(null), Object.fromEntries(snapshot.mappings.map(item => [item.author, item.memberId])));
  recordMapping.value = Object.fromEntries(unknownVersions.value.map(({ record, index }) => [
    index, project.value?.members.some(member => member.id === record.mappedMemberId) ? record.mappedMemberId! : ''
  ]));
  await nextTick();
  mappingForm.value?.querySelector('select')?.focus();
}

function receiveDraft(event: MessageEvent) {
  if (!project.value || !relayId.value || !window.opener || event.source !== window.opener ||
      !['https://canva.com', 'https://www.canva.com'].includes(event.origin) ||
      event.data?.type !== 'teamflow:canva-history' || event.data?.snapshot?.importId !== relayId.value) return;
  try {
    if (acknowledgedId !== relayId.value) {
      setDraft(readDraft(event.data.snapshot));
      acknowledgedId = relayId.value;
    }
    window.opener.postMessage({ type: 'teamflow:canva-history-received', importId: relayId.value }, event.origin);
  } catch (error) {
    draftError.value = (error as Error).message;
  }
}

async function copyBookmarklet() {
  try {
    await navigator.clipboard.writeText(bookmarklet.value);
    notice.value = '已複製。可貼到手動新增的書籤網址欄。';
  } catch {
    notice.value = '無法使用剪貼簿，請將按鈕拖到書籤列。';
  }
}

async function readFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const target = projectId.value;
  input.value = '';
  if (!file || saving.value) return;
  try {
    if (file.size > 240 * 1024) throw new Error('版本紀錄檔案太大。');
    const value = readDraft(JSON.parse(await file.text()));
    if (target === projectId.value && !saving.value) setDraft(value);
  } catch (error) {
    if (target === projectId.value) draftError.value = error instanceof SyntaxError ? '請上傳書籤下載的 JSON 檔案。' : (error as Error).message;
  }
}

function discardDraft() {
  draft.value = null;
  mapping.value = Object.create(null);
  recordMapping.value = {};
  editingMappings.value = false;
  draftError.value = '';
  notice.value = '';
}

async function loadHistory(more = false) {
  if (more && (loading.value || !nextCursor.value)) return;
  const request = ++historyRequest;
  loading.value = true;
  historyError.value = '';
  try {
    const page = await api.getCanvaHistory(projectId.value, more ? nextCursor.value : null);
    if (request !== historyRequest) return;
    imports.value = more ? [...imports.value, ...page.imports] : page.imports;
    nextCursor.value = page.nextCursor;
  } catch (error) {
    if (request === historyRequest) historyError.value = (error as Error).message;
  } finally {
    if (request === historyRequest) loading.value = false;
  }
}

async function save() {
  if (!draft.value || saving.value || !project.value) return;
  const target = projectId.value;
  saving.value = true;
  draftError.value = '';
  try {
    if (editingMappings.value) {
      const changes = unknownVersions.value.flatMap(({ record, index }) => {
        const memberId = recordMapping.value[index] || '';
        return memberId === (record.mappedMemberId || '') ? [] : [{ recordIndex: index, memberId }];
      });
      if (changes.length) await api.updateCanvaRecordMappings(target, draft.value.importId, changes);
    } else {
      await api.saveCanvaHistory(target, { ...draft.value, records: mappedRecords.value, mappings: selectedMappings.value });
    }
    if (target !== projectId.value) return;
    discardDraft();
    notice.value = '版本紀錄已儲存到專題。';
    await loadHistory();
  } catch (error) {
    if (target === projectId.value) draftError.value = (error as Error).message;
  } finally {
    saving.value = false;
  }
}

watch(projectId, async id => {
  contributions.value = {};
  const request = ++projectRequest;
  historyRequest++;
  project.value = null;
  imports.value = [];
  nextCursor.value = null;
  loading.value = false;
  acknowledgedId = null;
  discardDraft();
  loadError.value = '';
  try {
    const result = await api.getProject(id);
    if (request !== projectRequest) return;
    project.value = result.project;
    void loadHistory();
  } catch (error) {
    if (request === projectRequest) loadError.value = (error as Error).message;
  }
}, { immediate: true });

onMounted(() => window.addEventListener('message', receiveDraft));
onBeforeUnmount(() => {
  window.removeEventListener('message', receiveDraft);
  projectRequest++;
  historyRequest++;
});
</script>
