<template>
  <ModalWrapper name="modal-task-detail" maxWidth="600px" inspector focus-alongside="moru-chat-widget">
    <template #title>
      <div style="display: flex; align-items: center; gap: 0.5rem; overflow: hidden; min-width: 0;">
        <span
          v-if="task"
          :class="['badge', statusConfig.badgeClass]"
          style="white-space: nowrap !important; flex-shrink: 0 !important;"
        >
          {{ statusConfig.label }}
        </span>
        <span class="detail-title-text" v-if="task">{{ task.title }}</span>
      </div>
    </template>

    <template #actions>
      <button
        v-if="task && !projectStore.observation"
        type="button"
        class="btn btn-sm btn-subtle"
        style="white-space: nowrap; flex-shrink: 0;"
        @click="handleEditTask"
      >
        <AppIcon name="edit" /> 編輯
      </button>
    </template>

    <div v-if="task" class="task-detail-container">
      <!-- Metadata Grid -->
      <div class="task-meta-grid">
        <div class="meta-item">
          <span class="meta-label">截止日期</span>
          <span class="meta-val">{{ task.dueDate || '無期限' }}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">任務負責人</span>
          <span class="meta-val">{{ assigneeName }}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">協助組員</span>
          <span class="meta-val">{{ collaboratorName }}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">實際／預估工時</span>
          <span class="meta-val">{{ task.actualHours || 0 }} / {{ task.estimatedHours || 2 }} hr</span>
        </div>
        <div class="meta-item meta-item-phase">
          <span class="meta-label">階段分區</span>
          <span class="meta-val">{{ phaseTitle }}</span>
        </div>
      </div>

      <!-- Description -->
      <div class="desc-box card" v-if="task.description">
        {{ task.description }}
      </div>

      <!-- Lifecycle Action Bar -->
      <div class="lifecycle-bar card" v-if="task.status === 'backlog'">
        <div><AppIcon name="push_pin" /> 這項任務還沒有人接手。</div>
        <FormDropdown v-if="projectStore.isLeader && !projectStore.observation">
          <select v-model="assignmentSelection" class="form-select" aria-label="指派任務負責人"
            :disabled="isAssigning || !projectStore.activeProject?.members.length" @change="handleAssignTask">
            <option value="" disabled>指派給組員…</option>
            <option v-for="member in projectStore.activeProject?.members || []" :key="member.id" :value="member.id">
              {{ member.name }}
            </option>
          </select>
        </FormDropdown>
        <button v-if="!projectStore.observation" type="button" class="btn btn-primary btn-sm" @click="handleClaimTask">
          <AppIcon name="person_add" /> 由我接手此任務
        </button>
      </div>

      <div class="lifecycle-bar card" v-else-if="task.status === 'todo'">
        <div><AppIcon name="hourglass_empty" /> 已由 <strong>{{ assigneeName }}</strong> 接手，處於<strong>「待處理」</strong>。準備就緒即可開始！</div>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          style="background-color: var(--color-apricot-dark);"
          @click="handleStartTask"
          v-if="!projectStore.observation"
        >
          <AppIcon name="play_arrow" /> 開始進行任務
        </button>
      </div>

      <div class="lifecycle-bar card" v-else-if="task.status === 'inprogress'">
        <div>
          <AppIcon name="bolt" /> 任務正在<strong>「進行中」</strong>。{{ projectStore.activeProject?.requireReview === false ? '可在留言分享成果，再標記完成。' : '可在留言分享成果，再交給組員審核。' }}
        </div>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="handleSubmitReview"
          v-if="!projectStore.observation"
        >
          {{ projectStore.activeProject?.requireReview === false ? '標記完成' : '提交成果審核' }}
        </button>
      </div>

      <!-- Blocker Alert Box -->
      <div class="blocker-box card" v-if="task.status === 'blocked' && task.blocker">
        <div class="blocker-title"><AppIcon name="warning" /> 卡關求助說明</div>
        <div class="blocker-reason"><strong>原因：</strong>{{ task.blocker.reason }}</div>
        <div class="blocker-help" v-if="task.blocker.needHelpWith">
          <strong>需要協助：</strong>{{ task.blocker.needHelpWith }}
        </div>
        <button
          type="button"
          class="btn btn-success btn-sm"
          style="margin-top: 0.5rem;"
          @click="handleResolveBlocker"
          v-if="!projectStore.observation"
        >
          <AppIcon name="check" /> 排除障礙並恢復進行
        </button>
      </div>

      <!-- Review Action Panel -->
      <div class="review-panel card" v-if="task.status === 'review'">
        <div class="review-header">
          <strong><AppIcon name="list_alt" /> 成果審核</strong>
          <span class="badge badge-sage" v-if="reviewProgress && reviewProgress.total > 0">
            審核進度：{{ reviewProgress.approved }}/{{ reviewProgress.total }} 人通過
          </span>
          <span class="badge badge-slate" v-else>待審核中</span>
        </div>
        <p style="font-size: 0.8rem; color: var(--text-muted); margin: 0.35rem 0 0.75rem;">
          請其他組員一起確認成果，並留下具體的修改建議。
        </p>

        <div v-if="isAssignee" class="alert-box-muted" style="background-color: var(--color-warm-gray); border-radius: 8px; padding: 0.75rem 1rem; color: var(--text-muted); font-size: 0.825rem;">
          <AppIcon name="warning" /> 你是任務負責人，請等其他組員審核成果。
        </div>

        <div class="review-form" v-else-if="!projectStore.observation">
          <textarea
            v-model="reviewFeedback"
            class="form-textarea"
            placeholder="請輸入審查意見或退回修改說明..."
            style="min-height: 56px; font-size: 0.825rem; margin-bottom: 0.5rem;"
          ></textarea>
          <div class="review-action-buttons">
            <button
              type="button"
              class="btn btn-outline-danger btn-sm"
              :disabled="isSubmittingReview"
              @click="handleReviewAction('rejected')"
            >
              <AppIcon name="undo" /> 請負責人修改
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              style="background-color: var(--color-sage-dark);"
              :disabled="isSubmittingReview"
              @click="handleReviewAction('approved')"
            >
              <AppIcon name="check" /> 審核通過
            </button>
          </div>
        </div>
      </div>

      <!-- Checklist Section (動態清單規範) -->
      <div class="section-container dynamic-list-group">
        <div class="section-header">
          <span style="font-weight: 600; font-size: 0.9rem;"><AppIcon name="checklist" /> 驗收檢查清單 (Checklist)</span>
          <span class="badge badge-slate" v-if="checklistTotal > 0">
            {{ checklistDone }}/{{ checklistTotal }} ({{ checklistPercent }}%)
          </span>
        </div>

        <!-- Add checklist item on top -->
        <div v-if="!projectStore.observation" class="dynamic-list-input-row">
          <input
            type="text"
            v-model="newChecklistText"
            class="form-input"
            style="flex: 1;"
            placeholder="新增驗收檢查項目並按 Enter..."
            @keydown.enter.prevent="addChecklistItem"
          />
          <button
            type="button"
            class="dynamic-list-btn-add"
            title="新增檢查項目"
            @click="addChecklistItem"
          >
            ＋
          </button>
        </div>

        <!-- Dynamic Items (一橫欄一項目，減號位於最右邊對齊) -->
        <div class="dynamic-list-items" v-if="(task.checklist || []).length > 0">
          <div
            v-for="(item, idx) in (task.checklist || [])"
            :key="item.id || idx"
            class="dynamic-list-item"
          >
            <div class="dynamic-list-item-content">
              <label class="checklist-label" style="display: flex; align-items: center; gap: 0.5rem; cursor: pointer; width: 100%; margin: 0;">
                <input
                  type="checkbox"
                  :checked="item.done"
                  :disabled="!!projectStore.observation"
                  @change="toggleChecklistItem(item)"
                />
                <span :class="{ 'done-text': item.done }" style="font-size: 0.875rem;">{{ item.text }}</span>
              </label>
            </div>
            <button
              type="button"
              class="dynamic-list-btn-remove"
              title="刪除此項目"
              @click="removeChecklistItem(idx)"
              v-if="!projectStore.observation"
            >
              －
            </button>
          </div>
        </div>
      </div>

      <!-- Actual Hours Logging -->
      <div class="section-container">
        <div class="section-header">
          <span style="font-weight: 600; font-size: 0.9rem;"><AppIcon name="schedule" /> 記錄實際工時</span>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <span style="font-size: 0.8rem; color: var(--text-muted);">
              已累計：
              <span v-if="!isEditingDirectHours" style="font-weight: 700; color: var(--text-primary);">{{ task.actualHours || 0 }} hr</span>
              <input
                v-else
                type="number"
                v-model.number="directHoursInput"
                class="form-input"
                min="0"
                step="0.5"
                style="width: 80px; padding: 0.15rem 0.35rem; font-size: 0.8rem; display: inline-block;"
                @blur="handleSaveDirectHours"
                @keydown.enter.prevent="handleSaveDirectHours"
              />
            </span>
            <button
              type="button"
              class="btn-icon-subtle"
              :title="isEditingDirectHours ? '確認儲存' : '直接修改累計工時'"
              style="cursor: pointer; background: none; border: none; font-size: 0.85rem;"
              @click="toggleEditDirectHours"
              v-if="!projectStore.observation"
            >
              <AppIcon :name="isEditingDirectHours ? 'check' : 'edit'" />
            </button>
          </div>
        </div>
        <div v-if="!projectStore.observation" class="hours-row" style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;">
          <input
            type="number"
            v-model.number="logHoursInput"
            class="form-input"
            min="0.5"
            step="0.5"
            placeholder="工時 (hr)"
            style="width: 110px;"
          />
          <input
            v-model="logHoursNote"
            type="text"
            class="form-input"
            placeholder="這次投入內容（選填）"
            aria-label="這次投入內容"
            style="flex: 1; min-width: 180px;"
          />
          <button type="button" class="btn btn-secondary btn-sm" @click="handleAdjustActualHours('add')">
            ＋ 增加工時
          </button>
          <button type="button" class="btn btn-outline-danger btn-sm" @click="handleAdjustActualHours('sub')">
            － 扣減工時
          </button>
        </div>
      </div>

      <!-- Comments & Activity Stream -->
      <div class="section-container">
        <div class="stream-header-row">
          <span style="font-weight: 600; font-size: 0.9rem;"><AppIcon name="chat_bubble_outline" /> 任務討論與活動紀錄</span>
          <div class="stream-tabs">
            <button
              type="button"
              :class="['stream-tab', { active: streamFilter === 'all' }]"
              @click="streamFilter = 'all'"
            >
              全部歷程
            </button>
            <button
              type="button"
              :class="['stream-tab', { active: streamFilter === 'comments' }]"
              @click="streamFilter = 'comments'"
            >
              <AppIcon name="chat_bubble_outline" /> 留言
            </button>
            <button
              type="button"
              :class="['stream-tab', { active: streamFilter === 'activities' }]"
              @click="streamFilter = 'activities'"
            >
              <AppIcon name="history" /> 日誌
            </button>
          </div>
        </div>

        <!-- Comment Input Box -->
        <div v-if="!projectStore.observation || projectStore.observation.canComment" class="comment-input-box card" style="position: relative;">
          <!-- Mention Autocomplete Menu -->
          <div
            v-if="showMentionMenu && mentionCandidates.length > 0"
            class="mention-menu"
          >
            <div class="mention-menu-header">提及組員：</div>
            <div
              v-for="(member, mIdx) in mentionCandidates"
              :key="member.id"
              :class="['mention-menu-item', { active: mIdx === mentionActiveIndex }]"
              @mousedown.prevent="selectMention(member)"
            >
              <span class="mention-avatar" :style="{ backgroundColor: member.avatarColor || '#6B8F77' }">
                {{ member.name.charAt(0) }}
              </span>
              <span class="mention-name">{{ member.name }}</span>
              <span class="mention-role" v-if="member.role === 'leader'"> 組長</span>
            </div>
          </div>

          <textarea
            ref="commentTextareaRef"
            v-model="commentTextInput"
            :maxlength="projectStore.observation ? 2000 : undefined"
            class="form-textarea comment-textarea"
            placeholder="輸入留言、提問或回報進度，輸入 @ 可提及組員..."
            @input="handleCommentInput"
            @keydown="handleCommentKeyDown"
          ></textarea>

          <!-- Attachment Preview Bar -->
          <div v-if="stagedAttachment" class="attachment-preview">
            <span><AppIcon name="attach_file" /> {{ stagedAttachment.name }} ({{ formatFileSize(stagedAttachment.size) }})</span>
            <button type="button" class="btn-remove-attach" @click="stagedAttachment = null"><AppIcon name="close" /></button>
          </div>

          <div class="comment-input-footer">
            <div v-if="!projectStore.observation" style="display: flex; gap: 0.4rem; align-items: center;">
              <input
                type="file"
                ref="fileInputRef"
                style="display: none;"
                @change="handleFileChange"
              />
              <button
                type="button"
                class="btn btn-xs btn-subtle"
                @click="fileInputRef?.click()"
              >
                <AppIcon name="attach_file" /> 附件
              </button>
            </div>

            <button
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="isSubmittingComment"
              @click="handleSendComment"
            >
              <span><AppIcon name="chat_bubble_outline" /></span> 發送留言
            </button>
          </div>
        </div>

        <!-- Events List -->
        <div class="events-list">
          <div v-if="filteredEvents.length === 0" class="events-empty">
            目前尚無討論留言或活動日誌
          </div>

          <div
            v-for="evt in filteredEvents"
            :key="evt.id"
            class="event-wrapper"
          >
            <!-- Review card -->
            <div
              v-if="evt.eventCategory === 'review'"
              :class="['review-card', evt.result === 'approved' ? 'approved' : 'rejected']"
            >
              <div style="display: flex; justify-content: space-between;">
                <strong>{{ evt.result === 'approved' ? '審核通過' : '請負責人修改' }}</strong>
                <span style="font-size: 0.725rem; color: var(--text-muted);">{{ formatDateTime(evt.date) }}</span>
              </div>
              <div style="margin-top: 0.25rem;">{{ evt.comment }}</div>
            </div>

            <!-- Activity item -->
            <div
              v-else-if="evt.eventCategory === 'activity'"
              class="activity-log-item"
            >
              <span class="activity-icon"><AppIcon name="history" /></span>
              <div class="activity-content">
                <div>
                  <span class="activity-actor">{{ evt.actorName || '成員' }}</span>
                  <span>{{ evt.action || '更新了任務' }}</span>
                </div>
                <div v-if="evt.details" class="activity-details">{{ evt.details }}</div>
              </div>
              <span style="font-size: 0.7rem; color: var(--text-muted); white-space: nowrap;">
                {{ formatDateTime(evt.date) }}
              </span>
            </div>

            <!-- Comment Card -->
            <div
              v-else-if="evt.eventCategory === 'comment'"
              class="comment-card"
            >
              <div
                class="comment-avatar"
                :style="{ backgroundColor: evt.authorColor || '#6B8F77' }"
              >
                {{ evt.authorName?.charAt(0) || '成' }}
              </div>
              <div class="comment-body" style="flex: 1;">
                <div class="comment-header">
                  <div style="display: flex; align-items: center; gap: 0.35rem;">
                    <span class="comment-author-name">{{ evt.authorName || '成員' }}</span>
                    <span
                      v-if="evt.authorRole === 'teacher' || isMemberLeader(evt.memberId)"
                      class="badge badge-apricot"
                      style="font-size: 0.65rem; padding: 0.1rem 0.35rem;"
                    >
                      {{ evt.authorRole === 'teacher' ? '老師' : '組長' }}
                    </span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 0.5rem;">
                    <span class="comment-time">{{ formatDateTime(evt.date) }}</span>
                    <button
                      v-if="canDeleteComment(evt)"
                      type="button"
                      class="btn-delete-comment"
                      title="刪除此留言"
                      @click="handleDeleteComment(evt.id)"
                    >
                      <AppIcon name="delete" />
                    </button>
                  </div>
                </div>
                <div class="comment-text" style="white-space: pre-wrap;">{{ evt.text }}</div>

                <div v-if="evt.attachment" style="margin-top: 0.35rem;">
                  <a
                    :href="evt.attachment.data || '#'"
                    :download="evt.attachment.name || 'attachment'"
                    class="comment-attachment-pill"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span><AppIcon name="attach_file" /></span>
                    <span>{{ evt.attachment.name }}</span>
                    <span style="color: var(--text-muted);">({{ formatFileSize(evt.attachment.size) }})</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <div style="display: flex; justify-content: space-between; width: 100%;">
        <button
          type="button"
          class="btn btn-danger btn-sm"
          @click="handleDeleteTask"
          v-if="!projectStore.observation"
        >
          <AppIcon name="delete" /> 刪除任務
        </button>
        <button type="button" class="btn btn-secondary" @click="uiStore.closeModal()">
          關閉
        </button>
      </div>
    </template>
  </ModalWrapper>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import FormDropdown from '../common/FormDropdown.vue';
