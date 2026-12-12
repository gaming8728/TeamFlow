<template>
  <section class="canva-contribution">
    <h4>組員改動與評分</h4>
    <p class="conversation-note">讀取這份簡報的已同步版本。附上同一頁的前後版本截圖，讓 AI 辨識實際改動，也可手動填寫。</p>
    <div class="canva-history-actions">
      <button type="button" class="btn btn-secondary btn-sm" :disabled="!shareUrl || loading" @click="load">
        {{ loading ? '讀取中…' : '讀取已同步版本' }}
      </button>
      <RouterLink :to="{ name: 'CanvaHistory', params: { projectId: project.id } }" target="_blank" rel="noopener noreferrer">
        開啟 Canva 版本同步與組員對應
      </RouterLink>
    </div>
    <p v-if="message" class="conversation-note" role="status">{{ message }}</p>
    <p v-if="error" class="conversation-error" role="alert">{{ error }}</p>
    <template v-if="imports.length">
      <label v-if="imports.length > 1" class="conversation-field">
        <span>選擇匯入紀錄</span>
        <select v-model="importId" class="form-select" :disabled="loading">
          <option v-for="item in imports" :key="item.importId" :value="item.importId">
            {{ new Date(item.importedAt).toLocaleString('zh-TW') }} · {{ item.records.length }} 筆
          </option>
        </select>
      </label>
      <p class="conversation-note">{{ versions.length }} 筆版本已對應目前專題組員。{{ selected?.reachedEnd ? '' : ' 版本清單可能未讀完。' }}</p>
      <label v-if="availableHighlights" class="canva-history-actions">
        <input v-model="includeHighlights" type="checkbox" />
        帶入組員的 Canva 建立與編輯證據（{{ availableHighlights }} 項）
      </label>
      <small v-if="availableHighlights" class="conversation-note">評分報告會保留所有有版本證據的頁次，並標示 AI 本次可核對的成果。</small>
      <template v-if="includeHighlights && backgroundCandidates.length">
        <h4>核對疑似共用底圖</h4>
        <p class="conversation-note">同一組員在多頁都有接近整頁的亮點。確認為共用底圖後，AI 會合併為一項貢獻。待核對的亮點暫緩歸屬。</p>
        <label v-for="candidate in backgroundCandidates" :key="candidate.memberId" class="conversation-field">
          <span>{{ memberName(candidate.memberId) }} · 第 {{ candidate.pages.join('、') }} 頁</span>
          <select v-model="backgroundChoices[candidate.memberId]" class="form-select">
            <option value="">待核對</option>
            <option value="background">確認為共用底圖</option>
            <option value="page-edit">視為各頁改動</option>
          </select>
        </label>
      </template>
      <p v-if="!versions.length" class="conversation-note">請在 Canva 版本同步頁重新匯入並核對組員，再按一次「讀取已同步版本」。</p>
      <div v-for="(row, index) in rows" :key="row.key" class="canva-contribution-row">
        <div class="task-detail-tabs canva-contribution-description" role="group" :aria-label="`第 ${index + 1} 筆改動的證據方式`">
          <button type="button" :aria-pressed="row.mode === 'note'" @click="setMode(row, 'note')">填寫改動</button>
          <button type="button" :aria-pressed="row.mode === 'comparison'"
            :disabled="row.mode === 'note' && (comparisonCount >= 8 || !versions.some(item => item.previous))"
            @click="setMode(row, 'comparison')">比較前後截圖</button>
        </div>
        <label class="conversation-field">
          <span>版本與組員</span>
          <select v-model.number="row.recordIndex" class="form-select" required @change="clearScreenshots(row)">
            <option value="">選擇版本</option>
            <option v-for="item in versions" :key="item.recordIndex" :value="item.recordIndex"
              :disabled="row.mode === 'comparison' && !item.previous">
              {{ item.memberName }} · {{ item.timestamp }}
            </option>
          </select>
        </label>
        <label class="conversation-field">
          <span>投影片頁次</span>
          <input v-model.number="row.page" type="number" min="1" max="1000" step="1" class="form-input" required />
        </label>
        <template v-if="row.mode === 'comparison'">
          <p class="conversation-note canva-contribution-description">
            請在 Canva 依序打開下列兩個版本，各截取同一張投影片的完整畫面。
          </p>
          <label class="conversation-field canva-contribution-description">
            <span>上一筆已匯入版本 · {{ previousVersion(row.recordIndex)?.timestamp || '請先選擇版本' }}</span>
            <input :key="`before-${row.recordIndex}`" type="file" class="form-input" accept="image/png,image/jpeg,image/webp"
              required @change="chooseScreenshot($event, row, 'before')" />
          </label>
          <label class="conversation-field canva-contribution-description">
            <span>選定版本 · {{ versions.find(item => item.recordIndex === row.recordIndex)?.timestamp || '請先選擇版本' }}</span>
            <input :key="`after-${row.recordIndex}`" type="file" class="form-input" accept="image/png,image/jpeg,image/webp"
              required @change="chooseScreenshot($event, row, 'after')" />
          </label>
          <p v-if="row.imageError" class="conversation-error canva-contribution-description" role="alert">{{ row.imageError }}</p>
        </template>
        <label class="conversation-field canva-contribution-description">
          <span>{{ row.mode === 'comparison' ? '改動備註（選填）' : '這個版本改了什麼？' }}</span>
          <textarea v-model.trim="row.description" rows="2" maxlength="240" class="form-textarea" :required="row.mode === 'note'"
            placeholder="例如：新增訪談結果長條圖，並補上樣本數與來源。" />
        </label>
        <button type="button" class="btn btn-subtle btn-sm" :aria-label="`移除第 ${index + 1} 筆改動`" @click="rows.splice(index, 1)">移除</button>
      </div>
      <div class="canva-history-actions">
        <button v-if="versions.length" type="button" class="btn btn-secondary btn-sm" :disabled="rows.length >= 24"
          @click="addRow">新增改動證據</button>
        <button type="button" class="btn btn-subtle btn-sm" @click="reset">移除這批版本紀錄</button>
      </div>
      <small class="conversation-note">個人分數評估有資料支持的成果品質。只有編輯時間或尚無改動證據時，會顯示「證據不足」。</small>
      <small v-if="comparisonCount" class="conversation-note">每次最多比較 8 組截圖。請截取同一張投影片，避開 Canva 側欄和個人資料。</small>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api } from '../../api';
