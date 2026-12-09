<template>
  <div class="chat-widget" @keydown.esc.stop="closeChat">
    <button
      ref="launcher"
      type="button"
      class="chat-widget-launcher"
      :aria-label="isOpen ? `收合 ${chatName}` : `開啟 ${chatName}`"
      :aria-expanded="isOpen"
      :aria-controls="hasOpened ? 'moru-chat-panel' : undefined"
      @click="toggleChat"
    >
      <img class="chat-widget-logo" :src="chatIcon" alt="" width="44" height="44" />
    </button>

    <Transition name="chat-panel">
      <section
        ref="panel"
        v-if="hasOpened"
        v-show="isOpen"
        id="moru-chat-panel"
        class="chat-widget-panel"
        :inert="!isOpen"
        aria-labelledby="moru-chat-title"
        :data-resize-edge="resizeEdge"
        :style="{ '--chat-panel-width': panelWidth, '--chat-panel-height': panelHeight }"
        @pointermove="resizePanel"
        @pointerup="stopResize"
        @pointercancel="stopResize"
        @lostpointercapture="stopResize"
      >
        <header class="chat-widget-header">
          <h2 id="moru-chat-title">{{ chatName }}</h2>
          <a :href="chatUrl" target="_blank" rel="noopener noreferrer">在新分頁開啟</a>
          <button ref="closeButton" type="button" aria-label="收合聊天視窗" @click="closeChat">×</button>
        </header>
        <iframe :src="chatUrl" :title="chatName" loading="lazy" />
        <div v-for="edge in resizeEdges" :key="edge" class="chat-resize-handle" :data-edge="edge"
          aria-hidden="true" @pointerdown="startResize($event, edge)" />
      </section>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue';
import chatIcon from '../../assets/moru-chat.png';
import { moruUrl as chatUrl } from '../../utils/moru';

const chatName = 'MORU AI';
const hasOpened = ref(false);
const isOpen = ref(false);
const launcher = ref<HTMLButtonElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const panelWidth = ref<string>();
const panelHeight = ref<string>();
const resizeEdges = ['left', 'top', 'top-left'] as const;
type ResizeEdge = typeof resizeEdges[number];
const resizeEdge = ref<ResizeEdge | null>(null);
let resize: {
  pointerId: number;
  handle: HTMLElement;
  edge: ResizeEdge;
  x: number;
  y: number;
  width: number;
  height: number;
} | null = null;

function startResize(event: PointerEvent, edge: ResizeEdge) {
  if (!panel.value || resize || event.button !== 0) return;
  const handle = event.currentTarget as HTMLElement;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  resize = {
    pointerId: event.pointerId, handle, edge, x: event.clientX, y: event.clientY,
    width: panel.value.offsetWidth, height: panel.value.offsetHeight
  };
  resizeEdge.value = edge;
}

function resizePanel(event: PointerEvent) {
  if (!resize || event.pointerId !== resize.pointerId) return;
  if (resize.edge !== 'top') panelWidth.value = `${Math.max(0, resize.width + resize.x - event.clientX)}px`;
  if (resize.edge !== 'left') panelHeight.value = `${Math.max(0, resize.height + resize.y - event.clientY)}px`;
}

function stopResize(event?: PointerEvent) {
  if (!resize || (event && event.pointerId !== resize.pointerId)) return;
  const { pointerId, handle } = resize;
  resize = null;
  resizeEdge.value = null;
  if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
}

async function toggleChat() {
  if (isOpen.value) {
    closeChat();
    return;
  }

  hasOpened.value = true;
  isOpen.value = true;
  await nextTick();
  closeButton.value?.focus({ preventScroll: true });
}

function closeChat() {
  if (!isOpen.value) return;

  stopResize();
  isOpen.value = false;
  launcher.value?.focus({ preventScroll: true });
}
</script>
