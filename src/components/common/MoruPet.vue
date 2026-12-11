<template>
  <div ref="dock" class="moru-dock">
    <button v-if="isAway || walking" type="button" class="moru-return" aria-label="讓 Moru 回到圓圈"
      title="讓 Moru 回來" @click="returnAndFocus">
      <AppIcon name="home" />
    </button>
    <button ref="launcher" type="button" class="chat-widget-launcher"
      :class="{
        'moru-away': isAway, 'moru-dragging': dragging, 'moru-walking': walking,
        'moru-landing': landing, 'moru-reminding': !!reminder, 'moru-petted': petted
      }"
      :data-reaction="reminder?.reaction"
      :style="{ transform: 'translate(' + position.x + 'px, ' + position.y + 'px)' }"
      :aria-label="open ? '收合 MORU 對話' : '開啟 MORU 對話'"
      :title="open ? '收合 MORU 對話' : '點擊開啟對話，拖曳移動 MORU'"
      :aria-expanded="open" :aria-controls="hasOpened ? 'moru-chat-panel' : undefined"
      @click="activate" @pointerdown="grab" @pointermove="move" @pointerup="drop"
      @pointercancel="drop" @lostpointercapture="drop">
      <img class="chat-widget-logo" :src="petIcon" alt="" width="50" height="50" draggable="false"
        @animationend="finishLanding" />
      <span v-if="petted || reminder" class="moru-reaction" aria-hidden="true">
        <AppIcon :name="petted ? 'favorite' : reminder?.icon ?? ''" />
      </span>
    </button>
    <div v-show="!open" class="moru-actions" role="group" aria-label="與 MORU 互動">
      <button type="button" aria-label="摸摸 MORU" title="摸摸 MORU" @click="petMoru">
        <AppIcon name="favorite" />
      </button>
      <button type="button" aria-label="讓 MORU 散步" title="讓 MORU 散步" @click="takeStroll">
        <AppIcon name="directions_walk" />
      </button>
    </div>
    <div class="moru-reminder" role="status">{{ reminder?.text }}</div>
    <span class="moru-feedback" role="status">{{ petted ? 'MORU 很開心！' : '' }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import petIcon from '../../assets/moru-pet.png';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ open: boolean; hasOpened: boolean; remindersPaused: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
const dock = ref<HTMLElement | null>(null);
const launcher = ref<HTMLButtonElement | null>(null);
const position = ref({ x: 0, y: 0 });
const isAway = computed(() => position.value.x !== 0 || position.value.y !== 0);
const dragging = ref(false);
const walking = ref(false);
const landing = ref(false);
const petted = ref(false);
const reminders = [
  { text: '喝口水，休息一下吧！', reaction: 'water', icon: 'water_drop' },
  { text: '看向遠方，讓眼睛休息一下。', reaction: 'eyes', icon: 'visibility' },
  { text: '起來伸個懶腰，活動一下吧！', reaction: 'stretch', icon: 'accessibility_new' }
];
const reminder = ref<(typeof reminders)[number]>();
const walkDuration = 900;
const minute = 60_000;
let reminderIndex = 0;
let reminderTimer: number | undefined;
let outingTimer: number | undefined;
let pettingTimer: number | undefined;
let automaticOuting = false;
let suppressClick = false;
let grabState: { pointerId: number; x: number; y: number; originX: number; originY: number } | null = null;

function bounded(x: number, y: number) {
  const bounds = dock.value?.getBoundingClientRect();
  if (!bounds) return { x: 0, y: 0 };
  return {
    x: Math.max(8 - bounds.left, Math.min(window.innerWidth - bounds.right - 8, x)),
    y: Math.max(8 - bounds.top, Math.min(0, y))
  };
}

function cancelOuting() {
  window.clearTimeout(outingTimer);
  automaticOuting = false;
  walking.value = false;
  reminder.value = undefined;
}

function clearPetting() {
  window.clearTimeout(pettingTimer);
  pettingTimer = undefined;
  petted.value = false;
}

function allowsMotion() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function goHome() {
  cancelOuting();
  clearPetting();
  landing.value = false;
  position.value = { x: 0, y: 0 };
}

function focusLauncher() {
  launcher.value?.focus({ preventScroll: true });
}

function returnAndFocus() {
  walkHome();
  focusLauncher();
}

function walkHome() {
  if (!allowsMotion()) {
    goHome();
    return;
  }
  cancelOuting();
  clearPetting();
  landing.value = false;
  automaticOuting = true;
  walking.value = true;
  position.value = { x: 0, y: 0 };
  outingTimer = window.setTimeout(() => {
    cancelOuting();
    landing.value = true;
  }, walkDuration);
}

function stopAtCurrentPosition() {
  if (walking.value) {
    const bounds = dock.value?.getBoundingClientRect();
    const current = launcher.value?.getBoundingClientRect();
    if (bounds && current) position.value = bounded(current.left - bounds.left, current.top - bounds.top);
  }
  cancelOuting();
}

async function petMoru() {
  if (grabState) return;
  stopAtCurrentPosition();
  landing.value = false;
  if (petted.value) {
    clearPetting();
    await nextTick();
  }
  petted.value = true;
  pettingTimer = window.setTimeout(clearPetting, 1_600);
}

function takeStroll() {
  if (grabState || walking.value) return;
  cancelOuting();
  clearPetting();
  landing.value = false;
  const { x, y } = position.value;
  const left = bounded(x - 144, y);
  const right = bounded(x + 144, y);
  const target = x - left.x >= 72 ? left : right;
  if (target.x === x) return;
  walking.value = allowsMotion();
  position.value = target;
  if (walking.value) {
    outingTimer = window.setTimeout(() => {
      cancelOuting();
      landing.value = true;
    }, walkDuration);
  }
}

function finishLanding(event: AnimationEvent) {
  if (event.animationName === 'moru-land') landing.value = false;
}

function grab(event: PointerEvent) {
  if (event.button !== 0 || grabState) return;
  const pet = launcher.value;
  if (!pet) return;
  stopAtCurrentPosition();
  clearPetting();
  landing.value = false;
  suppressClick = false;
  grabState = {
    pointerId: event.pointerId, x: event.clientX, y: event.clientY,
    originX: position.value.x, originY: position.value.y
  };
  pet.setPointerCapture(event.pointerId);
}

function move(event: PointerEvent) {
  if (!grabState || grabState.pointerId !== event.pointerId) return;
  const dx = event.clientX - grabState.x;
  const dy = event.clientY - grabState.y;
  if (!dragging.value && Math.hypot(dx, dy) < 6) return;
  dragging.value = true;
  position.value = bounded(grabState.originX + dx, grabState.originY + dy);
}

function drop(event: PointerEvent) {
  if (!grabState || grabState.pointerId !== event.pointerId) return;
  grabState = null;
  if (dragging.value) {
    suppressClick = true;
    if (Math.hypot(position.value.x, position.value.y) < 34) goHome();
    landing.value = allowsMotion();
  }
  dragging.value = false;
}

function activate(event: MouseEvent) {
  if (suppressClick && event.detail > 0) return;
  goHome();
  emit('toggle');
}

function scheduleReminder(delay: number) {
  reminderTimer = window.setTimeout(showReminder, delay);
}

function showReminder() {
  if (document.hidden || props.open || props.remindersPaused || grabState || walking.value || petted.value) {
    scheduleReminder(minute);
    return;
  }
  scheduleReminder(25 * minute);
  automaticOuting = !isAway.value && !launcher.value?.matches(':focus-visible')
    && allowsMotion();
  if (automaticOuting) {
    landing.value = false;
    walking.value = true;
    position.value = bounded(-96, -5);
  }
  outingTimer = window.setTimeout(() => {
    walking.value = false;
    reminder.value = reminders[reminderIndex++ % reminders.length];
    outingTimer = window.setTimeout(() => {
      if (automaticOuting) walkHome();
      else cancelOuting();
    }, 9_000);
  }, automaticOuting ? walkDuration : 0);
}

function keepInView() {
  if (isAway.value) position.value = bounded(position.value.x, position.value.y);
}

function handleVisibility() {
  if (!document.hidden) return;
  if (automaticOuting) goHome();
  else stopAtCurrentPosition();
  clearPetting();
}

watch(() => props.remindersPaused, paused => {
  if (!paused) return;
  if (automaticOuting) goHome();
  else stopAtCurrentPosition();
  clearPetting();
});

onMounted(() => {
  scheduleReminder(5 * minute);
  window.addEventListener('resize', keepInView);
  document.addEventListener('visibilitychange', handleVisibility);
});
onUnmounted(() => {
  window.clearTimeout(reminderTimer);
  window.clearTimeout(outingTimer);
  window.clearTimeout(pettingTimer);
  window.removeEventListener('resize', keepInView);
  document.removeEventListener('visibilitychange', handleVisibility);
});

defineExpose({ focusLauncher });
</script>
