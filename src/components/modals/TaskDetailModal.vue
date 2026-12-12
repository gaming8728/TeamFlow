<template>
  <ModalWrapper name="modal-task-detail" maxWidth="720px">
    <template #title>
      <div v-if="task" class="task-detail-heading">
        <p>檢視完整任務</p>
        <span class="detail-title-text">{{ task.title }}</span>
        <span
          :class="['badge', statusConfig.badgeClass]"
        >
          {{ task.status === 'todo' ? '待開始' : statusConfig.label }}
        </span>
      </div>
    </template>

    <template #actions>
      <button
        v-if="task && !projectStore.observation"
        type="button"
        class="btn btn-sm btn-subtle"
        @click="handleEditTask"
      >
        <AppIcon name="edit" /> 編輯
      </button>
    </template>

    <div v-if="task" class="task-detail-container">
      <dl class="task-detail-facts">
        <div>
          <dt>截止時間</dt>
          <dd>{{ task.dueDate || '未設定' }}</dd>
        </div>
        <div>
          <dt>誰負責</dt>
          <dd>{{ assigneeName }}</dd>
        </div>
        <div>
          <dt>所屬分區</dt>
          <dd>{{ phaseTitle }}</dd>
        </div>
        <div>
          <dt>已花時間</dt>
          <dd>{{ formatWorkDuration(task.actualHours || 0) }}</dd>
        </div>
      </dl>

      <!-- Lifecycle Action Bar -->
      <div class="task-detail-claim" v-if="!task.assigneeId && task.status === 'backlog'">
        <p><AppIcon name="push_pin" /> 這項工作還沒人認領，要接手嗎？</p>
        <div v-if="!projectStore.observation" class="task-detail-claim-actions">
          <FormDropdown>
            <select v-model="assignmentSelection" class="form-select" aria-label="請組員幫忙"
              :disabled="isAssigning || !otherMembers.length" @change="handleAskMember">
              <option value="" disabled>請組員幫忙</option>
              <option v-for="member in otherMembers" :key="member.id" :value="member.id">
                {{ member.name }}
              </option>
            </select>
          </FormDropdown>
          <button type="button" class="btn btn-primary btn-sm" :disabled="isAssigning" @click="handleClaimTask">
            <AppIcon name="person_add" /> 我來負責
          </button>
        </div>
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

      <section class="task-detail-goal" aria-labelledby="task-detail-goal-heading">
        <h3 id="task-detail-goal-heading">要完成什麼？</h3>
        <p>{{ task.description || '尚未填寫任務說明。' }}</p>
        <TaskChecklist :key="task.id" :task="task" />
      </section>

      <section class="task-detail-interactions" aria-label="任務互動">
        <div class="task-detail-tabs" role="tablist" aria-label="任務互動分頁" @keydown="handleDetailTabKeydown">
          <button v-for="tab in detailTabs" :key="tab.id" :id="`task-detail-tab-${tab.id}`" type="button" role="tab"
            :aria-selected="detailTab === tab.id" :aria-controls="`task-detail-panel-${tab.id}`"
            :tabindex="detailTab === tab.id ? 0 : -1" @click="detailTab = tab.id">
            {{ tab.label }}
          </button>
        </div>
        <div v-show="detailTab === 'discussion'" id="task-detail-panel-discussion" class="section-container"
          role="tabpanel" aria-labelledby="task-detail-tab-discussion" tabindex="0">

          <!-- Events List -->
          <div class="events-list">
            <div v-if="filteredEvents.length === 0" class="events-empty">
              {{ showActivity ? '目前尚無留言或活動日誌' : '目前尚無留言' }}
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
                <UserAvatar :name="evt.authorName" :avatar-url="evt.authorAvatar"
                  :avatar-color="evt.authorColor" extra-class="comment-avatar" aria-hidden="true" />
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
                <UserAvatar :name="member.name" :avatar-url="member.avatar"
                  :avatar-color="member.avatarColor" extra-class="mention-avatar" aria-hidden="true" />
                <span class="mention-name">{{ member.name }}</span>
                <span class="mention-role" v-if="member.role === 'leader'"> 組長</span>
              </div>
            </div>

            <textarea
              ref="commentTextareaRef"
              v-model="commentTextInput"
              :maxlength="projectStore.observation ? 2000 : undefined"
              class="form-textarea comment-textarea"
              aria-label="留言內容"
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
                  <AppIcon name="attach_file" /> 上傳檔案／圖片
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
          <button v-if="hasActivity" type="button" class="btn btn-subtle btn-sm task-discussion-activity"
            :aria-pressed="showActivity" @click="showActivity = !showActivity">
            {{ showActivity ? '隱藏活動紀錄' : '顯示活動紀錄' }}
          </button>
        </div>
        <div v-show="detailTab === 'time'" id="task-detail-panel-time" role="tabpanel"
          aria-labelledby="task-detail-tab-time" tabindex="0">
          <TaskWorklogs :key="task.id" :task="task" />
        </div>
        <div v-if="!projectStore.observation" v-show="detailTab === 'evidence'" id="task-detail-panel-evidence"
          role="tabpanel" aria-labelledby="task-detail-tab-evidence" tabindex="0">
          <ConversationGradePanel v-if="evidenceOpened && projectStore.activeProject" :key="task.id"
            :project="projectStore.activeProject" :task="task" />
        </div>
      </section>
    </div>

    <template #footer>
      <div class="task-detail-footer">
        <button
          type="button"
          class="btn btn-danger btn-sm"
          @click="handleDeleteTask"
          v-if="!projectStore.observation"
        >
          <AppIcon name="delete" /> 刪除任務
        </button>
        <span v-if="!projectStore.observation" class="task-detail-autosave">自動儲存</span>
      </div>
    </template>
  </ModalWrapper>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import FormDropdown from '../common/FormDropdown.vue';
