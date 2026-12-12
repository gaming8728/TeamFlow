<template>
  <section class="conversation-panel" :class="{ card: !task }" :aria-labelledby="`${id}-heading`">
    <header class="conversation-panel-title">
      <span v-if="!task" class="conversation-panel-icon"><AppIcon name="chat_bubble_outline" /></span>
      <div v-if="!task">
        <h2 :id="`${id}-heading`">AI 對話學習證據</h2>
        <p>看看你的提問、查證和專題有什麼連結。</p>
      </div>
      <h3 v-else :id="`${id}-heading`">提交這項任務的 AI 對話</h3>
    </header>

    <form class="conversation-form" @submit.prevent="submit">
      <fieldset :disabled="submitting">
        <legend>選擇提交方式</legend>
        <div class="conversation-source-options">
          <button type="button" class="btn btn-secondary" :aria-pressed="source === 'link'" @click="source = 'link'">
            <AppIcon name="link" /> 貼上分享連結
          </button>
          <button type="button" class="btn btn-secondary" :aria-pressed="source === 'text'" @click="source = 'text'">
            <AppIcon name="format_list_bulleted" /> 貼上對話文字
          </button>
        </div>

        <div v-if="!task" class="conversation-field">
          <label :for="`${id}-scope`">這段對話對應哪裡？</label>
          <FormDropdown>
            <select :id="`${id}-scope`" v-model="taskId" class="form-select">
              <option value="">整個專題</option>
              <option v-for="option in project.tasks" :key="option.id" :value="option.id">{{ option.title }}</option>
            </select>
          </FormDropdown>
        </div>

        <label v-if="source === 'link'" class="conversation-field">
          <span>Gemini 或 ChatGPT 公開分享連結</span>
          <input v-model.trim="shareUrl" type="url" maxlength="2048" required class="form-input"
            placeholder="https://chatgpt.com/share/…" autocomplete="off" :aria-describedby="`${id}-help`" />
          <small :id="`${id}-help`">請使用登出後也能開啟的分享連結。</small>
        </label>
        <label v-else class="conversation-field">
          <span>與 AI 討論的重點片段</span>
          <textarea v-model.trim="transcriptText" rows="4" maxlength="40000" required class="form-textarea"
            placeholder="使用者：你的提問&#10;AI：對方的回覆" :aria-describedby="`${id}-help`" />
          <small :id="`${id}-help`">請分行標明「使用者：」和「AI：」，保留提問與回覆。</small>
        </label>

        <button type="submit" class="btn btn-primary conversation-submit" :disabled="!canSubmit"
          :aria-describedby="`${id}-disclosure`">
          <AppIcon name="auto_awesome" /> {{ submitting ? '評估中…' : '開始 AI 評估' }}
        </button>
        <p :id="`${id}-disclosure`" class="conversation-note">對話與專題脈絡會傳給 Gemini。結果與引用片段僅提交者和組長可查閱。</p>
      </fieldset>
      <p v-if="statusMessage" class="conversation-note" role="status">{{ statusMessage }}</p>
      <p v-if="submissionError" class="conversation-error" role="alert">{{ submissionError }}</p>
    </form>

    <section class="conversation-result" :aria-labelledby="`${id}-latest`" :aria-busy="loading">
      <header>
        <h3 :id="`${id}-latest`">最近一次評估結果</h3>
        <span v-if="latest" class="badge badge-sage">{{ gradeLabel(latest.score) }}</span>
        <strong v-if="latest?.score != null" class="conversation-score">{{ latest.score }} <small>/ {{ latest.maxScore }}</small></strong>
      </header>
      <p v-if="!latest && !historyError" class="conversation-note" role="status">{{ loading ? '載入評估結果中…' : '送出一段對話後，就能在這裡看到分數和建議。' }}</p>
      <template v-if="latest">
        <p v-if="!task" class="conversation-note">{{ taskName(latest.taskId) }} · {{ memberName(latest.memberId) }}</p>
        <p v-else class="conversation-note">{{ memberName(latest.memberId) }}</p>
        <ul v-if="!task && latest.score !== null" class="conversation-metrics">
          <li v-for="metric in metrics" :key="metric.id">
            <label :for="`${id}-metric-${metric.id}`">{{ metric.label }}</label>
            <progress :id="`${id}-metric-${metric.id}`" :value="metric.score" max="25"></progress>
            <span>{{ metric.score * 4 }}</span>
          </li>
        </ul>
        <p class="conversation-advice"><strong>{{ latest.score === null ? '評估回饋' : 'AI 建議' }}</strong>{{ latest.summary }}</p>
      </template>
      <div v-if="historyError" class="conversation-history-error">
        <p class="conversation-error" role="alert">{{ historyError }}</p>
        <button type="button" class="btn btn-secondary btn-sm" @click="loadHistory()">重試</button>
      </div>
    </section>

    <details v-if="!task && grades.length" class="conversation-history">
      <summary>評估紀錄與評分明細</summary>
      <details v-for="grade in grades" :key="grade.submissionId" class="conversation-grade">
        <summary>
          <strong>{{ grade.score === null ? '證據不足' : `${grade.score} / ${grade.maxScore}` }}</strong>
          <span>{{ taskName(grade.taskId) }} · {{ memberName(grade.memberId) }} · {{ formatDate(grade.gradedAt) }}</span>
        </summary>
        <p class="conversation-grade-text">{{ grade.summary }}</p>
        <ul class="conversation-criteria">
          <li v-for="criterion in grade.criteria" :key="criterion.id">
            <strong>{{ criterionNames[criterion.id] }} · {{ criterion.score }} / 25</strong>
            <p class="conversation-grade-text">{{ criterion.reason }}</p>
            <blockquote v-if="criterion.evidence" class="conversation-grade-text">{{ criterion.evidence }}</blockquote>
          </li>
        </ul>
      </details>
      <button v-if="nextCursor" type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadHistory(true)">
        {{ loading ? '載入中…' : '載入更多紀錄' }}
      </button>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue';
