<template>
  <div class="kanban-wrapper" ref="wrapperRef">
    <!-- Mobile Single Column Navigation Bar (◀ 上一欄位 / 欄位分頁標籤 / 下一欄位 ▶) -->
    <div class="kanban-mobile-nav">
      <button
        type="button"
        class="btn btn-icon btn-sm btn-kanban-nav-arrow"
        :disabled="currentColIndex <= 0"
        @click="switchColByIndex(currentColIndex - 1)"
        aria-label="上一欄位"
      >
        <AppIcon name="chevron_left" />
      </button>

      <div class="kanban-mobile-tabs" ref="tabsContainerRef">
        <button
          v-for="(col, idx) in visibleColumns"
          :key="col.key"
          type="button"
          :class="[
            'kanban-mobile-tab',
            { active: col.key === activeColKey, 'drag-over': touchOverTarget === col.key }
          ]"
          :data-col-key="col.key"
          :aria-pressed="col.key === activeColKey"
          @click="switchColByIndex(idx)"
        >
          <span class="tab-dot" :style="{ backgroundColor: col.dotColor }"></span>
          <span>{{ col.label }}</span>
          <span class="kanban-mobile-tab-badge">
            {{ getTasksByStatus(col.key).length }}
          </span>
        </button>
      </div>

      <button
        type="button"
        class="btn btn-icon btn-sm btn-kanban-nav-arrow"
        :disabled="currentColIndex >= visibleColumns.length - 1"
        @click="switchColByIndex(currentColIndex + 1)"
        aria-label="下一欄位"
      >
        <AppIcon name="chevron_right" />
      </button>
    </div>

    <!-- Kanban Board Columns -->
    <div
      class="kanban-board-container"
      :style="{ '--kanban-column-count': visibleColumns.length }"
      ref="boardContainerRef"
      @touchstart.passive="handleBoardTouchStart"
      @touchend.passive="handleBoardTouchEnd"
    >
      <div
        v-for="col in visibleColumns"
        :key="col.key"
        :class="[
          'kanban-col',
          'card',
          {
            'active-single-col': col.key === activeColKey,
            'kanban-slide-enter-right': col.key === activeColKey && slideDirection === 'right',
            'kanban-slide-enter-left': col.key === activeColKey && slideDirection === 'left'
          }
        ]"
        :data-col="col.key"
      >
        <div class="kanban-col-header">
          <div class="kanban-col-title">
            <span class="kanban-col-dot" :style="{ backgroundColor: col.dotColor }"></span>
            <span>{{ col.label }}</span>
            <span class="kanban-col-count">{{ getTasksByStatus(col.key).length }}</span>
          </div>

          <button
            v-if="!projectStore.observation && col.key !== 'review' && (col.key !== 'done' || projectStore.activeProject?.requireReview === false)"
            type="button"
            class="btn btn-icon btn-sm"
            title="在此欄新增任務"
            @click="uiStore.openModal('modal-task-form', { status: col.key })"
          >
            +
          </button>
        </div>

        <!-- Cards List & Drop Zone -->
        <div
          class="kanban-cards-list"
          :data-status="col.key"
          @dragover.prevent="handleDragOver($event, col.key)"
          @dragleave="handleDragLeave"
          @drop="handleDrop($event, col.key)"
        >
          <KanbanCard
            v-for="task in getTasksByStatus(col.key)"
            :key="task.id"
            :task="task"
            @touchstart="handleCardTouchStart($event, task)"
            @touchmove="handleCardTouchMove($event, task)"
            @touchend="handleCardTouchEnd"
          />

          <div v-if="getTasksByStatus(col.key).length === 0" class="kanban-empty-col">
            尚無任務
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import { ref, computed, watch } from 'vue';
import { readStoredValue, writeStoredValue } from '../../utils/browser-storage';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { TASK_STATUS_CONFIG, type Task, type TaskStatusKey } from '../../types';
import KanbanCard from './KanbanCard.vue';

const projectStore = useProjectStore();
const uiStore = useUiStore();

const wrapperRef = ref<HTMLElement | null>(null);
const tabsContainerRef = ref<HTMLElement | null>(null);
const boardContainerRef = ref<HTMLElement | null>(null);

const activeColKey = ref<TaskStatusKey>('backlog');
const slideDirection = ref<'left' | 'right' | null>(null);