import { canvaBackgroundCandidates, canvaPageAttributions } from '../../utils/canva-attribution.mjs';
import type { CanvaContributionInput, Project, SavedCanvaHistory } from '../../types';

const props = defineProps<{ project: Project; shareUrl: string }>();
const model = defineModel<CanvaContributionInput | undefined>();
const imports = ref<SavedCanvaHistory[]>([]);
const importId = ref('');
const includeHighlights = ref(true);
const backgroundChoices = ref<Record<string, '' | 'background' | 'page-edit'>>({});
function memberName(id: string) {
  return props.project.members.find(member => member.id === id)?.name || '組員';
}
type EvidenceMode = 'note' | 'comparison';
type ScreenshotSide = 'before' | 'after';
type EvidenceRow = {
  key: number; recordIndex: number | ''; page: number | ''; description: string; mode: EvidenceMode;
  before: string; after: string; imageError: string;
};
const rows = ref<EvidenceRow[]>([]);
const comparisonCount = computed(() => rows.value.filter(row => row.mode === 'comparison').length);
const loading = ref(false);
const message = ref('');
const error = ref('');
let requestId = 0;
let rowKey = 0;
const selected = computed(() => imports.value.find(item => item.importId === importId.value));
function previousVersion(index: number | '') {
  if (index === '') return undefined;
  const record = selected.value?.records[index];
  const previous = selected.value?.records[index + 1];
  if (!record || !previous || (record.minute !== null && previous.minute !== null && previous.minute > record.minute)) return undefined;
  return previous;
}

const versions = computed(() => {
  const snapshot = selected.value;
  if (!snapshot) return [];
  const mappings = new Map(snapshot.mappings.map(item => [item.author, item.memberId]));
  const names = new Map(props.project.members.map(member => [member.id, member.name]));
  return snapshot.records.flatMap((record, recordIndex) => {
    const memberId = record.mappedMemberId || mappings.get(record.author);
    const memberName = memberId && names.get(memberId);
    return memberName ? [{ recordIndex, timestamp: record.timestamp, memberName, previous: previousVersion(recordIndex) }] : [];
  });
});
const pageAttributions = computed(() => {
  const snapshot = selected.value;
  if (!snapshot) return [];
  const activeMembers = new Set(props.project.members.map(member => member.id));
  const mapped = new Map(snapshot.mappings.filter(item => activeMembers.has(item.memberId)).map(item => [item.author, item.memberId]));
  return canvaPageAttributions(snapshot.records.map(record => ({
    ...record, mappedMemberId: record.mappedMemberId && activeMembers.has(record.mappedMemberId) ? record.mappedMemberId : undefined
  })), mapped);
});
const backgroundCandidates = computed(() => canvaBackgroundCandidates(pageAttributions.value));
const availableHighlights = computed(() => {
  const snapshot = selected.value;
  if (!snapshot) return 0;
  const locations = pageAttributions.value.reduce((count, item) =>
    count + Number(Boolean(item.creator?.memberId)) + item.editors.filter(editor => editor.memberId && (editor.marked || editor.regions.length)).length, 0);
  return locations + versions.value.reduce((count, item) => count +
    (snapshot.records[item.recordIndex]?.highlights?.filter(highlight => !highlight.visual && highlight.page && highlight.label).length || 0), 0) +
    snapshot.records.filter(record => record.authors?.length).length;
});

