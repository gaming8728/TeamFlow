<template>
  <div ref="dock" class="moru-dock">
    <button v-if="isAway || walking" type="button" class="moru-return" aria-label="讓 Moru 回到圓圈"
      title="讓 Moru 回來" @click="returnAndFocus">
      <AppIcon name="home" />
    </button>
    <button ref="launcher" type="button" class="chat-widget-launcher"
      :class="{
        'moru-away': isAway, 'moru-dragging': dragging, 'moru-walking': walking,
        'moru-landing': landing, 'moru-reminding': !!reminder
      }"
      :data-reaction="reminder?.reaction"
      :style="{ transform: 'translate(' + position.x + 'px, ' + position.y + 'px)' }"
      :aria-label="open ? '收合 MORU AI' : '開啟 MORU AI'"
      :aria-expanded="open" :aria-controls="hasOpened ? 'moru-chat-panel' : undefined"
      @click="activate" @pointerdown="grab" @pointermove="move" @pointerup="drop"
      @pointercancel="drop" @lostpointercapture="drop">
      <img class="chat-widget-logo" :src="petIcon" alt="" width="50" height="50" draggable="false"
        @animationend="finishLanding" />
      <span v-if="reminder" class="moru-reaction" aria-hidden="true"><AppIcon :name="reminder.icon" /></span>
    </button>
    <div class="moru-reminder" role="status">{{ reminder?.text }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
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

function goHome() {
  cancelOuting();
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
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    goHome();
    return;
  }
  cancelOuting();
  automaticOuting = true;
  walking.value = true;
  position.value = { x: 0, y: 0 };
  outingTimer = window.setTimeout(() => {
    cancelOuting();
    landing.value = true;
  }, walkDuration);
}

function finishLanding(event: AnimationEvent) {
  if (event.animationName === 'moru-land') landing.value = false;
}

function grab(event: PointerEvent) {
  if (event.button !== 0 || grabState) return;
  const bounds = dock.value?.getBoundingClientRect();
  const pet = launcher.value;
  if (!bounds || !pet) return;
  const current = pet.getBoundingClientRect();
  const wasWalking = walking.value;
  cancelOuting();
  landing.value = false;
  if (wasWalking) position.value = { x: current.left - bounds.left, y: current.top - bounds.top };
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
    landing.value = true;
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
  if (document.hidden || props.open || props.remindersPaused || grabState) {
    scheduleReminder(minute);
    return;
  }
  scheduleReminder(25 * minute);
  automaticOuting = !isAway.value && !launcher.value?.matches(':focus-visible')
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  else cancelOuting();
}

watch(() => props.remindersPaused, paused => {
  if (!paused) return;
  if (automaticOuting) goHome();
  else cancelOuting();
});

onMounted(() => {
  scheduleReminder(5 * minute);
  window.addEventListener('resize', keepInView);
  document.addEventListener('visibilitychange', handleVisibility);
});
onUnmounted(() => {
  window.clearTimeout(reminderTimer);
  window.clearTimeout(outingTimer);
  window.removeEventListener('resize', keepInView);
  document.removeEventListener('visibilitychange', handleVisibility);
});

defineExpose({ focusLauncher });
</script>
