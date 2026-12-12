<template>
  <section class="conversation-panel" :class="{ card: !task }" :aria-labelledby="`${id}-heading`">
    <header class="conversation-panel-title">
      <span v-if="!task" class="conversation-panel-icon"><AppIcon name="chat_bubble_outline" /></span>
      <div>
        <component :is="task ? 'h3' : 'h2'" :id="`${id}-heading`">AI 評分</component>
        <p>支援 AI 對話紀錄、Google 簡報與 Canva 簡報</p>
      </div>
    </header>

    <div class="task-detail-tabs" role="group" aria-label="AI 評分選項">
      <button type="button" :aria-pressed="!showHistory" @click="showHistory = false">提交評分</button>
      <button type="button" :aria-pressed="showHistory" @click="openHistory">評分紀錄</button>
    </div>

    <form v-show="!showHistory" class="conversation-form" @submit.prevent="submit">
      <fieldset :disabled="submitting">
        <legend>選擇內容類型</legend>
        <div class="conversation-source-options">
          <button v-for="kind in contentKinds" :key="kind.id" type="button" class="btn btn-secondary"
            :aria-pressed="contentType === kind.id" @click="contentType = kind.id">
            {{ kind.label }}
          </button>
        </div>

        <div v-if="!task" class="conversation-field">
          <label :for="`${id}-scope`">這份內容對應哪裡？</label>
          <FormDropdown>
            <select :id="`${id}-scope`" v-model="taskId" class="form-select">
              <option value="">整個專題</option>
              <option v-for="option in project.tasks" :key="option.id" :value="option.id">{{ option.title }}</option>
            </select>
          </FormDropdown>
        </div>

        <div v-if="isCanva" class="task-detail-tabs" role="group" aria-label="Canva 評分方式">
          <button type="button" :aria-pressed="canvaSource === 'link'" @click="canvaSource = 'link'">連結評分</button>
          <button type="button" :aria-pressed="canvaSource === 'pdf'" @click="canvaSource = 'pdf'">PDF 檔案評分</button>
        </div>

        <section v-if="isCanva && !pastePdf" class="canva-preview" aria-label="Canva 分享連結">
          <label class="conversation-field">
            <span>Canva 公開簡報連結</span>
            <input v-model.trim="shareUrl" type="url" maxlength="2048" required class="form-input"
              placeholder="https://canva.link/…" autocomplete="off" :aria-describedby="`${id}-canva-help`" />
            <small :id="`${id}-canva-help`">貼上 Canva 的公開檢視或嵌入連結後即可送出評分，也可先預覽。</small>
          </label>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!shareUrl || previewLoading" @click="loadCanvaPreview">
            {{ previewLoading ? '載入中…' : '預覽 Canva 簡報' }}
          </button>
          <p v-if="previewError" class="conversation-error" role="alert">{{ previewError }}</p>
          <template v-if="canvaPreview">
            <iframe :src="canvaPreview.embedUrl" title="Canva 簡報預覽" referrerpolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-presentation" allowfullscreen></iframe>
            <p class="conversation-note">
              如果預覽空白，確認 Canva 已啟用嵌入，或
              <a :href="canvaPreview.viewUrl" target="_blank" rel="noopener noreferrer">在 Canva 開啟簡報</a>。
            </p>
          </template>
        </section>

        <label v-else-if="pastePdf" class="conversation-field">
          <span>簡報 PDF（最多 {{ pdfMaxMb }} MB）</span>
          <input ref="pdfInput" type="file" class="form-input" accept=".pdf,application/pdf" @change="choosePdf" />
          <small>在 Canva 選「分享 → 下載 → PDF 標準」，再上傳檔案。</small>
        </label>
        <label v-else-if="!pasteText" class="conversation-field">
          <span>{{ selectedKind.linkLabel }}</span>
          <input v-model.trim="shareUrl" type="url" maxlength="2048" required class="form-input"
            :placeholder="selectedKind.placeholder" autocomplete="off" />
        </label>
        <label v-else class="conversation-field">
          <span>與 AI 討論的重點片段</span>
          <textarea v-model.trim="transcriptText" rows="4" maxlength="40000" required class="form-textarea"
            placeholder="使用者：你的提問&#10;AI：對方的回覆" :aria-describedby="`${id}-help`" />
          <small :id="`${id}-help`">請分行標明「使用者：」和「AI：」，保留提問與回覆。</small>
        </label>
        <CanvaContributionFields v-if="isCanva && !pastePdf" v-model="canvaContribution" :project="project" :share-url="shareUrl" />
        <button v-if="contentType === 'conversation'" type="button" class="btn btn-subtle btn-sm conversation-text-toggle"
          @click="source = pasteText ? 'link' : 'text'">
          {{ pasteText ? '改為貼上分享連結' : '改為貼上對話文字' }}
        </button>

        <button type="submit" class="btn btn-primary conversation-submit" :disabled="!canSubmit"
          :aria-describedby="`${id}-disclosure`">
          <AppIcon name="auto_awesome" /> {{ submitting ? '評分中…' : '開始 AI 評分' }}
        </button>
        <p v-if="!isCanva" class="conversation-note">支援 Gemini、ChatGPT 與 Google 簡報公開檢視連結。</p>
        <p :id="`${id}-disclosure`" class="conversation-note">提交內容、專題脈絡和選擇附上的版本截圖會傳給 Gemini。評分結果僅提交者和組長可查閱。</p>
      </fieldset>
      <p v-if="statusMessage" class="conversation-note" role="status">{{ statusMessage }}</p>
      <p v-if="submissionError" class="conversation-error" role="alert">{{ submissionError }}</p>
    </form>

    <section v-show="!showHistory" class="conversation-result" :aria-labelledby="`${id}-latest`" :aria-busy="loading">
      <header>
        <h3 :id="`${id}-latest`">最近一次評估結果</h3>
        <span v-if="latest" class="badge badge-sage">{{ gradeLabel(latest.score) }}</span>
        <strong v-if="latest?.score != null" class="conversation-score">{{ latest.score }} <small>分</small></strong>
      </header>
      <p v-if="!latest && !historyError" class="conversation-note" role="status">{{ loading ? '載入評分結果中…' : '提交對話或簡報後，就能在這裡看到分數和建議。' }}</p>
      <template v-if="latest">
        <p class="conversation-note">{{ kindName(latest.contentType) }} · <template v-if="!task">{{ taskName(latest.taskId) }} · </template>{{ memberName(latest.memberId) }}</p>
        <p v-if="latest.coverage" class="conversation-note">{{ coverageText(latest.coverage) }}</p>
        <ul v-if="latest.score !== null" class="conversation-metrics">
          <li v-for="metric in metrics" :key="metric.id">
            <label :for="`${id}-metric-${metric.id}`">{{ metric.label }}</label>
            <progress :id="`${id}-metric-${metric.id}`" :value="metric.score" :max="metric.maxScore || 25"></progress>
            <span>{{ Math.round(metric.score * 100 / (metric.maxScore || 25)) }}</span>
          </li>
        </ul>
        <p class="conversation-advice"><strong>{{ latest.score === null ? '評估回饋' : 'AI 建議' }}</strong>{{ latest.summary }}</p>
        <SlideGradeReport :grade="latest" :member-name="memberName" initially-open />
      </template>
      <div v-if="historyError" class="conversation-history-error">
        <p class="conversation-error" role="alert">{{ historyError }}</p>
        <button type="button" class="btn btn-secondary btn-sm" @click="loadHistory()">重試</button>
      </div>
    </section>

    <section v-show="showHistory" class="conversation-history" aria-label="評分紀錄" :aria-busy="loading">
      <div v-if="task" class="task-detail-tabs" role="group" aria-label="評分紀錄範圍">
        <button type="button" :aria-pressed="!projectHistory" @click="selectHistoryScope(false)">這項任務</button>
        <button type="button" :aria-pressed="projectHistory" @click="selectHistoryScope(true)">整個專題</button>
      </div>
      <p v-if="task && projectHistory" class="conversation-note">以下是提交時選擇「整個專題」的評分。</p>
      <p v-if="!historyGrades.length && !historyError" class="conversation-note" role="status">
        {{ loading ? '載入中…' : task && !projectHistory ? '這項任務還沒有評分紀錄。' : '還沒有評分紀錄。' }}
      </p>
      <div v-if="historyError" class="conversation-history-error">
        <p class="conversation-error" role="alert">{{ historyError }}</p>
        <button type="button" class="btn btn-secondary btn-sm" @click="loadHistory(false, projectHistory)">重試</button>
      </div>
      <details v-for="grade in historyGrades" :key="grade.submissionId" class="conversation-grade">
        <summary>
          <strong>{{ grade.score === null ? '證據不足' : `${grade.score} / ${grade.maxScore}` }}</strong>
          <span>{{ kindName(grade.contentType) }} · {{ taskName(grade.taskId) }} · {{ memberName(grade.memberId) }} · {{ formatDate(grade.gradedAt) }}</span>
        </summary>
        <p class="conversation-grade-text">{{ grade.summary }}</p>
        <p v-if="grade.coverage" class="conversation-note">{{ coverageText(grade.coverage) }}</p>
        <ul class="conversation-criteria">
          <li v-for="criterion in grade.criteria" :key="criterion.id">
            <strong>{{ criterionNames[criterion.id] }} · {{ criterion.score }} / {{ criterion.maxScore || 25 }}</strong>
            <p class="conversation-grade-text">{{ criterion.reason }}</p>
            <blockquote v-if="criterion.evidence" class="conversation-grade-text">{{ criterion.evidence }}</blockquote>
          </li>
        </ul>
        <SlideGradeReport :grade="grade" :member-name="memberName" />
      </details>
      <button v-if="historyCursor" type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadHistory(true, projectHistory)">
        {{ loading ? '載入中…' : '載入更多紀錄' }}
      </button>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue';