import { ref, computed, nextTick } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { TASK_STATUS_CONFIG, formatDateTime, type Task } from '../../types';
import ModalWrapper from './ModalWrapper.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const assignmentSelection = ref('');
const isAssigning = ref(false);

const task = computed<Task | null>(() => {
  if (uiStore.activeModal !== 'modal-task-detail' || !uiStore.modalPayload) return null;
  const targetId = (uiStore.modalPayload as Task).id;
  return projectStore.activeProject?.tasks.find(t => t.id === targetId) || (uiStore.modalPayload as Task);
});

const statusConfig = computed(() => {
  const st = task.value?.status || 'todo';
  return TASK_STATUS_CONFIG[st] || TASK_STATUS_CONFIG.todo;
});

const phaseTitle = computed(() => {
  if (!projectStore.activeProject || !task.value) return '未指定';
  return projectStore.activeProject.phases.find(p => p.id === task.value?.phaseId)?.title || '未指定';
});

const assigneeName = computed(() => {
  if (!projectStore.activeProject || !task.value) return '未指派';
  return projectStore.activeProject.members.find(m => m.id === task.value?.assigneeId)?.name || '未指派';
});

const collaboratorName = computed(() => {
  if (!projectStore.activeProject || !task.value) return '無';
  return projectStore.activeProject.members.find(m => m.id === task.value?.collaboratorId)?.name || '無';
});

