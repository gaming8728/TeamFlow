<template>
  <section class="project-roadmap card" aria-labelledby="project-roadmap-title">
    <header class="project-roadmap-header">
      <div>
        <h3 id="project-roadmap-title">專案路線圖</h3>
        <p v-if="stages.length">{{ project.phases.length }} 個階段 · {{ totals.done }} / {{ project.tasks.length }} 項任務完成</p>
      </div>
    </header>

    <div v-if="stages.length" class="project-roadmap-filters" role="group" aria-label="篩選路線圖的任務">
      <button
        v-for="filter in filters"
        :key="filter.id"
        type="button"
        :aria-pressed="activeFilter === filter.id"
        @click="setFilter(filter.id)"
      >
        {{ filter.label }} <span>{{ totals[filter.id] }}</span>
      </button>
    </div>

    <div v-if="activeStage" class="project-roadmap-layout">
      <div class="project-roadmap-scene">
        <div class="project-roadmap-camera">
          <span class="project-roadmap-mouse-hint">左鍵拖曳平移 · 右鍵拖曳旋轉 · 滾輪縮放 · 點柱體開啟任務</span>
          <span class="project-roadmap-touch-hint">拖曳旋轉 · 點柱體開啟任務</span>
          <div role="group" aria-label="3D 路線圖視角">
            <button type="button" aria-label="向左旋轉" @click="rotate(20)">↶</button>
            <button type="button" aria-label="向右旋轉" @click="rotate(-20)">↷</button>
            <button type="button" @click="showOverhead">俯視</button>
            <button type="button" class="project-roadmap-focus" @click="toggleFocus">
              {{ focused ? '返回總覽' : '聚焦階段' }}
            </button>
            <button type="button" @click="resetView">重設視角</button>
          </div>
        </div>
        <div class="project-roadmap-plot">
          <canvas
            ref="canvas"
            class="project-roadmap-canvas"
            :class="{ 'is-dragging': dragging, 'has-target': hasTarget }"
            aria-hidden="true"
            @pointerdown="startDrag"
            @pointermove="movePointer"
            @pointerleave="clearHover"
            @pointerup="endDrag"
            @pointercancel="clearDrag"
            @lostpointercapture="clearDrag"
            @contextmenu.prevent
            @wheel="zoomAtPointer"
          ></canvas>
          <div v-if="mapTask" class="project-roadmap-map-task" aria-hidden="true">
            <strong>{{ mapTask.task.title }}</strong>
            <span>{{ TASK_STATUS_CONFIG[mapTask.task.status].label }} · {{ mapTask.progress }}% · {{ mapTask.assignee }}<template v-if="mapTask.dateLabel"> · {{ mapTask.dateLabel }}</template></span>
          </div>
        </div>
        <div>
          <div v-if="focused && pageCount > 1" class="project-roadmap-pages">
            <button type="button" :disabled="activePage === 0" @click="selectPage(activePage - 1)">上一頁</button>
            <span aria-live="polite">{{ activePage + 1 }} / {{ pageCount }} 頁 · {{ activeStage.visibleTasks.length }} 項任務</span>
            <button type="button" :disabled="activePage + 1 >= pageCount" @click="selectPage(activePage + 1)">下一頁</button>
          </div>
          <div class="project-roadmap-legend" aria-label="方塊顏色代表的任務狀態">
            <span v-for="item in legend" :key="item.label">
              <i :style="{ backgroundColor: item.color }" aria-hidden="true"></i>{{ item.label }}
            </span>
            <span><i class="project-roadmap-deadline-key" :style="{ borderColor: palette.deadline }" aria-hidden="true"></i>7 天內到期或已逾期</span>
            <span>柱高代表任務進度</span>
          </div>
        </div>
      </div>

      <div class="project-roadmap-inspector">
        <FormDropdown>
          <select class="form-select project-roadmap-phase-picker" aria-label="選擇專案階段" :value="activeStage.id" @change="selectStage">
            <option v-for="stage in stages" :key="stage.id" :value="stage.id">{{ stage.number }}. {{ stage.title }}（{{ stage.visibleTasks.length }}）</option>
          </select>
        </FormDropdown>
        <div class="project-roadmap-stage-summary">
          <h4>{{ activeStage.title }}</h4>
          <p v-if="activeStage.goal" class="project-roadmap-goal" :title="activeStage.goal">{{ activeStage.goal }}</p>
          <div class="project-roadmap-progress-label">
            <span>{{ activeStage.done }} / {{ activeStage.tasks.length }} 項完成</span>
            <span v-if="activeStage.blocked" class="project-roadmap-blockers">{{ activeStage.blocked }} 項需要協助</span>
          </div>
          <progress v-if="activeStage.tasks.length" :value="activeStage.done" :max="activeStage.tasks.length" aria-label="階段任務完成度"></progress>
        </div>
        <ul v-if="activeStage.visibleTasks.length" :key="`${activeStage.id}:${activeFilter}`" class="project-roadmap-tasks">
          <li v-for="(item, index) in activeStage.visibleTasks" :key="item.task.id" class="project-roadmap-task-row">
            <button
              type="button"
              class="project-roadmap-task"
              :class="{ 'is-highlighted': highlightedTask === item.task.id }"
              @click="openTask(item.task)"
              @pointerenter="listTaskId = item.task.id"
              @pointerleave="listTaskId = undefined"
              @focus="listTaskId = item.task.id"
              @blur="listTaskId = undefined"
            >
              <span class="project-roadmap-task-copy">
                <strong>{{ item.task.title }}</strong>
                <span>{{ item.assignee }}<span v-if="item.dateLabel" :class="{ 'project-roadmap-blockers': item.dueSoon }"> · {{ item.dateLabel }}</span></span>
              </span>
              <span :class="['badge', TASK_STATUS_CONFIG[item.task.status].badgeClass]">{{ TASK_STATUS_CONFIG[item.task.status].label }}</span>
            </button>
            <button
              type="button"
              class="project-roadmap-locate"
              :class="{ 'is-located': locatedTaskId === item.task.id }"
              :aria-label="`在地圖定位 ${item.task.title}`"
              @click="locateTask(item.task.id, index)"
            >定位</button>
          </li>
        </ul>
        <p v-else class="project-roadmap-empty">{{ activeStage.tasks.length ? '這個階段沒有符合篩選的任務。' : '這個階段尚無任務。' }}</p>
        <RouterLink :to="{ name: 'Tasks', query: { ...$route.query, phase: activeStage.id || undefined } }" class="project-roadmap-link">
          {{ activeStage.id ? '查看階段任務' : '前往任務清單' }} <span aria-hidden="true">→</span>
        </RouterLink>
      </div>
    </div>
    <p v-else class="project-roadmap-empty">
      尚未建立階段分區。
      <RouterLink :to="{ name: 'Tasks', query: { ...$route.query, phase: undefined } }">前往任務清單</RouterLink>
    </p>
  </section>