import AppIcon from '../common/AppIcon.vue';
import FormDropdown from '../common/FormDropdown.vue';
import CanvaContributionFields from './CanvaContributionFields.vue';
import SlideGradeReport from './SlideGradeReport.vue';
import { api } from '../../api';
import { useUiStore } from '../../stores/ui';
import type { CanvaContributionInput, ConversationGrade, ConversationSubmission, GradeContentType, Project, Task } from '../../types';

const props = defineProps<{ project: Project; task?: Task }>();
const uiStore = useUiStore();
const id = useId();
const criterionNames: Record<ConversationGrade['criteria'][number]['id'], string> = {
  initiative: '主動提問與追問',
  clarity: '內容與表達清楚',
  verification: '資料來源查證',
  relevance: '與專題任務關聯',
  deliverable: '可追溯成果'
};
const contentKinds = [
  { id: 'conversation', label: 'AI 對話', linkLabel: 'Gemini 或 ChatGPT 公開分享連結', placeholder: 'https://chatgpt.com/share/…' },
  { id: 'google-slides', label: 'Google 簡報', linkLabel: 'Google 簡報公開檢視連結', placeholder: 'https://docs.google.com/presentation/…' },
  { id: 'canva', label: 'Canva 簡報' }
] as const;

const taskId = ref('');
const showHistory = ref(false);
const projectHistory = ref(false);
const projectGrades = ref<ConversationGrade[]>([]);
const projectCursor = ref<string | null>(null);
const contentType = ref<GradeContentType>('conversation');
const selectedKind = computed(() => contentType.value === 'google-slides' ? contentKinds[1] : contentKinds[0]);
const isCanva = computed(() => contentType.value === 'canva');
const canvaSource = ref<'link' | 'pdf'>('link');
const canvaPreview = ref<{ viewUrl: string; embedUrl: string } | null>(null);
const previewLoading = ref(false);
const previewError = ref('');
let previewRequest = 0;
const source = ref<'link' | 'text'>('link');
const pasteText = computed(() => contentType.value === 'conversation' && source.value === 'text');
const pastePdf = computed(() => isCanva.value && canvaSource.value === 'pdf');
const pdfInput = ref<HTMLInputElement | null>(null);
const pdfMaxMb = 3;
const selectedPdf = ref<File | null>(null);
const canvaContribution = ref<CanvaContributionInput>();
const links = ref<Record<GradeContentType, string>>({ conversation: '', 'google-slides': '', canva: '' });
const shareUrl = computed({ get: () => links.value[contentType.value], set: value => { links.value[contentType.value] = value; } });
const transcriptText = ref('');
const submissionId = ref<string | null>(null);
const submitting = ref(false);
const canSubmit = computed(() => !submitting.value && Boolean(
  pastePdf.value ? selectedPdf.value : pasteText.value ? transcriptText.value : shareUrl.value
));
const statusMessage = ref('');
const submissionError = ref('');
const grades = ref<ConversationGrade[]>([]);
const latest = computed(() => grades.value[0]);
const metrics = computed(() => {
  const first = latest.value?.contentType && latest.value.contentType !== 'conversation' ? 'clarity' : 'initiative';
  return ([first, 'verification', 'relevance'] as const).flatMap(id => {
    const criterion = latest.value?.criteria.find(item => item.id === id);
    return criterion ? [{ ...criterion, label: criterionNames[id] }] : [];
  });
});
const nextCursor = ref<string | null>(null);
const historyGrades = computed(() => projectHistory.value ? projectGrades.value : grades.value);
const historyCursor = computed(() => projectHistory.value ? projectCursor.value : nextCursor.value);
const loading = ref(false);
const historyError = ref('');
let historyRequest = 0;