const COLUMNS_DEF: { key: TaskStatusKey; label: string; dotColor: string }[] = [
  { key: 'backlog', label: '待分派', dotColor: 'var(--color-slate)' },
  { key: 'todo', label: '待處理', dotColor: 'var(--color-lavender)' },
  { key: 'inprogress', label: '進行中', dotColor: 'var(--color-apricot)' },
  { key: 'review', label: '待審核', dotColor: 'var(--color-slate-dark)' },
  { key: 'done', label: '已完成', dotColor: 'var(--color-sage)' },
  { key: 'blocked', label: '暫停/需協助', dotColor: 'var(--color-rose)' }
];

const visibleColumns = computed(() => {
  const isReviewRequired = projectStore.activeProject?.requireReview !== false;
  return isReviewRequired
    ? COLUMNS_DEF
    : COLUMNS_DEF.filter(col => col.key !== 'review');
});

const currentColIndex = computed(() => {
  const idx = visibleColumns.value.findIndex(c => c.key === activeColKey.value);
  return idx >= 0 ? idx : 0;
});

function getTasksByStatus(status: TaskStatusKey): Task[] {
  return (projectStore.activeProject?.tasks || []).filter(t => t.status === status);
}

const columnPreference = computed(() => `teamflow_kanban_column_${projectStore.activeProject?.id ?? ''}`);
watch([columnPreference, visibleColumns], () => {
  const saved = readStoredValue(columnPreference.value);
  activeColKey.value = visibleColumns.value.find(col => col.key === saved)?.key
    ?? visibleColumns.value.find(col => getTasksByStatus(col.key).length)?.key
    ?? visibleColumns.value[0].key;
}, { immediate: true });

function switchColByIndex(targetIndex: number) {
  if (targetIndex < 0 || targetIndex >= visibleColumns.value.length) return;
  const currentIdx = currentColIndex.value;
  slideDirection.value = targetIndex > currentIdx ? 'right' : 'left';
  activeColKey.value = visibleColumns.value[targetIndex].key;
  writeStoredValue(columnPreference.value, activeColKey.value);
}

// --- Desktop HTML5 DnD ---
function isTransitionAllowed(sourceStatus: TaskStatusKey, targetStatus: TaskStatusKey): boolean {
  if (sourceStatus === targetStatus) return true;
  if (sourceStatus === 'backlog') {
    return targetStatus === 'todo' || targetStatus === 'inprogress';
  }
  if (sourceStatus === 'todo') {
    return targetStatus === 'backlog' || targetStatus === 'inprogress' || targetStatus === 'blocked';
  }
  if (sourceStatus === 'inprogress') {
    return targetStatus === 'todo' || targetStatus === 'backlog' || targetStatus === 'review' || targetStatus === 'blocked';
  }
  if (sourceStatus === 'review') {
    return targetStatus === 'inprogress';
  }
  if (sourceStatus === 'blocked') {
    return targetStatus === 'inprogress' || targetStatus === 'todo' || targetStatus === 'backlog';
  }
  if (sourceStatus === 'done') {
    return targetStatus === 'inprogress' || targetStatus === 'todo' || targetStatus === 'backlog';
  }
  return true;
}

function handleDragOver(e: DragEvent, targetStatus: TaskStatusKey) {
  const list = (e.currentTarget as HTMLElement);
  const draggingId = (window as any).__draggingTaskId;
  if (draggingId && projectStore.activeProject) {
    const task = projectStore.activeProject.tasks.find(t => t.id === draggingId);
    if (task && !isTransitionAllowed(task.status, targetStatus)) {
      list.classList.remove('drag-over');
      list.classList.add('drag-forbidden');
      return;
    }
  }
  list.classList.remove('drag-forbidden');
  list.classList.add('drag-over');
}

function handleDragLeave(e: DragEvent) {
  const list = (e.currentTarget as HTMLElement);
  list.classList.remove('drag-over', 'drag-forbidden');
}

async function handleDrop(e: DragEvent, targetStatus: TaskStatusKey) {
  const list = (e.currentTarget as HTMLElement);
  list.classList.remove('drag-over', 'drag-forbidden');
  (window as any).__draggingTaskId = null;
  const taskId = e.dataTransfer?.getData('text/plain');
  if (taskId) {
    await projectStore.moveTask(taskId, targetStatus);
  }
}