const isAssignee = computed(() => {
  if (!task.value || !authStore.currentUser) return false;
  return task.value.assigneeId === authStore.currentUser.id;
});

function handleEditTask() {
  if (task.value) {
    uiStore.openModal('modal-task-form', task.value);
  }
}

function isMemberLeader(memberId: string): boolean {
  return projectStore.activeProject?.createdBy === memberId;
}

// --- Checklist ---
const newChecklistText = ref('');

const checklistTotal = computed(() => task.value?.checklist?.length || 0);
const checklistDone = computed(() => task.value?.checklist?.filter(c => c.done).length || 0);
const checklistPercent = computed(() => {
  if (checklistTotal.value === 0) return 0;
  return Math.round((checklistDone.value / checklistTotal.value) * 100);
});

async function toggleChecklistItem(item: any) {
  if (!task.value) return;
  item.done = !item.done;
  task.value.progress = checklistPercent.value;
  await projectStore.saveTask(task.value);
}

async function addChecklistItem() {
  const text = newChecklistText.value.trim();
  if (!text || !task.value) return;
  if (!task.value.checklist) task.value.checklist = [];
  task.value.checklist.push({
    id: 'chk_' + Math.random().toString(36).substring(2, 9),
    text,
    done: false
  });
  newChecklistText.value = '';
  task.value.progress = checklistPercent.value;
  await projectStore.saveTask(task.value);
}

