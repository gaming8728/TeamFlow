<template>
  <div class="view-container">
    <WorkspaceHeader />

    <div v-if="projectStore.activeProject" class="my-tasks-container">
      <section v-for="group in personalGroups" :key="group.title" class="card personal-task-section">
        <h2>{{ group.title }} ({{ group.tasks.length }})</h2>
        <p v-if="!group.tasks.length" class="personal-task-empty">{{ group.empty }}</p>
        <ul v-else>
          <li v-for="task in group.tasks" :key="task.id">
            <button type="button" class="personal-task-row" @click="uiStore.openModal('modal-task-detail', task)">
              <span class="mono-metadata personal-task-code">{{ taskLabel(task.id) }}</span>
              <span>{{ task.title }}</span>
              <span class="mono-metadata personal-task-timing">{{ task.estimatedHours }} hr<template v-if="task.dueDate"> · {{ task.dueDate.slice(5).replace('-', '/') }}</template></span>
            </button>
          </li>
        </ul>
      </section>

      <ConversationGradePanel
        class="my-tasks-conversation-panel"
        :key="projectStore.activeProject.id"
        :project="projectStore.activeProject"
      />

      <!-- 幕後付出登記與歷史紀錄面板 (需求 8) -->
      <div class="invisible-contrib-section card" style="margin-top: 1.5rem;">
        <div class="contribution-heading">
          <h3><AppIcon name="list_alt" /> 幕後貢獻紀錄</h3>
          <span class="badge badge-sage">已記錄 {{ myTotalInvisibleHours }} 小時</span>
        </div>
        <p class="contribution-note">協助組員、整理資料或記錄會議都能記在這裡。回顧貢獻時，可以一起看任務難度、成果和提供的協助。</p>

        <!-- 登記表單 -->
        <form @submit.prevent="handleRecordContribution" class="contrib-form" style="background: var(--bg-subtle); padding: 1rem; border-radius: var(--radius-md); margin-bottom: 1.25rem;">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem; margin-bottom: 0.85rem;">
            <div class="form-group">
              <label for="contribution-category" class="form-label">協助類型 *</label>
              <FormDropdown>
                <select id="contribution-category" v-model="contribForm.category" class="form-select" required>
                  <option value="協同支援">協助組員</option>
                  <option value="Code Review">幫組員檢查成果</option>
                  <option value="疑難排解">協助解決問題</option>
                  <option value="跨組員諮詢">一起討論做法</option>
                  <option value="資料蒐集">蒐集資料</option>
                  <option value="會議紀錄">整理會議紀錄</option>
                  <option value="架構設計">規劃架構</option>
                </select>
              </FormDropdown>
            </div>

            <div class="form-group">
              <label for="contribution-hours" class="form-label">投入時間（小時） *</label>
              <input
                id="contribution-hours"
                type="number"
                step="0.5"
                min="0.5"
                max="40"
                v-model.number="contribForm.hours"
                class="form-input"
                required
              />
            </div>

            <div class="form-group">
              <label for="contribution-task" class="form-label">相關任務（選填）</label>
              <FormDropdown>
                <select id="contribution-task" v-model="contribForm.taskId" class="form-select">
                  <option value="">不指定任務</option>
                  <option
                    v-for="task in formattedProjectTasks"
                    :key="task.id"
                    :value="task.id"
                  >{{ task.displayTitle }}
                  </option>
                </select>
              </FormDropdown>
            </div>

            <div class="form-group">
              <label for="contribution-date" class="form-label">日期 *</label>
              <input
                id="contribution-date"
                type="date"
                v-model="contribForm.date"
                class="form-input"
                required
              />
            </div>
          </div>

          <div class="form-group" style="margin-bottom: 0.85rem;">
            <label for="contribution-description" class="form-label">做了哪些事？ *</label>
            <input
              id="contribution-description"
              type="text"
              v-model="contribForm.description"
              class="form-input"
              placeholder="例如：幫組員順過口頭報告，並整理老師的建議"
              required
            />
          </div>

          <div style="display: flex; justify-content: flex-end;">
            <button type="submit" class="btn btn-primary btn-sm" :disabled="isSubmittingContrib">
              <AppIcon name="add" /> 儲存貢獻紀錄
            </button>
          </div>
        </form>

        <!-- 我的幕後付出歷史紀錄 -->
        <div class="my-contrib-history">
          <h4 style="font-size: 0.9rem; font-weight: 600; margin-bottom: 0.65rem; color: var(--text-secondary);">
            <AppIcon name="list_alt" /> 我的幕後貢獻
          </h4>

          <div v-if="myInvisibleContributions.length === 0" style="text-align: center; padding: 1.5rem; color: var(--text-muted); font-size: 0.85rem;">
            這個專題還沒有你的幕後貢獻紀錄。
          </div>

          <div v-else class="contrib-list" style="display: flex; flex-direction: column; gap: 0.5rem;">
            <div
              v-for="inv in myInvisibleContributions"
              :key="inv.id"
              class="contrib-row"
              style="display: flex; justify-content: space-between; align-items: center; padding: 0.65rem 0.85rem; background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-md);"
            >
              <div style="display: flex; align-items: center; gap: 0.65rem;">
                <span class="badge badge-lavender" style="font-size: 0.75rem;">
                  {{ formatCategory(inv.category) }}
                </span>
                <div>
                  <div style="font-size: 0.85rem; font-weight: 500; color: var(--text-main);">{{ inv.description }}</div>
                  <div style="font-size: 0.72rem; color: var(--text-muted);">
                    {{ inv.date }}
                    <span v-if="inv.taskId && getTaskTitle(inv.taskId)"> · 關聯任務：{{ getTaskTitle(inv.taskId) }}</span>
                  </div>
                </div>
              </div>

              <div style="font-size: 0.825rem; font-weight: 600; color: var(--color-sage-dark); white-space: nowrap;">
                <AppIcon name="schedule" /> {{ inv.hours }} hr
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import FormDropdown from '../components/common/FormDropdown.vue';
import AppIcon from '../components/common/AppIcon.vue';
import { ref, computed } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { taskLabel } from '../utils/task-label';
import WorkspaceHeader from '../components/layout/WorkspaceHeader.vue';
import ConversationGradePanel from '../components/dashboard/ConversationGradePanel.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const currentUserId = computed(() => authStore.currentUser?.id);