// --- Mobile Swipe Gesture on Board ---
let touchStartX = 0;
let touchStartY = 0;
let touchStartTime = 0;

function handleBoardTouchStart(e: TouchEvent) {
  if (e.touches.length === 1) {
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchStartTime = Date.now();
  }
}

function handleBoardTouchEnd(e: TouchEvent) {
  if (e.changedTouches.length === 1 && !isTouchDragging.value) {
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    const deltaY = e.changedTouches[0].clientY - touchStartY;
    const elapsed = Date.now() - touchStartTime;

    if (elapsed < 600 && Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
      if (deltaX < 0) {
        switchColByIndex(currentColIndex.value + 1);
      } else {
        switchColByIndex(currentColIndex.value - 1);
      }
    }
  }
}

// --- Mobile Touch Drag and Drop for Cards ---
const isTouchDragging = ref(false);
const touchOverTarget = ref<string | null>(null);
let touchDragCard: HTMLElement | null = null;
let touchDragGhost: HTMLElement | null = null;
let touchDragTaskId: string | null = null;
let cardTouchStartX = 0;
let cardTouchStartY = 0;

function handleCardTouchStart(e: TouchEvent, task: Task) {
  if (projectStore.observation) return;
  if (e.touches.length === 1) {
    cardTouchStartX = e.touches[0].clientX;
    cardTouchStartY = e.touches[0].clientY;
    touchDragCard = (e.target as HTMLElement).closest('.kanban-card') as HTMLElement;
    touchDragTaskId = task.id;
    isTouchDragging.value = false;
  }
}

function handleCardTouchMove(e: TouchEvent, task: Task) {
  if (!touchDragCard || e.touches.length !== 1) return;
  const curX = e.touches[0].clientX;
  const curY = e.touches[0].clientY;
  const dist = Math.hypot(curX - cardTouchStartX, curY - cardTouchStartY);

  if (!isTouchDragging.value && dist > 12) {
    isTouchDragging.value = true;
    touchDragCard.classList.add('is-touch-dragging');

    // Create ghost element
    touchDragGhost = touchDragCard.cloneNode(true) as HTMLElement;
    touchDragGhost.classList.add('kanban-touch-drag-ghost');
    touchDragGhost.style.width = `${touchDragCard.offsetWidth}px`;
    touchDragGhost.style.left = `${curX - touchDragCard.offsetWidth / 2}px`;
    touchDragGhost.style.top = `${curY - 30}px`;
    document.body.appendChild(touchDragGhost);
  }

  if (isTouchDragging.value && touchDragGhost) {
    if (e.cancelable) e.preventDefault();
    touchDragGhost.style.left = `${curX - touchDragCard.offsetWidth / 2}px`;
    touchDragGhost.style.top = `${curY - 30}px`;

    const el = document.elementFromPoint(curX, curY);
    const tabEl = el?.closest('.kanban-mobile-tab') as HTMLElement | null;
    touchOverTarget.value = tabEl?.dataset.colKey || null;
  }
}

async function handleCardTouchEnd(e: TouchEvent) {
  if (isTouchDragging.value && touchDragTaskId) {
    const touch = e.changedTouches[0];
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const tabEl = el?.closest('.kanban-mobile-tab') as HTMLElement | null;
    const targetKey = tabEl?.dataset.colKey as TaskStatusKey | undefined;

    if (targetKey) {
      await projectStore.moveTask(touchDragTaskId, targetKey);
      const targetIdx = visibleColumns.value.findIndex(c => c.key === targetKey);
      if (targetIdx >= 0) {
        switchColByIndex(targetIdx);
      }
    }

    if (touchDragGhost) {
      touchDragGhost.remove();
      touchDragGhost = null;
    }
    if (touchDragCard) {
      touchDragCard.classList.remove('is-touch-dragging');
      touchDragCard = null;
    }
  }

  isTouchDragging.value = false;
  touchOverTarget.value = null;
  touchDragTaskId = null;
}
</script>

<style scoped>
.kanban-wrapper {
  width: 100%;
}

.kanban-empty-col {
  padding: 1.5rem 0.5rem;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.8rem;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-md);
}
</style>
