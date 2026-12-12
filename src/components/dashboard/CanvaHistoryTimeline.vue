<template>
  <section v-if="pageAttributions.length" class="canva-history-highlight-summary">
    <h4>各頁的組員變更</h4>
    <p class="conversation-note">已確認頁次且無亮點的歷史版本會標記頁面建立者。亮點用來標記同頁的編輯區域。</p>
    <p v-for="candidate in backgroundCandidates" :key="candidate.memberId">
      <strong>疑似共用底圖</strong> · {{ members.find(member => member.id === candidate.memberId)?.name }} ·
      第 {{ candidate.pages.join('、') }} 頁，可在評分時核對。
    </p>
    <template v-for="item in contentAttributions" :key="item.page">
      <p v-if="item.creator">
        <strong>第 {{ item.page }} 頁</strong> · {{ memberLabel(item.creator.author, item.creator.memberId) }}建立頁面與初始內容（可能使用模板）
      </p>
      <p v-if="!item.editors.length && !item.creator"><strong>第 {{ item.page }} 頁</strong> · 疑似共用底圖，內容待核對</p>
      <p v-if="item.editors.length && (item.scope === 'single' || item.scope === 'content')">
        <strong>第 {{ item.page }} 頁</strong> · {{ memberLabel(item.editors[0].author, item.editors[0].memberId) }}（{{ !item.editors[0].regions.length && item.editors[0].marked ? '縮圖標記有編輯' : item.creator ? '頁面編輯' : item.scope === 'single' ? '整頁' : '頁面內容' }}）
      </p>
      <details v-else-if="item.editors.length">
        <summary>第 {{ item.page }} 頁 · {{ item.sharedVersion ? '另有共編版本' : item.scope === 'shared' ? '多人參與的編輯區域' : '部分作者尚未對應' }}</summary>
        <ul>
          <li v-for="(editor, index) in item.editors" :key="index">
            <strong>{{ memberLabel(editor.author, editor.memberId) }}</strong>
            <ul v-if="editor.regions.length">
              <li v-for="(region, regionIndex) in editor.regions" :key="regionIndex">
                左至右 {{ region.left }}–{{ region.right }}% · 上至下 {{ region.top }}–{{ region.bottom }}%
              </li>
            </ul>
            <small v-else class="conversation-note">{{ editor.marked ? '縮圖標記有改動，區域待核對。' : '這筆舊紀錄沒有區域座標。' }}</small>
          </li>
        </ul>
      </details>
    </template>
  </section>
  <section v-if="jointVersions.length" class="canva-history-highlight-summary">
    <h4>多人共編版本</h4>
    <p class="conversation-note">這些記錄可確認共同參與者與改動頁面。各區域的個人歸屬待核對。</p>
    <details v-for="(item, index) in jointVersions" :key="index">
      <summary>{{ item.record.timestamp }} · {{ recordLabel(item.record) }} · {{ item.pages.length ? `${item.pages.length} 頁有改動` : '改動頁待辨識' }}</summary>
      <ul v-if="item.pages.length">
        <li v-for="page in item.pages" :key="page.page">
          第 {{ page.page }} 頁
          <span v-for="(region, regionIndex) in page.regions" :key="regionIndex" class="conversation-note">
            · 左至右 {{ region.left }}–{{ region.right }}% · 上至下 {{ region.top }}–{{ region.bottom }}%
          </span>
        </li>
      </ul>
    </details>
  </section>
  <section v-if="changedPreviews.length" class="canva-history-highlight-summary">
    <h4>版本差異頁</h4>
    <p class="conversation-note">已確認 {{ changedPreviews.length }} / {{ records.length }} 筆版本的預覽畫面，{{ changedPreviews.filter(item => item.preview.hasHighlight || item.changedPages?.length).length }} 筆讀到亮點或筆形標記。</p>
    <p v-if="changedPreviews.some(item => item.preview.hasHighlight && item.preview.page === null)" class="conversation-note">
      {{ changedPreviews.filter(item => item.preview.hasHighlight && item.preview.page === null).length }} 筆亮點尚無可核對的頁次。
    </p>
    <ol class="canva-history-timeline">
      <li v-for="(item, index) in changedPreviews" :key="index">
        <strong>{{ recordLabel(item) }}</strong>
        <span class="conversation-note">{{ item.timestamp }} · {{ item.preview.page === null ? '頁次未辨識' : `第 ${item.preview.page} 頁` }} · {{ item.preview.hasHighlight ? '有疑似亮點' : '未辨識到亮點' }}</span>
        <span v-if="item.changedPages?.length" class="conversation-note">筆形標記在第 {{ item.changedPages.map(page => page.page).join('、') }} 頁</span>
        <span v-if="item.preview.matchedThumbnail" class="conversation-note">縮圖比對</span>
      </li>
    </ol>
  </section>
  <section v-if="pageScans.length" class="canva-history-highlight-summary">
    <h4>逐頁掃描結果</h4>
    <p class="conversation-note">已檢查 {{ pageScans.reduce((total, item) => total + item.scan.inspected.length, 0) }} 頁。未確認的頁面不列入已檢查頁數。</p>
    <details v-for="(item, index) in pageScans" :key="index">
      <summary>{{ recordLabel(item) }} · {{ item.timestamp }} · {{ item.scan.changed.length }} 頁有疑似亮點</summary>
      <p>已檢查頁次 {{ item.scan.inspected.join('、') || '尚無' }}</p>
      <p>疑似有亮點 {{ item.scan.changed.join('、') || '尚無' }}</p>
      <small v-if="!item.scan.reachedEnd" class="conversation-note">這筆版本尚未確認所有投影片。</small>
    </details>
  </section>
  <section v-if="hasHighlightScan" class="canva-history-highlight-summary">
    <h4>依編輯者整理的變更亮點</h4>
    <p v-if="recordsWithHighlights" class="conversation-note">{{ recordsWithHighlights }} / {{ records.length }} 筆版本取得亮點。其餘版本尚無可讀的亮點證據。</p>
    <p v-else class="conversation-note">這批版本的亮點未能讀取。可在 Canva 開啟顯示變更後重新同步，或在任務評分中比較前後截圖。</p>
    <p v-if="records.some(record => record.highlights?.some(item => item.visual))" class="conversation-note">
      畫面辨識提供疑似紫色亮點的位置，適合回 Canva 核對具體改動。
    </p>
    <details v-for="[key, { record, items }] in highlightsByAuthor" :key="key">
      <summary>{{ recordLabel(record) }} · {{ items.length }} 項亮點</summary>
      <ul>
        <li v-for="(item, index) in items" :key="index">
          {{ item.page === null ? '頁次未辨識' : `第 ${item.page} 張` }} · {{ item.label || 'Canva 標示此頁有改動' }}
          <small class="conversation-note">{{ item.timestamp }}</small>
        </li>
      </ul>
    </details>
  </section>
  <ol class="canva-history-timeline">
    <li v-for="(group, index) in groups" :key="index">
      <strong>{{ recordLabel(group.record) }}</strong>
      <span class="conversation-note">{{ group.record.timestamp }}</span>
      <details v-if="group.records.length > 1">
        <summary>{{ group.records.length }} 筆連續儲存</summary>
        <ul>
          <li v-for="(record, item) in group.records" :key="item">{{ record.timestamp }}</li>
        </ul>
      </details>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { canvaBackgroundCandidates, canvaContentAttributions, canvaEditedPages, canvaPageAttributions } from '../../utils/canva-attribution.mjs';
