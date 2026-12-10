<template>
  <details class="card dashboard-panel conversation-panel" @toggle="loadOnOpen">
    <summary class="conversation-panel-summary">
      <span class="conversation-panel-title">
        <span class="conversation-panel-icon"><AppIcon name="chat_bubble_outline" /></span>
        <span><strong>對話證據評分</strong><small>提交專題對話，取得 AI 評分參考</small></span>
      </span>
      <AppIcon name="expand_more" class="conversation-panel-chevron" />
    </summary>
    <p class="conversation-note conversation-intro">分析「{{ project.title }}」的 Gemini 或 ChatGPT 對話，作為討論與成果審核的參考。評估實際貢獻時，請一併查看成果、工作內容和同儕回饋。</p>

    <form class="conversation-form" @submit.prevent="submit">
      <fieldset :disabled="reading || submitting">
        <div class="conversation-settings-grid">
          <div class="form-group">
            <label for="conversation-task" class="form-label">評分範圍</label>
            <FormDropdown>
              <select id="conversation-task" v-model="taskId" class="form-select" @change="submissionId = null">
                <option value="">整個專題</option>
                <option v-for="task in project.tasks" :key="task.id" :value="task.id">{{ task.title }}</option>
              </select>
            </FormDropdown>
          </div>
          <div class="form-group">
            <label for="conversation-source" class="form-label">對話來源</label>
            <FormDropdown>
              <select id="conversation-source" v-model="source" class="form-select" @change="resetSubmission">
                <option value="link">公開分享連結</option>
                <option value="file">上傳檔案</option>
              </select>
            </FormDropdown>
          </div>
        </div>
        <div v-if="source === 'link'" class="form-group conversation-source-field">
          <label for="conversation-share-url" class="form-label">Gemini 或 ChatGPT 分享連結</label>
          <input id="conversation-share-url" v-model.trim="shareUrl" type="url" maxlength="2048"
                 class="form-input" placeholder="https://chatgpt.com/share/…" autocomplete="off"
                 aria-describedby="conversation-link-help conversation-disclosure" @input="resetSubmission" />
          <p id="conversation-link-help" class="conversation-note">請貼上可在登出時開啟的公開分享連結。每段最多 40,000 個 JavaScript 字元。</p>
        </div>
        <div v-else class="form-group conversation-source-field">
          <label for="conversation-file" class="form-label">單段 UTF-8 對話檔</label>
          <input id="conversation-file" ref="fileInput" type="file" accept=".txt,.md,.json" class="form-input"
                 aria-describedby="conversation-format conversation-disclosure" @change="readFile" />
          <p id="conversation-format" class="conversation-note">
            TXT／Markdown 請標明「使用者：」「助理：」，也接受 User／Assistant、You said／ChatGPT said。
            JSON 接受 messages 格式或 ChatGPT 單一對話（可用單元素陣列包裝）。請從整包匯出檔抽出一段。
            Gemini 等來源可使用有發言者標記的 TXT 或 messages JSON。每段上限為 40,000 個 JavaScript 字元。
          </p>
        </div>
        <p id="conversation-disclosure" class="conversation-note conversation-disclosure">
          送出後，對話和專題脈絡會傳給 Google Gemini。TeamFlow 僅儲存評分及引用的原文片段，提交者與專題組長可查閱。
        </p>
        <div class="conversation-submit-row"><button type="submit" class="btn btn-primary" :disabled="!canSubmit"
                aria-describedby="conversation-disclosure">
          {{ submitting ? '評分中…' : '送出評分' }}
        </button></div>
      </fieldset>
      <p v-if="statusMessage" class="conversation-note" role="status">{{ statusMessage }}</p>
      <p v-if="submissionError" class="conversation-error" role="alert">{{ submissionError }}</p>
    </form>

    <section class="conversation-history" aria-labelledby="conversation-history-heading">
      <div class="panel-header">
        <h3 id="conversation-history-heading">評分紀錄</h3>
        <button type="button" class="btn btn-secondary" :disabled="loading" @click="loadHistory()">
          重新整理
        </button>
      </div>
      <p v-if="loading" class="conversation-note" role="status">載入評分紀錄中…</p>
      <p v-if="historyError" class="conversation-error" role="alert">{{ historyError }}</p>
      <p v-else-if="!loading && !grades.length" class="conversation-note">目前沒有評分紀錄。</p>
      <details v-for="grade in grades" :key="grade.submissionId" class="conversation-grade"
               :open="grade.submissionId === openedGrade || undefined">
        <summary>
          <strong>{{ grade.status === 'insufficient_evidence' ? '證據不足' : `${grade.score} / ${grade.maxScore}` }}</strong>
          <span>{{ taskName(grade.taskId) }} · {{ memberName(grade.memberId) }} · {{ formatDate(grade.gradedAt) }}</span>
        </summary>
        <p class="conversation-note">評分規準 {{ grade.rubricVersion }} · 模型 {{ grade.model }}</p>
        <p class="conversation-grade-text">{{ grade.summary }}</p>
        <ul class="conversation-criteria">
          <li v-for="criterion in grade.criteria" :key="criterion.id">
            <strong>{{ criterionNames[criterion.id] }} · {{ criterion.score }} / 25</strong>
            <p class="conversation-grade-text">{{ criterion.reason }}</p>
            <blockquote v-if="criterion.evidence !== null" class="conversation-grade-text">{{ criterion.evidence }}</blockquote>
          </li>
        </ul>
      </details>
      <button v-if="nextCursor" type="button" class="btn btn-secondary" :disabled="loading" @click="loadHistory(true)">
        載入更多紀錄
      </button>
    </section>
  </details>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import FormDropdown from '../common/FormDropdown.vue';