async function removeChecklistItem(idx: number) {
  if (!task.value || !task.value.checklist) return;
  task.value.checklist.splice(idx, 1);
  task.value.progress = checklistPercent.value;
  await projectStore.saveTask(task.value);
}

// --- Hours ---
const logHoursInput = ref<number | ''>('');
const logHoursNote = ref('');
const isEditingDirectHours = ref(false);
const directHoursInput = ref<number>(0);

function toggleEditDirectHours() {
  if (isEditingDirectHours.value) {
    handleSaveDirectHours();
  } else {
    directHoursInput.value = Number(task.value?.actualHours || 0);
    isEditingDirectHours.value = true;
  }
}

async function handleSaveDirectHours() {
  if (!task.value) return;
  const val = Math.max(0, Number(directHoursInput.value) || 0);
  task.value.actualHours = Number(val.toFixed(1));
  isEditingDirectHours.value = false;
  await projectStore.saveTask(task.value);
  uiStore.showToast(`實際工時已直接更新為 ${task.value.actualHours} hr！`, 'success');
}

async function handleAdjustActualHours(mode: 'add' | 'sub') {
  const hours = Number(logHoursInput.value);
  if (!hours || hours <= 0 || !task.value) return;
  const current = Number(task.value.actualHours || 0);
  const amount = Number(hours.toFixed(1));
  const nextHours = mode === 'add'
    ? Number((current + amount).toFixed(1))
    : Number(Math.max(0, current - amount).toFixed(1));
  const note = logHoursNote.value.trim();
  const details = `${mode === 'add' ? '增加' : '扣減'} ${amount} 小時${note ? `：${note}` : ''}`;
  const savedTask = await projectStore.saveTask({
    id: task.value.id,
    actualHours: nextHours,
    activityLog: { type: 'worklog', action: mode === 'add' ? '記錄任務工時' : '調整任務工時', details }
  });
  if (!savedTask) return;
  Object.assign(task.value, savedTask);
  if (mode === 'add') {
    uiStore.showToast(`已登記投入工時 +${amount} hr！`, 'success');
  } else {
    uiStore.showToast(`已扣減工時 -${amount} hr（現累計 ${nextHours} hr）！`, 'info');
  }
  logHoursInput.value = '';
  logHoursNote.value = '';
}