import UserAvatar from '../common/UserAvatar.vue';
import ConversationGradePanel from '../dashboard/ConversationGradePanel.vue';
import TaskChecklist from '../tasks/TaskChecklist.vue';
import TaskWorklogs from '../tasks/TaskWorklogs.vue';
import { ref, computed, nextTick, watch } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { TASK_STATUS_CONFIG, formatDateTime, formatWorkDuration, type Task } from '../../types';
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
  return projectStore.activeProject?.members.find(m => m.id === task.value?.assigneeId)?.name || '還沒人接手';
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

// --- Lifecycle Actions ---
async function handleClaimTask() {
  if (!task.value) return;
  await projectStore.moveTask(task.value.id, 'todo');
}

async function handleAskMember() {
  const member = otherMembers.value.find(item => item.id === assignmentSelection.value);
  if (!task.value || !member || isAssigning.value) return;
  if (!projectStore.isLeader) {
    detailTab.value = 'discussion';
    const prompt = `@${member.name} 可以幫忙看看這項任務嗎？`;
    commentTextInput.value = [commentTextInput.value.trim(), prompt].filter(Boolean).join('\n');
    if (!mentionedMemberIds.value.includes(member.id)) mentionedMemberIds.value.push(member.id);
    assignmentSelection.value = '';
    await nextTick();
    commentTextareaRef.value?.focus();
    return;
  }
  isAssigning.value = true;
  try {
    await projectStore.saveTask({
      ...task.value,
      assigneeId: member.id,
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
const interactionTabs = [
  { id: 'discussion', label: '組員討論' },
  { id: 'time', label: '時間紀錄（選填）' },
  { id: 'evidence', label: 'AI 對話證據' }
] as const;
const detailTabs = computed(() => interactionTabs.filter(tab => !projectStore.observation || tab.id !== 'evidence'));
const detailTab = ref<(typeof interactionTabs)[number]['id']>('discussion');
const evidenceOpened = ref(false);
const showActivity = ref(false);
watch(() => task.value?.id, () => {
  detailTab.value = 'discussion';
  evidenceOpened.value = false;
  showActivity.value = false;
});
watch(detailTab, tab => {
  if (tab === 'evidence') evidenceOpened.value = true;
});

function handleDetailTabKeydown(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const tabs = detailTabs.value;
  const index = tabs.findIndex(tab => tab.id === detailTab.value);
  const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
  detailTab.value = tabs[target].id;
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.querySelectorAll('button')[target]?.focus();
  }
}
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
const otherMembers = computed(() => projectMembers.value.filter(member => member.id !== authStore.currentUser?.id));

const mentionCandidates = computed(() => {
  const q = mentionQuery.value.trim().toLowerCase();
  if (!q) return projectMembers.value;
  return projectMembers.value.filter(m => m.name.toLowerCase().includes(q));
});

function handleCommentInput() {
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
    await projectStore.saveTaskComment(task.value.id, {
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

const taskActivities = computed(() => (task.value?.activities || []).filter(activity => activity.type !== 'worklog'
  && activity.type !== 'comment' && !activity.action?.includes('留言') && !activity.action?.includes('發表')));
const hasActivity = computed(() => taskActivities.value.length > 0 || (task.value?.reviews?.length ?? 0) > 0);

const filteredEvents = computed(() => {
  if (!task.value) return [];
  const all: any[] = [];

  (task.value.comments || []).forEach(c => {
    if (!c.text?.trim() && !c.attachment) return;
    all.push({ ...c, eventCategory: 'comment' });
  });

  if (showActivity.value) {
    all.push(...taskActivities.value.map(activity => ({ ...activity, eventCategory: 'activity' })));
    all.push(...(task.value.reviews || []).map(review => ({ ...review, eventCategory: 'review' })));
  }

  return all.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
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
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