const formatDate = (date: string) => new Date(date).toLocaleString('zh-TW');
const taskName = (id: string | null) => id === null ? '整個專題' : props.project.tasks.find(task => task.id === id)?.title || '已移除的任務';
const memberName = (id: string) => props.project.members.find(member => member.id === id)?.name || '已離開的成員';
const kindName = (type?: GradeContentType) => contentKinds.find(kind => kind.id === type)?.label ?? contentKinds[0].label;
const coverageText = ({ reviewed, total }: NonNullable<ConversationGrade['coverage']>) =>
  reviewed === total ? `已評閱全部 ${total} 張投影片。` : `已抽樣評閱 ${total} 張中的 ${reviewed} 張投影片。`;

function gradeLabel(score: number | null) {
  if (score === null) return '證據不足';
  if (score >= 85) return '表現優良';
  if (score >= 70) return '表現良好';
  return '可以再加強';
}

watch(contentType, () => {
  canvaSource.value = 'link';
  canvaContribution.value = undefined;
}, { flush: 'sync' });

watch(pastePdf, uploading => {
  if (!uploading) selectedPdf.value = null;
  else canvaContribution.value = undefined;
}, { flush: 'sync' });

watch(() => links.value.canva, () => {
  canvaContribution.value = undefined;
  previewRequest++;
  canvaPreview.value = null;
  previewLoading.value = false;
  previewError.value = '';
}, { flush: 'sync' });