// --- Lifecycle Actions ---
async function handleClaimTask() {
  if (!task.value) return;
  await projectStore.moveTask(task.value.id, 'todo');
}

async function handleAssignTask() {
  const selectedAssignee = assignmentSelection.value;
  if (!task.value || !selectedAssignee || isAssigning.value) return;
  isAssigning.value = true;
  try {
    await projectStore.saveTask({
      ...task.value,
      assigneeId: selectedAssignee,
      status: 'todo',
      expectedAssigneeId: task.value.assigneeId ?? null
    });
    uiStore.showToast('已指派任務負責人。', 'success');
  } catch {
    // saveTask displays the API error and rolls back its optimistic update.
  } finally {
    assignmentSelection.value = '';
    isAssigning.value = false;
  }
}

async function handleStartTask() {
  if (!task.value) return;
  await projectStore.moveTask(task.value.id, 'inprogress');
}

async function handleSubmitReview() {
  if (!task.value) return;
  await projectStore.moveTask(task.value.id, 'review');
}

async function handleResolveBlocker() {
  if (!task.value) return;
  task.value.blocker = null;
  await projectStore.moveTask(task.value.id, 'inprogress');
}

// --- Review ---
const reviewFeedback = ref('');
const isSubmittingReview = ref(false);

const reviewProgress = computed(() => {
  if (!task.value || task.value.status !== 'review') return null;
  const currentMembers = projectStore.activeProject?.members || [];
  const otherMembers = currentMembers.filter(m => m.id !== task.value?.assigneeId);
  const approvedReviewerIds = new Set(
    (task.value.reviews || [])
      .filter(r => r.result === 'approved')
      .map(r => r.reviewerId)
  );
  const approved = otherMembers.filter(m => approvedReviewerIds.has(m.id)).length;
  return { approved, total: otherMembers.length };
});

