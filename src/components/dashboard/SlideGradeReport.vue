<template>
  <div v-if="!contributionsOnly && grade.pageFeedback?.length" class="slide-grade-report">
    <svg class="slide-grade-radar" viewBox="0 0 240 158" role="img" :aria-label="chartLabel">
      <polygon points="120,26 176,123 64,123" class="slide-grade-radar-grid" />
      <polygon points="120,58 148,106 92,106" class="slide-grade-radar-grid" />
      <path d="M120 91V26 M120 91L176 123 M120 91L64 123" class="slide-grade-radar-grid" />
      <polygon :points="scorePoints" class="slide-grade-radar-score" />
      <text x="120" y="16" text-anchor="middle">內容表達</text>
      <text x="182" y="143" text-anchor="middle">資料查證</text>
      <text x="58" y="143" text-anchor="middle">專題關聯</text>
    </svg>
    <details :open="initiallyOpen || undefined" class="slide-grade-pages">
      <summary>逐頁修改建議（{{ grade.pageFeedback.length }} 張）</summary>
      <ol>
        <li v-for="page in grade.pageFeedback" :key="page.page">
          <strong>第 {{ page.page }} 張</strong>
          <p v-if="page.textLength !== undefined && page.imagePercent !== undefined" class="conversation-note">
            擷取文字 {{ page.textLength }} 字 · 點陣圖片估計占 {{ page.imagePercent }}%
          </p>
          <p>{{ page.suggestion }}</p>
        </li>
      </ol>
    </details>
  </div>
  <details v-if="grade.contributionReport" :open="initiallyOpen || undefined" class="slide-grade-pages canva-contribution-report">
    <summary>組員貢獻評分</summary>
    <p class="conversation-note">分數代表可核對成果的品質。AI 依匯入的版本亮點區域、改動說明或前後截圖評閱。</p>
    <p v-if="grade.coverage && grade.coverage.reviewed < grade.coverage.total" class="conversation-note">
      AI 本次檢視了 {{ grade.coverage.total }} 張投影片中的 {{ grade.coverage.reviewed }} 張。
    </p>
    <p v-if="!grade.contributionReport.reachedEnd" class="conversation-note">匯入的版本清單可能未讀完。</p>
    <p v-if="grade.contributionReport.backgroundOnlyPages?.length" class="conversation-note">
      底圖已確認，內容待核對（第 {{ grade.contributionReport.backgroundOnlyPages.join('、') }} 頁）。
    </p>
    <p v-if="grade.contributionReport.unconfirmedBackgroundPages?.length" class="conversation-note">
      疑似共用底圖待核對（第 {{ grade.contributionReport.unconfirmedBackgroundPages.join('、') }} 頁）。
    </p>
    <div v-if="grade.contributionReport.jointEdits?.length" class="canva-history-highlight-summary">
      <strong>多人共編</strong>
      <p class="conversation-note">共編版本可確認參與者與改動位置。個人分數沿用各自可核對的證據。</p>
      <details v-for="(edit, index) in grade.contributionReport.jointEdits" :key="index">
        <summary>{{ edit.timestamp }} · {{ edit.participants.map(item => (item.memberId && memberName?.(item.memberId)) || item.author).join('、') }}
          · {{ edit.pages.length ? `第 ${edit.pages.map(page => page.page).join('、')} 頁` : '改動頁待辨識' }}</summary>
        <ul>
          <li v-for="page in edit.pages" :key="page.page">
            第 {{ page.page }} 頁
            <span v-for="(region, regionIndex) in page.regions" :key="regionIndex" class="conversation-note">
              · 左至右 {{ region.left }}–{{ region.right }}% · 上至下 {{ region.top }}–{{ region.bottom }}%
            </span>
          </li>
        </ul>
      </details>
    </div>
    <ul>
      <li v-for="member in memberReports" :key="member.memberId">
        <strong>{{ memberName?.(member.memberId) || '組員' }} · {{ member.score === null ? '證據不足' : `${member.score} / 100` }}</strong>
        <p v-if="member.contentPageCount" class="conversation-note">內容貢獻 {{ member.contentPageCount }} 頁</p>
        <ul v-if="member.changes.length" class="canva-contribution-changes">
          <li v-for="(change, index) in member.changes" :key="index">
            <template v-if="change.source === 'background' && change.backgroundPages?.length">
              共用底圖 · 第 {{ change.backgroundPages.join('、') }} 頁（合併為一項）
            </template>
            <template v-else-if="change.source === 'creation'">
              第 {{ change.page }} 張 · 建立頁面與初始內容（可能使用模板）
              <p v-if="change.modifiedByOthers" class="conversation-note">這一頁另有其他組員的修改紀錄。</p>
            </template>
            <template v-else-if="change.source === 'page-edit'">
              第 {{ change.page }} 張 · 縮圖標記有改動，區域待核對
            </template>
            <template v-else>
              第 {{ change.page }} 張 · {{ change.location?.scope === 'single' ? '整頁' : change.location?.scope === 'content' ? '頁面內容' : change.timestamp }}
            </template>
            <p v-if="change.observed"><strong>可核對的成果</strong> {{ change.observed }}</p>
            <small v-else-if="reviewedPages.size && !change.comparison && !wasPageReviewed(change)" class="conversation-note">
              本次未檢視該頁畫面
            </small>
            <small v-else-if="change.source === 'creation' || change.source === 'scan' || change.source === 'background'" class="conversation-note">
              AI 尚未核對到具體成果
            </small>
            <small v-if="change.source === 'highlight'" class="conversation-note">Canva 變更亮點</small>
            <template v-if="change.location && (change.location.scope === 'shared' || change.location.scope === 'unconfirmed')">
              <small class="conversation-note">{{ change.location.scope === 'shared' ? '共同編輯頁面中的區域' : '已對應到這位組員的區域' }}</small>
              <p v-for="(region, regionIndex) in change.location.regions" :key="regionIndex">
                左至右 {{ region.left }}–{{ region.right }}% · 上至下 {{ region.top }}–{{ region.bottom }}%
              </p>
            </template>
            <p v-if="change.description">{{ change.description }}</p>
            <template v-if="change.comparison">
              <small class="conversation-note">與上一筆已匯入版本 {{ change.comparison.beforeTimestamp }} 比較</small>
              <p>{{ change.comparison.observed || 'AI 未能辨識可核對的改動。' }}</p>
            </template>
          </li>
        </ul>
        <p>{{ member.feedback }}</p>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ConversationGrade } from '../../types';