watch(importId, () => { rows.value = []; includeHighlights.value = true; }, { flush: 'sync' });
watch([selected, backgroundCandidates], () => {
  backgroundChoices.value = Object.fromEntries(backgroundCandidates.value.map(({ memberId }) => [memberId, '']));
}, { flush: 'sync' });
watch([importId, rows, includeHighlights, availableHighlights, backgroundChoices, backgroundCandidates], () => {
  const useHighlights = Boolean(availableHighlights.value && includeHighlights.value);
  const backgroundDecisions = useHighlights ? backgroundCandidates.value.flatMap(({ memberId }) => {
    const action = backgroundChoices.value[memberId];
    return action ? [{ memberId, action }] : [];
  }) : [];
  model.value = importId.value ? {
    importId: importId.value,
    ...(useHighlights ? { includeHighlights: true } : {}),
    ...(backgroundDecisions.length ? { backgroundDecisions } : {}),
    changes: rows.value.map(row => ({
      recordIndex: row.recordIndex === '' ? -1 : row.recordIndex,
      page: Number(row.page), description: row.description,
      ...(row.mode === 'comparison' ? { comparison: { before: row.before, after: row.after } } : {})
    }))
  } : undefined;
}, { deep: true, flush: 'sync' });

function addRow() {
  rows.value.push({ key: ++rowKey, recordIndex: '', page: '', description: '', mode: 'note', before: '', after: '', imageError: '' });
}

function setMode(row: EvidenceRow, mode: EvidenceMode) {
  if (row.mode === mode) return;
  row.mode = mode;
  clearScreenshots(row);
  if (mode === 'comparison' && !previousVersion(row.recordIndex)) row.recordIndex = '';
}

function clearScreenshots(row: EvidenceRow) {
  row.before = '';
  row.after = '';
  row.imageError = '';
}

async function chooseScreenshot(event: Event, row: EvidenceRow, side: ScreenshotSide) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const version = row.recordIndex;
  row[side] = '';
  row.imageError = '';
  input.setCustomValidity('');
  if (!file) return;
  input.setCustomValidity('截圖處理中，請稍候。');
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) {
      throw new Error('請選擇 16 MB 以下的 PNG、JPEG 或 WebP 截圖。');
    }
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('瀏覽器無法處理截圖。');
      for (const maxSide of [1600, 1250, 1000, 800]) {
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL('image/jpeg', 0.82);
        const data = url.slice('data:image/jpeg;base64,'.length);
        if (!url.startsWith('data:image/jpeg;base64,') || data.length > 163840) continue;
        if (input.isConnected && input.files?.[0] === file && row.recordIndex === version) {
          row[side] = data;
          input.setCustomValidity('');
        }
        return;
      }
      throw new Error('截圖無法縮小，請先裁出投影片區域再上傳。');
    } finally {
      bitmap.close();
    }
  } catch (e) {
    if (input.isConnected && input.files?.[0] === file && row.recordIndex === version) {
      row.imageError = (e as Error).message || '無法讀取截圖。';
      input.setCustomValidity(row.imageError);
    }
  }
}

function reset() {
  requestId++;
  loading.value = false;
  message.value = '';
  error.value = '';
  imports.value = [];
  importId.value = '';
}

watch(() => [props.project.id, props.shareUrl], reset, { flush: 'sync' });

async function load() {
  const request = ++requestId;
  loading.value = true;
  error.value = '';
  message.value = '';
  try {
    const { viewUrl } = await api.getCanvaPreview(props.project.id, props.shareUrl);
    if (request !== requestId) return;
    const designId = new URL(viewUrl).pathname.split('/')[2];
    const result = await api.getCanvaHistory(props.project.id, null, designId);
    if (request !== requestId) return;
    imports.value = result.imports;
    if (!imports.value.some(item => item.importId === importId.value)) importId.value = imports.value[0]?.importId || '';
    if (!importId.value) message.value = '這份 Canva 簡報還沒有已同步的版本。可先同步，或先只評簡報。';
  } catch (e) {
    if (request === requestId) error.value = (e as Error).message || '無法讀取版本紀錄。';
  } finally {
    if (request === requestId) loading.value = false;
  }
}
</script>