async function handleReviewAction(result: 'approved' | 'rejected') {
  if (!task.value) return;
  isSubmittingReview.value = true;
  try {
    const feedback = reviewFeedback.value.trim() || undefined;
    const saved = result === 'approved'
      ? await projectStore.approveTaskReview(task.value.id, feedback)
      : await projectStore.rejectTaskReview(task.value.id, feedback);
    if (saved) reviewFeedback.value = '';
  } finally {
    isSubmittingReview.value = false;
  }
}

// --- Comments & Activity Stream ---
const streamFilter = ref<'all' | 'comments' | 'activities'>('all');
const commentTextInput = ref('');
const stagedAttachment = ref<any>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);
const isSubmittingComment = ref(false);

const commentTextareaRef = ref<HTMLTextAreaElement | null>(null);
const showMentionMenu = ref(false);
const mentionQuery = ref('');
const mentionActiveIndex = ref(0);
const mentionedMemberIds = ref<string[]>([]);

const projectMembers = computed(() => projectStore.activeProject?.members || []);

const mentionCandidates = computed(() => {
  const q = mentionQuery.value.trim().toLowerCase();
  if (!q) return projectMembers.value;
  return projectMembers.value.filter(m => m.name.toLowerCase().includes(q));
});

function handleCommentInput(e: Event) {
  const textarea = commentTextareaRef.value;
  if (!textarea) return;
  const cursor = textarea.selectionStart;
  const textBefore = textarea.value.slice(0, cursor);
  const match = /@([^\s@]*)$/.exec(textBefore);
  if (match) {
    showMentionMenu.value = true;
    mentionQuery.value = match[1];
    mentionActiveIndex.value = 0;
  } else {
    showMentionMenu.value = false;
  }
}

function selectMention(member: any) {
  const textarea = commentTextareaRef.value;
  if (!textarea) return;
  const cursor = textarea.selectionStart;
  const textBefore = textarea.value.slice(0, cursor);
  const textAfter = textarea.value.slice(cursor);
  const replacedBefore = textBefore.replace(/@([^\s@]*)$/, `@${member.name} `);

  commentTextInput.value = replacedBefore + textAfter;
  showMentionMenu.value = false;

  if (!mentionedMemberIds.value.includes(member.id)) {
    mentionedMemberIds.value.push(member.id);
  }

  nextTick(() => {
    textarea.focus();
    const newPos = replacedBefore.length;
    textarea.setSelectionRange(newPos, newPos);
  });
}

function handleFileChange(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    uiStore.showToast('附件檔案請勿超過 8MB！', 'warning');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    stagedAttachment.value = {
      name: file.name,
      size: file.size,
      type: file.type,
      data: reader.result
    };
  };
  reader.readAsDataURL(file);
}

function handleCommentKeyDown(e: KeyboardEvent) {
  if (showMentionMenu.value && mentionCandidates.value.length > 0) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      mentionActiveIndex.value = (mentionActiveIndex.value + 1) % mentionCandidates.value.length;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      mentionActiveIndex.value = (mentionActiveIndex.value - 1 + mentionCandidates.value.length) % mentionCandidates.value.length;
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      selectMention(mentionCandidates.value[mentionActiveIndex.value]);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      showMentionMenu.value = false;
      return;
    }
  }

  // 防呆：中文輸入法選字時不發送
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSendComment();
  }
}