</template>

<script setup lang="ts">
import FormDropdown from '../common/FormDropdown.vue';
import { computed, ref, watchEffect } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { TASK_STATUS_CONFIG, type Project, type Task } from '../../types';
import { drawRoadmap, pickRoadmapTarget, ROADMAP_PALETTES, ROADMAP_TASKS_PER_PAGE } from './roadmap-scene';

const props = defineProps<{ project: Project }>();
const authStore = useAuthStore();
const uiStore = useUiStore();
const selectedId = ref<string>();
const canvas = ref<HTMLCanvasElement>();
const mapTaskId = ref<string>();
const listTaskId = ref<string>();
const locatedTaskId = ref<string>();
const focused = ref(false);
const page = ref(0);
const hasTarget = ref(false);
const defaultView = { yaw: -24, pitch: 34, panX: 0, panY: 0, zoom: 1 };
const view = ref({ ...defaultView });
const filters = [
  { id: 'all', label: '全部任務' },
  { id: 'mine', label: '與我相關' },
  { id: 'blocked', label: '需要協助' },
  { id: 'due', label: '期限提醒' },
] as const;
type FilterId = typeof filters[number]['id'];
const activeFilter = ref<FilterId>('all');
const palette = computed(() => ROADMAP_PALETTES[uiStore.isDark ? 'dark' : 'light']);
const legend = computed(() => [
  { label: '待分派／待處理', color: palette.value.tasks.todo },
  { label: '進行中', color: palette.value.tasks.inprogress },
  { label: '待審核', color: palette.value.tasks.review },
  { label: '已完成', color: palette.value.tasks.done },
  { label: '需協助', color: palette.value.tasks.blocked },
]);