async function loadCanvaPreview() {
  const request = ++previewRequest;
  previewLoading.value = true;
  previewError.value = '';
  try {
    const preview = await api.getCanvaPreview(props.project.id, shareUrl.value);
    if (request === previewRequest) canvaPreview.value = preview;
  } catch (error) {
    if (request === previewRequest) previewError.value = (error as Error).message;
  } finally {
    if (request === previewRequest) previewLoading.value = false;
  }
}

watch([taskId, contentType, source, shareUrl, transcriptText, canvaSource, selectedPdf, canvaContribution], () => {
  submissionId.value = null;
  statusMessage.value = '';
  submissionError.value = '';
}, { flush: 'sync' });

function choosePdf(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  selectedPdf.value = null;
  submissionError.value = '';
  if (!file) return;
  if (!/\.pdf$/i.test(file.name)) {
    input.value = '';
    submissionError.value = '請選擇簡報 PDF。';
    return;
  }
  if (file.size > pdfMaxMb * 1024 * 1024) {
    input.value = '';
    submissionError.value = `簡報 PDF 超過 ${pdfMaxMb} MB，請下載較小的版本再上傳。`;
    return;
  }
  selectedPdf.value = file;
}

function encodePdf(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('無法讀取簡報 PDF，請再選一次。'));
    reader.readAsDataURL(file);
  });
}