async function handleSendComment() {
  if (isSubmittingComment.value || !task.value) return;
  const text = commentTextInput.value.trim();
  const attachment = stagedAttachment.value;

  if (!text && !attachment) {
    uiStore.showToast('請輸入留言內容或上傳附件！', 'warning');
    return;
  }

  isSubmittingComment.value = true;
  const mentionsToSend = [...mentionedMemberIds.value];
  commentTextInput.value = '';
  stagedAttachment.value = null;
  mentionedMemberIds.value = [];
  showMentionMenu.value = false;

  try {
    const res = await projectStore.saveTaskComment(task.value.id, {
      text,
      attachment,
      mentions: mentionsToSend
    });
    uiStore.showToast('留言已發布！💬', 'success');
  } catch (err: any) {
    commentTextInput.value = text;
    stagedAttachment.value = attachment;
    uiStore.showToast('發布失敗：' + err.message, 'danger');
  } finally {
    isSubmittingComment.value = false;
  }
}

function canDeleteComment(commentEvt: any): boolean {
  if (!authStore.currentUser) return false;
  if (projectStore.observation) {
    return Boolean(projectStore.observation.canComment && commentEvt.memberId === authStore.currentUser.id);
  }
  return projectStore.isLeader || commentEvt.memberId === authStore.currentUser.id;
}

async function handleDeleteComment(commentId: string) {
  if (!task.value) return;
  if (!confirm('確定要刪除此則留言嗎？')) return;
  await projectStore.deleteTaskComment(task.value.id, commentId);
}

const filteredEvents = computed(() => {
  if (!task.value) return [];
  const all: any[] = [];

  (task.value.comments || []).forEach(c => {
    if (!c.text?.trim() && !c.attachment) return;
    all.push({ ...c, eventCategory: 'comment' });
  });

  (task.value.activities || []).forEach(a => {
    all.push({ ...a, eventCategory: 'activity' });
  });

  (task.value.reviews || []).forEach(r => {
    all.push({ ...r, eventCategory: 'review' });
  });

  let events = all;
  if (streamFilter.value === 'comments') {
    events = all.filter(e => e.eventCategory === 'comment');
  } else if (streamFilter.value === 'activities') {
    events = all.filter(e => e.eventCategory === 'activity' || e.eventCategory === 'review');
  } else {
    // 全部歷程：過濾純為留言記錄的重複活動日誌
    events = all.filter(e => {
      if (e.eventCategory === 'activity' && (e.type === 'comment' || (e.action && (e.action.includes('留言') || e.action.includes('發表'))))) {
        return false;
      }
      return true;
    });
  }

  return events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
});

function formatFileSize(bytes: number) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function handleDeleteTask() {
  if (!task.value) return;
  if (confirm(`確定要刪除任務「${task.value.title}」嗎？此操作無法還原。`)) {
    await projectStore.deleteTask(task.value.id);
    uiStore.closeModal();
  }
}
</script>

<style scoped>
.task-detail-container {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.detail-title-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-meta-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.65rem;
  background: var(--bg-subtle);
  padding: 0.75rem 1rem;
  border-radius: var(--radius-md);
}

@media (max-width: 600px) {
  .task-meta-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

.meta-item-phase {
  grid-column: 1 / -1;
  border-top: 1px dashed var(--border-subtle);
  padding-top: 0.5rem;
  margin-top: 0.15rem;
}

.meta-item {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.meta-label {
  font-size: 0.725rem;
  color: var(--text-muted);
}

.meta-val {
  font-size: 0.825rem;
  font-weight: 600;
  color: var(--text-main);
}

.desc-box {
  padding: 0.75rem 1rem;
  font-size: 0.85rem;
  color: var(--text-secondary);
  line-height: 1.5;
  background: var(--bg-surface);
}

.lifecycle-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem 1rem;
  background: var(--color-slate-light);
  border: 1px solid rgba(104, 126, 150, 0.2);
  border-radius: var(--radius-md);
  font-size: 0.85rem;
  gap: 0.75rem;
}

.blocker-box {
  background: var(--color-rose-light);
  border-left: 4px solid var(--color-rose);
  padding: 0.85rem 1rem;
  font-size: 0.85rem;
}

.blocker-title {
  font-weight: 600;
  color: var(--color-rose-dark);
  margin-bottom: 0.35rem;
}

.review-panel {
  padding: 1rem;
  background: var(--bg-subtle);
  border: 1px solid var(--border-medium);
}

.review-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.review-action-buttons {
  display: flex;
  justify-content: flex-end;
  gap: 0.6rem;
}

.section-container {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.checklist-items {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.checklist-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.4rem 0.65rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
}

.checklist-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  font-size: 0.85rem;
}

.done-text {
  text-decoration: line-through;
  color: var(--text-muted);
}

.btn-remove-item {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 0.8rem;
}

.add-checklist-row {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.25rem;
}

.hours-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.stream-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.stream-tabs {
  display: flex;
  gap: 0.25rem;
  background: var(--bg-subtle);
  padding: 0.15rem;
  border-radius: var(--radius-md);
}

.stream-tab {
  background: none;
  border: none;
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  cursor: pointer;
}

.stream-tab.active {
  background: var(--bg-surface);
  color: var(--text-main);
  font-weight: 600;
  box-shadow: var(--shadow-xs);
}

.comment-input-box {
  padding: 0.75rem 0.85rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-medium);
}