const taskInfo = computed(() => {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const members = new Map(props.project.members.map(member => [member.id, member.name]));
  const userId = authStore.currentUser?.id;
  return props.project.tasks.map(task => {
    const date = task.dueDate?.slice(0, 10) ?? '';
    const dateTime = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
    const days = Number.isFinite(dateTime) ? (dateTime - today) / 86_400_000 : Infinity;
    const dueSoon = task.status !== 'done' && days <= 7;
    let dateLabel = Number.isFinite(days) ? date : '';
    if (dueSoon && days < 0) dateLabel = `逾期 ${-days} 天 · ${date}`;
    else if (dueSoon && days === 0) dateLabel = `今天到期 · ${date}`;
    else if (dueSoon) dateLabel = `${days} 天後到期 · ${date}`;
    const progress = task.status === 'done' ? 100 : Math.min(100, Math.max(0, task.progress || 0));
    return {
      task, days, dateLabel, dueSoon, progress,
      assignee: (task.assigneeId && members.get(task.assigneeId)) || '未指派',
      mine: !!userId && (task.assigneeId === userId || task.collaboratorId === userId),
    };
  });
});
type TaskInfo = typeof taskInfo.value[number];
const taskInfoById = computed(() => new Map(taskInfo.value.map(item => [item.task.id, item])));
const highlightedTask = computed(() => mapTaskId.value ?? listTaskId.value ?? locatedTaskId.value);
const mapTask = computed(() => taskInfoById.value.get(mapTaskId.value ?? locatedTaskId.value ?? ''));
const totals = computed(() => {
  const items = taskInfo.value;
  return {
    all: items.length,
    mine: items.filter(item => item.mine).length,
    blocked: items.filter(item => item.task.status === 'blocked').length,
    due: items.filter(item => item.dueSoon).length,
    done: items.filter(item => item.task.status === 'done').length,
  };
});

function urgency(item: TaskInfo) {
  if (item.task.status === 'blocked') return 0;
  if (item.task.status === 'done') return 3;
  return item.dueSoon ? 1 : 2;
}

function matchesFilter(item: TaskInfo, filter: FilterId) {
  switch (filter) {
    case 'mine': return item.mine;
    case 'blocked': return item.task.status === 'blocked';
    case 'due': return item.dueSoon;
    case 'all': return true;
  }
}

const stages = computed(() => {
  const groups = [...props.project.phases].sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(({ id, title, goal }, index) => ({ id, title, goal, number: index + 1, tasks: [] as TaskInfo[], done: 0, blocked: 0 }));
  const unassigned = { id: '', title: '未分區任務', goal: undefined, number: groups.length + 1, tasks: [] as TaskInfo[], done: 0, blocked: 0 };
  const byId = new Map(groups.map(group => [group.id, group]));
  for (const item of taskInfo.value) {
    const { task } = item;
    const group = byId.get(task.phaseId ?? '') ?? unassigned;
    group.tasks.push(item);
    if (task.status === 'done') group.done += 1;
    if (task.status === 'blocked') group.blocked += 1;
  }
  if (unassigned.tasks.length) groups.push(unassigned);
  return groups.map(group => ({
    ...group,
    visibleTasks: group.tasks.filter(item => matchesFilter(item, activeFilter.value))
      .sort((a, b) => urgency(a) - urgency(b) || a.days - b.days),
  }));
});
const activeStage = computed(() => stages.value.find(stage => stage.id === selectedId.value) ?? stages.value[0]);
const pageCount = computed(() => Math.max(1, Math.ceil((activeStage.value?.visibleTasks.length ?? 0) / ROADMAP_TASKS_PER_PAGE)));
const activePage = computed(() => Math.min(page.value, pageCount.value - 1));
const visibleStages = computed(() => {
  const offset = focused.value ? activePage.value * ROADMAP_TASKS_PER_PAGE : 0;
  const groups = focused.value && activeStage.value ? [activeStage.value] : stages.value;
  return groups.map(stage => ({
    id: stage.id, title: stage.title, number: stage.number,
    taskCount: stage.visibleTasks.length,
    tasks: stage.visibleTasks.slice(offset, offset + ROADMAP_TASKS_PER_PAGE)
      .map(({ task, dueSoon, progress }) => ({ id: task.id, status: task.status, progress, dueSoon })),
  }));
});

function setFilter(filter: FilterId) {
  activeFilter.value = filter;
  selectPage(0);
  if (filter !== 'all' && !activeStage.value?.visibleTasks.length) {
    const matchingStage = stages.value.find(stage => stage.visibleTasks.length);
    if (matchingStage) selectedId.value = matchingStage.id;
  }
}

function selectStage(event: Event) {
  selectedId.value = (event.target as HTMLSelectElement).value;
  selectPage(0);
}

function selectPage(nextPage: number) {
  page.value = nextPage;
  locatedTaskId.value = undefined;
  listTaskId.value = undefined;
  clearHover();
}

function toggleFocus() {
  focused.value = !focused.value;
  selectPage(0);
  view.value = { ...view.value, panX: 0, panY: 0, zoom: 1 };
}

function locateTask(taskId: string, index: number) {
  focused.value = true;
  selectPage(Math.floor(index / ROADMAP_TASKS_PER_PAGE));
  locatedTaskId.value = taskId;
  showOverhead();
  canvas.value?.scrollIntoView({ block: 'nearest' });
}