const props = defineProps<{ grade: ConversationGrade; initiallyOpen?: boolean; contributionsOnly?: boolean; memberName?: (id: string) => string }>();
type ContributionChange = NonNullable<ConversationGrade['contributionReport']>['members'][number]['changes'][number];
const reviewedPages = computed(() => new Set(props.grade.pageFeedback?.map(item => item.page)));
const memberReports = computed(() => props.grade.contributionReport?.members.map(member => ({
  ...member,
  contentPageCount: new Set(member.changes.filter(change => change.source !== 'background').map(change => change.page)).size
})) ?? []);
function wasPageReviewed(change: ContributionChange) {
  return change.backgroundPages?.some(page => reviewedPages.value.has(page)) ?? reviewedPages.value.has(change.page);
}
const axes = [
  { id: 'clarity', label: '內容表達', x: 120, y: 26 },
  { id: 'verification', label: '資料查證', x: 176, y: 123 },
  { id: 'relevance', label: '專題關聯', x: 64, y: 123 }
];
const scores = computed(() => axes.map(axis => {
  const score = props.grade.criteria.find(criterion => criterion.id === axis.id);
  return { ...axis, fraction: score ? score.score / (score.maxScore || 25) : 0 };
}));
const scorePoints = computed(() => scores.value.map(({ x, y, fraction }) =>
  `${120 + fraction * (x - 120)},${91 + fraction * (y - 91)}`).join(' '));
const chartLabel = computed(() =>
  scores.value.map(({ label, fraction }) => `${label} ${Math.round(fraction * 100)}%`).join('，'));
</script>