onMounted(() => loadHistory());
watch(() => uiStore.savedConversationGrade, saved => {
  if (saved?.projectId !== props.project.id) return;
  const projectOnly = showHistory.value && projectHistory.value;
  const matches = projectOnly ? saved.taskId === null : !props.task || saved.taskId === props.task.id;
  const records = projectOnly ? projectGrades.value : grades.value;
  if (matches && !records.some(grade => grade.submissionId === saved.submissionId)) void loadHistory(false, projectOnly);
});

async function openHistory() {
  showHistory.value = true;
  const request = historyRequest + 1;
  const loaded = await loadHistory(false, projectHistory.value);
  if (!props.task || !loaded || grades.value.length || projectHistory.value ||
      !showHistory.value || request !== historyRequest) return;
  const projectRequest = historyRequest + 1;
  if (await loadHistory(false, true) && projectGrades.value.length &&
      showHistory.value && projectRequest === historyRequest) projectHistory.value = true;
}

function selectHistoryScope(projectOnly: boolean) {
  projectHistory.value = projectOnly;
  void loadHistory(false, projectOnly);
}

async function loadHistory(more = false, projectOnly = false) {
  const cursor = projectOnly ? projectCursor : nextCursor;
  const records = projectOnly ? projectGrades : grades;
  if (more && (loading.value || !cursor.value)) return;
  const request = ++historyRequest;
  loading.value = true;
  historyError.value = '';
  try {
    const page = await api.getConversationGrades(props.project.id, more ? cursor.value : null,
      projectOnly ? undefined : props.task?.id, projectOnly);
    if (request !== historyRequest) return;
    const existing = more ? records.value : [];
    const known = new Set(existing.map(grade => grade.submissionId));
    records.value = [...existing, ...page.grades.filter(grade => !known.has(grade.submissionId))];
    cursor.value = page.nextCursor;
    return true;
  } catch (error) {
    if (request === historyRequest) historyError.value = (error as Error).message || '無法載入評分紀錄。';
  } finally {
    if (request === historyRequest) loading.value = false;
  }
}

async function submit() {
  if (!canSubmit.value) return;
  submitting.value = true;
  submissionError.value = '';
  statusMessage.value = '正在等待 AI 評分…';
  try {
    submissionId.value ||= crypto.randomUUID();
    const scope = { submissionId: submissionId.value, taskId: props.task?.id ?? (taskId.value || null) };
    const type = contentType.value;
    let submission: ConversationSubmission;
    if (type === 'canva' && pastePdf.value && selectedPdf.value) {
      submission = { ...scope, contentType: type, slidePdf: await encodePdf(selectedPdf.value) };
    } else if (pasteText.value) {
      submission = { ...scope, contentType: 'conversation', transcript: { fileName: 'conversation.txt', text: transcriptText.value } };
    } else if (type === 'canva') {
      submission = { ...scope, contentType: type, shareUrl: shareUrl.value, canvaContribution: canvaContribution.value };
    } else {
      submission = { ...scope, contentType: type, shareUrl: shareUrl.value };
    }
    if (pasteText.value && new TextEncoder().encode(JSON.stringify(submission)).length > 256 * 1024) {
      throw new Error('對話太長，請保留與專題相關的片段再試一次。');
    }
    const grade = await api.submitConversationGrade(props.project.id, submission);
    if ('slidePdf' in submission) {
      selectedPdf.value = null;
      if (pdfInput.value) pdfInput.value.value = '';
    } else if ('transcript' in submission) {
      transcriptText.value = '';
    } else {
      links.value[type] = '';
    }
    submissionId.value = null;
    statusMessage.value = '評分結果已儲存。';
    if (props.task) projectHistory.value = false;
    grades.value = [grade, ...grades.value.filter(item => item.submissionId !== grade.submissionId)];
    uiStore.savedConversationGrade = { projectId: grade.projectId, taskId: grade.taskId, submissionId: grade.submissionId };
    void loadHistory();
  } catch (error) {
    statusMessage.value = '';
    submissionError.value = (error as Error).message || '評分失敗，請再試一次。';
  } finally {
    submitting.value = false;
  }
}
</script>