import { computed, nextTick, ref } from 'vue';
import { api } from '../../api';
import type { ConversationCriterionId, ConversationGrade, ConversationSubmission, ConversationTranscript, Project } from '../../types';

const props = defineProps<{ project: Project }>();
const criterionNames: Record<ConversationCriterionId, string> = {
  relevance: '專題相關性',
  initiative: '主動推進',
  verification: '驗證與修正',
  deliverable: '可追溯成果'
};

const taskId = ref('');
const source = ref<'link' | 'file'>('link');
const shareUrl = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
const transcript = ref<ConversationTranscript | null>(null);
const submissionId = ref<string | null>(null);
const reading = ref(false);
const submitting = ref(false);
const canSubmit = computed(() => !reading.value && !submitting.value &&
  (source.value === 'link' ? Boolean(shareUrl.value) : Boolean(transcript.value)));
const statusMessage = ref('');
const submissionError = ref('');
const grades = ref<ConversationGrade[]>([]);
const openedGrade = ref<string | null>(null);
const nextCursor = ref<string | null>(null);
const loading = ref(false);
const historyError = ref('');
let opened = false;

const formatDate = (date: string) => new Date(date).toLocaleString('zh-TW');
const taskName = (id: string | null) => id === null ? '整個專題' : props.project.tasks.find(task => task.id === id)?.title || '已移除的任務';
const memberName = (id: string) => props.project.members.find(member => member.id === id)?.name || '已離開的成員';

function resetSubmission() {
  submissionId.value = null;
  statusMessage.value = '';
  submissionError.value = '';
  if (source.value === 'link') transcript.value = null;
}

async function readFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  transcript.value = null;
  submissionId.value = null;
  statusMessage.value = '';
  submissionError.value = '';
  if (!file) return;
  reading.value = true;
  statusMessage.value = '正在讀取對話檔…';
  try {
    if (!/\.(txt|md|json)$/i.test(file.name) || file.name.length > 200) {
      throw new Error('請選擇 .txt、.md 或 .json 檔案，檔名上限為 200 字元。');
    }
    // UTF-8 needs at most three bytes per UTF-16 code unit, plus an optional BOM.
    if (file.size > 120_003) throw new Error('對話已超過 40,000 個 JavaScript 字元。');
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw new Error('無法以 UTF-8 讀取檔案。請重新存成 UTF-8 後再選擇。');
    }
    if (text.length > 40_000) throw new Error('對話已超過 40,000 個 JavaScript 字元。');
    if (!text.trim()) throw new Error('對話檔沒有文字。');
    transcript.value = { fileName: file.name, text };
    statusMessage.value = '檔案已讀取，可以送出。';
  } catch (error) {
    input.value = '';
    statusMessage.value = '';
    submissionError.value = (error as Error).message;
  } finally {
    reading.value = false;
  }
}

function loadOnOpen(event: Event) {
  if (opened || !(event.target as HTMLDetailsElement).open) return;
  opened = true;
  void loadHistory();
}

async function loadHistory(more = false) {
  if (loading.value) return;
  loading.value = true;
  historyError.value = '';
  if (!more) {
    grades.value = [];
    nextCursor.value = null;
  }
  try {
    const page = await api.getConversationGrades(props.project.id, more ? nextCursor.value : null);
    const known = new Set(grades.value.map(grade => grade.submissionId));
    grades.value.push(...page.grades.filter(grade => !known.has(grade.submissionId)));
    nextCursor.value = page.nextCursor;
  } catch (error) {
    historyError.value = (error as Error).message || '無法載入評分紀錄。';
  } finally {
    loading.value = false;
  }
}

async function submit() {
  const input = source.value === 'link'
    ? (shareUrl.value ? { shareUrl: shareUrl.value } : null)
    : (transcript.value ? { transcript: transcript.value } : null);
  if (!input || reading.value || submitting.value) return;
  submitting.value = true;
  submissionError.value = '';
  statusMessage.value = '正在送出對話…';
  try {
    submissionId.value ||= crypto.randomUUID();
    const submission: ConversationSubmission = { submissionId: submissionId.value, taskId: taskId.value || null, ...input };
    if (new TextEncoder().encode(JSON.stringify(submission)).length > 256 * 1024) {
      throw new Error('JSON 請求超過 256 KiB。請縮短對話後再送出。');
    }
    await nextTick();
    const pending = api.submitConversationGrade(props.project.id, submission);
    statusMessage.value = source.value === 'link' ? '正在讀取公開對話並等待 Gemini 評分…' : '正在等待 Gemini 評分…';
    const grade = await pending;
    const existing = grades.value.findIndex(item => item.submissionId === grade.submissionId);
    if (existing < 0) grades.value.unshift(grade);
    openedGrade.value = grade.submissionId;
    statusMessage.value = grade.status === 'insufficient_evidence' ? '證據不足，結果已保存。' : '評分完成，結果已保存。';
    submissionId.value = null;
    transcript.value = null;
    shareUrl.value = '';
    if (fileInput.value) fileInput.value.value = '';
  } catch (error) {
    statusMessage.value = '';
    submissionError.value = (error as Error).message || '送出評分失敗，請稍後手動重試。';
  } finally {
    submitting.value = false;
  }
}
</script>