function showOverhead() {
  view.value = { ...defaultView, yaw: 0, pitch: 76 };
}

function openTask(task: Task) {
  clearHover();
  uiStore.openModal('modal-task-detail', task);
}

let hitAreas: ReturnType<typeof drawRoadmap> = [];
const canvasSize = ref({ width: 0, height: 0 });
watchEffect(onCleanup => {
  if (!canvas.value) return;
  const observer = new ResizeObserver(([entry]) => {
    if (entry) canvasSize.value = { width: entry.contentRect.width, height: entry.contentRect.height };
  });
  observer.observe(canvas.value);
  onCleanup(() => observer.disconnect());
}, { flush: 'post' });

watchEffect(onCleanup => {
  const element = canvas.value;
  const { width, height } = canvasSize.value;
  const stages = visibleStages.value;
  const activeId = activeStage.value?.id;
  const camera = view.value;
  const colors = palette.value;
  const highlighted = highlightedTask.value;
  if (!element || !width || !height) return;
  const frame = requestAnimationFrame(() => {
    hitAreas = drawRoadmap(element, width, height, stages, activeId, camera, colors, highlighted);
  });
  onCleanup(() => cancelAnimationFrame(frame));
}, { flush: 'post' });

function rotate(degrees: number) {
  view.value = { ...view.value, yaw: (view.value.yaw + degrees) % 360 };
}

function resetView() {
  view.value = { ...defaultView };
}

function zoomAtPointer(event: WheelEvent) {
  if (event.ctrlKey || !event.deltaY) return;
  event.preventDefault();
  if (drag) return;

  const bounds = (event.currentTarget as HTMLCanvasElement).getBoundingClientRect();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
  const camera = view.value;
  const zoom = Math.max(0.5, Math.min(4, camera.zoom * Math.exp(-event.deltaY * unit * 0.002)));
  if (zoom === camera.zoom) return;

  const ratio = zoom / camera.zoom;
  const x = event.clientX - bounds.left - bounds.width / 2;
  const y = event.clientY - bounds.top - bounds.height / 2;
  view.value = {
    ...camera,
    zoom,
    panX: x - (x - camera.panX) * ratio,
    panY: y - (y - camera.panY) * ratio,
  };
  clearHover();
}

let drag: {
  id: number;
  x: number;
  y: number;
  button: number;
  pan: boolean;
  camera: typeof defaultView;
  moved: boolean;
} | undefined;
const dragging = ref(false);

function startDrag(event: PointerEvent) {
  if (drag || (event.button !== 0 && event.button !== 2)) return;
  drag = {
    id: event.pointerId, x: event.clientX, y: event.clientY, button: event.button,
    pan: event.button === 0 && event.pointerType === 'mouse', camera: view.value, moved: false,
  };
  (event.currentTarget as HTMLCanvasElement).setPointerCapture(event.pointerId);
}

function targetAt(event: PointerEvent) {
  const element = event.currentTarget as HTMLCanvasElement;
  const bounds = element.getBoundingClientRect();
  return pickRoadmapTarget(element, hitAreas, event.clientX - bounds.left, event.clientY - bounds.top);
}

function clearHover() {
  mapTaskId.value = undefined;
  hasTarget.value = false;
}

function movePointer(event: PointerEvent) {
  if (!drag) {
    if (event.pointerType === 'touch') return;
    const target = targetAt(event);
    mapTaskId.value = target?.taskId;
    hasTarget.value = !!target;
    return;
  }
  if (drag.id !== event.pointerId) return;
  if (event.pointerType === 'mouse' && !(event.buttons & (drag.button === 2 ? 2 : 1))) {
    clearDrag(event);
    return;
  }
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag.moved = true;
  dragging.value = true;
  clearHover();
  const camera = drag.camera;
  view.value = drag.pan ? {
    ...camera, panX: camera.panX + dx, panY: camera.panY + dy,
  } : {
    ...camera,
    yaw: (camera.yaw - dx * 0.45) % 360,
    pitch: Math.max(20, Math.min(76, camera.pitch + dy * 0.22)),
  };
}

function endDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  if (!drag.moved && drag.button === 0 && event.button === 0) {
    const target = targetAt(event);
    if (target) {
      if (target.stageId !== activeStage.value?.id) selectPage(0);
      selectedId.value = target.stageId;
      const task = target.taskId && taskInfoById.value.get(target.taskId)?.task;
      if (task) openTask(task);
    }
  }
  clearDrag(event);
}

function clearDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  drag = undefined;
  dragging.value = false;
}
</script>
