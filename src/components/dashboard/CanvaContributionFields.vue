<template>
  <section class="canva-contribution">
    <h4>組員改動與評分</h4>
    <p class="conversation-note">讀取這份簡報的已同步版本。對照 Canva 版本畫面，填寫可以核對的頁次和改動。</p>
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
      <p v-if="!versions.length" class="conversation-note">請在 Canva 版本同步頁重新匯入並核對組員，再按一次「讀取已同步版本」。</p>
      <div v-for="(row, index) in rows" :key="row.key" class="canva-contribution-row">
        <label class="conversation-field">
          <span>版本與組員</span>
          <select v-model.number="row.recordIndex" class="form-select" required>
            <option value="">選擇版本</option>
            <option v-for="item in versions" :key="item.recordIndex" :value="item.recordIndex">
              {{ item.memberName }} · {{ item.timestamp }}
            </option>
          </select>
        </label>
        <label class="conversation-field">
          <span>投影片頁次</span>
          <input v-model.number="row.page" type="number" min="1" max="1000" step="1" class="form-input" required />
        </label>
        <label class="conversation-field canva-contribution-description">
          <span>這個版本改了什麼？</span>
          <textarea v-model.trim="row.description" rows="2" maxlength="240" class="form-textarea" required
            placeholder="例如：新增訪談結果長條圖，並補上樣本數與來源。" />
        </label>
        <button type="button" class="btn btn-subtle btn-sm" :aria-label="`移除第 ${index + 1} 筆改動`" @click="rows.splice(index, 1)">移除</button>
      </div>
      <div class="canva-history-actions">
        <button v-if="versions.length" type="button" class="btn btn-secondary btn-sm" :disabled="rows.length >= 24"
          @click="rows.push({ key: ++rowKey, recordIndex: '', page: '', description: '' })">新增改動證據</button>
        <button type="button" class="btn btn-subtle btn-sm" @click="reset">移除這批版本紀錄</button>
      </div>
      <small class="conversation-note">個人分數評估有資料支持的成果品質。只有編輯時間或尚無改動證據時，會顯示「證據不足」。</small>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api } from '../../api';
import type { CanvaContributionInput, Project, SavedCanvaHistory } from '../../types';

const props = defineProps<{ project: Project; shareUrl: string }>();
const model = defineModel<CanvaContributionInput | undefined>();
const imports = ref<SavedCanvaHistory[]>([]);
const importId = ref('');
const rows = ref<{ key: number; recordIndex: number | ''; page: number | ''; description: string }[]>([]);
const loading = ref(false);
const message = ref('');
const error = ref('');
let requestId = 0;
let rowKey = 0;
const selected = computed(() => imports.value.find(item => item.importId === importId.value));
const versions = computed(() => {
  const snapshot = selected.value;
  if (!snapshot) return [];
  const mappings = new Map(snapshot.mappings.map(item => [item.author, item.memberId]));
  const names = new Map(props.project.members.map(member => [member.id, member.name]));
  return snapshot.records.flatMap((record, recordIndex) => {
    const memberId = mappings.get(record.author);
    const memberName = memberId && names.get(memberId);
    return memberName ? [{ recordIndex, timestamp: record.timestamp, memberName }] : [];
  });
});

watch(importId, () => { rows.value = []; }, { flush: 'sync' });
watch([importId, rows], () => {
  model.value = importId.value ? {
    importId: importId.value,
    changes: rows.value.map(row => ({
      recordIndex: row.recordIndex === '' ? -1 : row.recordIndex,
      page: Number(row.page), description: row.description
    }))
  } : undefined;
}, { deep: true, flush: 'sync' });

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