.comment-textarea {
  min-height: 52px;
  font-size: 0.85rem;
  border: none;
  background: transparent;
  padding: 0;
  box-shadow: none;
  resize: vertical;
}

.comment-input-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 0.5rem;
  padding-top: 0.4rem;
  border-top: 1px solid var(--border-subtle);
}

.attachment-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.35rem 0.6rem;
  background: var(--bg-subtle);
  border: 1px dashed var(--color-slate);
  border-radius: var(--radius-sm);
  font-size: 0.8rem;
  margin-top: 0.4rem;
}

.btn-remove-attach {
  background: none;
  border: none;
  color: var(--color-rose-dark);
  cursor: pointer;
  font-weight: bold;
}

.events-list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  max-height: 320px;
  overflow-y: auto;
  margin-top: 0.4rem;
}

.events-empty {
  text-align: center;
  padding: 1.5rem;
  color: var(--text-muted);
  font-size: 0.825rem;
}

.review-card {
  padding: 0.6rem 0.85rem;
  border-radius: var(--radius-sm);
  font-size: 0.825rem;
}

.review-card.approved {
  background: var(--color-sage-light);
  border-left: 3px solid var(--color-sage);
}

.review-card.rejected {
  background: var(--color-rose-light);
  border-left: 3px solid var(--color-rose);
}

.activity-log-item {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: var(--bg-subtle);
  border-radius: var(--radius-sm);
  font-size: 0.8rem;
}

.activity-actor {
  font-weight: 600;
  margin-right: 0.35rem;
}

.activity-details {
  font-size: 0.75rem;
  color: var(--text-muted);
  margin-top: 0.15rem;
}

.comment-card {
  display: flex;
  gap: 0.65rem;
  padding: 0.65rem 0.85rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.comment-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 600;
  flex-shrink: 0;
}

.comment-body {
  flex: 1;
  min-width: 0;
}

.comment-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.25rem;
}

.comment-author-name {
  font-size: 0.825rem;
  font-weight: 600;
}

.comment-time {
  font-size: 0.7rem;
  color: var(--text-muted);
}

.comment-text {
  font-size: 0.85rem;
  line-height: 1.45;
  color: var(--text-main);
  word-break: break-word;
}

.comment-attachment-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.25rem 0.5rem;
  background: var(--bg-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  text-decoration: none;
  color: var(--text-main);
}

.btn-delete-comment {
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--color-danger, #d9534f);
  font-size: 0.75rem;
  padding: 0.1rem 0.25rem;
  opacity: 0.7;
  transition: opacity 0.15s, transform 0.15s;
}

.btn-delete-comment:hover {
  opacity: 1;
  transform: scale(1.15);
}

.mention-menu {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle, #e0e0e0);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  min-width: 190px;
  max-height: 200px;
  overflow-y: auto;
  z-index: 100;
  padding: 4px;
}

.mention-menu-header {
  font-size: 0.72rem;
  color: var(--text-muted);
  padding: 4px 8px;
  border-bottom: 1px solid var(--border-subtle, #eee);
  font-weight: 600;
}

.mention-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
  transition: background 0.15s;
}

.mention-menu-item.active,
.mention-menu-item:hover {
  background-color: var(--bg-hover);
}

.mention-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7rem;
  font-weight: bold;
}

.mention-name {
  flex: 1;
  font-weight: 500;
}

.mention-role {
  font-size: 0.7rem;
  color: var(--color-apricot-dark, #d97736);
}
</style>