import AppIcon from '../common/AppIcon.vue';
import FormDropdown from '../common/FormDropdown.vue';
import { api } from '../../api';
import { useUiStore } from '../../stores/ui';
import type { ConversationCriterionId, ConversationGrade, ConversationSubmission, Project, Task } from '../../types';

const props = defineProps<{ project: Project; task?: Task }>();
const uiStore = useUiStore();
const id = useId();
const criterionNames: Record<ConversationCriterionId, string> = {
  initiative: '主動提問與追問',
  verification: '資料來源查證',
  relevance: '與專題任務關聯',
  deliverable: '可追溯成果'
};
const primaryCriteria = ['initiative', 'verification', 'relevance'] as const;

const taskId = ref('');
const source = ref<'link' | 'text'>('link');
const shareUrl = ref('');
const transcriptText = ref('');
const submissionId = ref<string | null>(null);
const submitting = ref(false);
const canSubmit = computed(() => !submitting.value && Boolean(source.value === 'link' ? shareUrl.value : transcriptText.value));
const statusMessage = ref('');
const submissionError = ref('');
const grades = ref<ConversationGrade[]>([]);
const latest = computed(() => grades.value[0]);
const metrics = computed(() => primaryCriteria.map(criterion => ({
  id: criterion,
  label: criterionNames[criterion],
  score: latest.value?.criteria.find(item => item.id === criterion)?.score ?? 0
})));
const nextCursor = ref<string | null>(null);
const loading = ref(false);
const historyError = ref('');
let historyRequest = 0;

const formatDate = (date: string) => new Date(date).toLocaleString('zh-TW');
const taskName = (id: string | null) => id === null ? '整個專題' : props.project.tasks.find(task => task.id === id)?.title || '已移除的任務';
const memberName = (id: string) => props.project.members.find(member => member.id === id)?.name || '已離開的成員';

function gradeLabel(score: number | null) {
  if (score === null) return '證據不足';
  if (score >= 85) return '表現優良';
  if (score >= 70) return '表現良好';
  return '可以再加強';
}

watch([taskId, source, shareUrl, transcriptText], () => {
  submissionId.value = null;
  statusMessage.value = '';
  submissionError.value = '';
}, { flush: 'sync' });

onMounted(() => loadHistory());
watch(() => uiStore.savedConversationGrade, saved => {
  if (!props.task && saved?.projectId === props.project.id
      && !grades.value.some(grade => grade.submissionId === saved.submissionId)) void loadHistory();
});

async function loadHistory(more = false) {
  if (more && (loading.value || !nextCursor.value)) return;
  const request = ++historyRequest;
  loading.value = true;
  historyError.value = '';
  try {
    const page = await api.getConversationGrades(props.project.id, more ? nextCursor.value : null, props.task?.id);
    if (request !== historyRequest) return;
    const existing = more ? grades.value : [];
    const known = new Set(existing.map(grade => grade.submissionId));
    grades.value = [...existing, ...page.grades.filter(grade => !known.has(grade.submissionId))];
    nextCursor.value = page.nextCursor;
  } catch (error) {
    if (request === historyRequest) historyError.value = (error as Error).message || '無法載入評估紀錄。';
  } finally {
    if (request === historyRequest) loading.value = false;
  }
}

async function submit() {
  if (!canSubmit.value) return;
  submitting.value = true;
  submissionError.value = '';
  statusMessage.value = '正在等待 AI 評估…';
  try {
    submissionId.value ||= crypto.randomUUID();
    const input = source.value === 'link'
      ? { shareUrl: shareUrl.value }
      : { transcript: { fileName: 'conversation.txt', text: transcriptText.value } };
    const submission: ConversationSubmission = {
      submissionId: submissionId.value, taskId: props.task?.id ?? (taskId.value || null), ...input
    };
    if (new TextEncoder().encode(JSON.stringify(submission)).length > 256 * 1024) {
      throw new Error('對話太長，請保留與專題相關的片段再試一次。');
    }
    const grade = await api.submitConversationGrade(props.project.id, submission);
    shareUrl.value = '';
    transcriptText.value = '';
    submissionId.value = null;
    statusMessage.value = '評估結果已儲存。';
    grades.value = [grade, ...grades.value.filter(item => item.submissionId !== grade.submissionId)];
    uiStore.savedConversationGrade = { projectId: grade.projectId, submissionId: grade.submissionId };
    void loadHistory();
  } catch (error) {
    statusMessage.value = '';
    submissionError.value = (error as Error).message || '評估失敗，請再試一次。';
  } finally {
    submitting.value = false;
  }
}
</script>