const myActiveTasks = computed(() => {
  return (projectStore.activeProject?.tasks || []).filter(t =>
    t.assigneeId === currentUserId.value && (t.status === 'todo' || t.status === 'inprogress' || t.status === 'blocked')
  );
});

const mySubmittedReviews = computed(() => {
  return (projectStore.activeProject?.tasks || []).filter(t =>
    t.assigneeId === currentUserId.value && t.status === 'review'
  );
});

const othersPendingReviews = computed(() => {
  return (projectStore.activeProject?.tasks || []).filter(t =>
    t.assigneeId !== currentUserId.value && t.status === 'review'
  );
});

const personalGroups = computed(() => [
  { title: '我負責的任務', tasks: [...myActiveTasks.value, ...mySubmittedReviews.value], empty: '目前沒有你負責的待處理或待審核任務。' },
  { title: '等我審核的成果', tasks: othersPendingReviews.value, empty: '目前沒有等你審核的成果。' }
]);

// 幕後付出登記表單與歷史紀錄 (需求 8)
const contribForm = ref({
  category: '協同支援',
  hours: 1,
  taskId: '',
  date: new Date().toISOString().split('T')[0],
  description: ''
});
const isSubmittingContrib = ref(false);

const myInvisibleContributions = computed(() => {
  return (projectStore.activeProject?.invisibleContributions || []).filter(
    (inv: any) => inv.userId === currentUserId.value || inv.user_id === currentUserId.value || inv.memberId === currentUserId.value
  );
});

const myTotalInvisibleHours = computed(() => {
  return myInvisibleContributions.value.reduce((sum: number, inv: any) => sum + (Number(inv.hours) || 0), 0);
});

const CATEGORY_MAP: Record<string, string> = {
  'debug': '技術疑難除錯',
  '疑難排解': '技術疑難除錯',
  'review': '審查他人成果',
  'Code Review': '審查他人成果',
  'help': '協同支援組員',
  '協同支援': '協同支援組員',
  'consult': '跨領域諮詢討論',
  '跨組員諮詢': '跨領域諮詢討論',
  'research': '前置資料調研',
  '資料蒐集': '前置資料調研',
  'meeting': '會議統整與文件',
  '會議紀錄': '會議統整與文件',
  'architecture': '系統雛型架構',
  '架構設計': '系統雛型架構'
};

function formatCategory(cat?: string | null): string {
  if (!cat) return '協同支援組員';
  return CATEGORY_MAP[cat] || cat;
}

const formattedProjectTasks = computed(() => {
  const tasks = projectStore.activeProject?.tasks || [];
  const phases = projectStore.activeProject?.phases || [];
  const phaseMap = new Map<string, string>();
  phases.forEach(p => phaseMap.set(p.id, p.title));

  return tasks.map(t => {
    const phaseName = t.phaseId ? (phaseMap.get(t.phaseId) || '未知分區') : '未指定分區';
    return {
      ...t,
      displayTitle: `[${phaseName}] ${t.title}`
    };
  });
});

function getTaskTitle(taskId: string) {
  const t = projectStore.activeProject?.tasks.find(t => t.id === taskId);
  if (!t) return '';
  const phase = projectStore.activeProject?.phases.find(p => p.id === t.phaseId);
  return phase ? `[${phase.title}] ${t.title}` : t.title;
}

async function handleRecordContribution() {
  if (!contribForm.value.description.trim()) return;
  isSubmittingContrib.value = true;
  try {
    await projectStore.recordInvisibleContribution({
      category: contribForm.value.category,
      hours: Number(contribForm.value.hours),
      taskId: contribForm.value.taskId || null,
      date: contribForm.value.date,
      description: contribForm.value.description.trim()
    });
    contribForm.value.description = '';
    contribForm.value.hours = 1;
  } catch (err: any) {
    uiStore.showToast('登記失敗：' + err.message, 'danger');
  } finally {
    isSubmittingContrib.value = false;
  }
}


</script>