import type { CanvaHistoryImport, CanvaHistoryRecord, Member } from '../../types';

const props = defineProps<{
  records: CanvaHistoryRecord[];
  members: Member[];
  mappings: CanvaHistoryImport['mappings'];
}>();

const hasHighlightScan = computed(() => props.records.some(record => record.highlights !== undefined));
const activeMemberIds = computed(() => new Set(props.members.map(member => member.id)));
const jointVersions = computed(() => props.records.filter(record => record.authors?.length)
  .map(record => ({ record, pages: canvaEditedPages(record) })));
const changedPreviews = computed(() => props.records.flatMap(record => record.changedPreview
  ? [{ ...record, preview: record.changedPreview }] : []).reverse());
const pageAttributions = computed(() => canvaPageAttributions(props.records.map(record => ({
  ...record, mappedMemberId: record.mappedMemberId && activeMemberIds.value.has(record.mappedMemberId) ? record.mappedMemberId : undefined
})),
  new Map(props.mappings.filter(item => activeMemberIds.value.has(item.memberId))
    .map(item => [item.author, item.memberId]))));
const backgroundCandidates = computed(() => canvaBackgroundCandidates(pageAttributions.value));
const contentAttributions = computed(() => canvaContentAttributions(pageAttributions.value, backgroundCandidates.value, new Map()));
const pageScans = computed(() => props.records.flatMap(record => record.visualScan
  ? [{ ...record, scan: record.visualScan }] : []));
const recordsWithHighlights = computed(() => props.records.filter(record => record.highlights?.length).length);
const highlightsByAuthor = computed(() => {
  const authors = new Map<string, { record: CanvaHistoryRecord; items: { page: number | null; label: string; timestamp: string }[] }>();
  for (const record of props.records) {
    if (!record.highlights?.length) continue;
    const key = record.authors?.length ? JSON.stringify(record.authors) :
      record.mappedMemberId ? `member:${record.mappedMemberId}` : `author:${record.author}`;
    const group = authors.get(key) || { record, items: [] };
    group.items.push(...record.highlights.map(item => ({ ...item, timestamp: record.timestamp })));
    authors.set(key, group);
  }
  return [...authors];
});

const groups = computed(() => {
  const groups: { record: CanvaHistoryRecord; records: CanvaHistoryRecord[] }[] = [];
  for (const record of props.records) {
    const previous = groups.at(-1);
    const previousSave = previous?.records.at(-1);
    if (previous && previousSave && (record.author || record.mappedMemberId) &&
        previousSave.author === record.author && previousSave.mappedMemberId === record.mappedMemberId &&
        record.minute !== null && previousSave.minute !== null && previous.record.minute !== null &&
        Math.abs(record.minute - previousSave.minute) <= 5) {
      previous.records.push(record);
      if (record.minute >= previous.record.minute) previous.record = record;
    } else {
      groups.push({ record, records: [record] });
    }
  }
  return groups;
});

function memberLabel(author: string, memberId?: string | null) {
  const id = memberId || props.mappings.find(item => item.author === author)?.memberId;
  const member = id && props.members.find(item => item.id === id);
  if (member) return author ? `${member.name}（Canva：${author}）` : member.name;
  return author ? `${author}（未對應組員）` : '未辨識編輯者';
}

function recordLabel(record: CanvaHistoryRecord) {
  return record.authors?.length ? record.authors.map(author => memberLabel(author)).join('、') : memberLabel(record.author, record.mappedMemberId);
}
</script>
