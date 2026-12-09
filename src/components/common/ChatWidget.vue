<template>
  <div class="chat-widget" @keydown.esc.stop="closeChat">
    <button
      ref="launcher"
      type="button"
      class="chat-widget-launcher"
      :aria-label="isOpen ? `收合 ${chatName}` : `開啟 ${chatName}`"
      :aria-expanded="isOpen"
      :aria-controls="hasOpened ? 'lumina-chat-panel' : undefined"
      @click="toggleChat"
    >
      <img :src="chatIcon" alt="" width="32" height="32" />
    </button>

    <section
      v-if="hasOpened"
      v-show="isOpen"
      id="lumina-chat-panel"
      class="chat-widget-panel"
      aria-labelledby="lumina-chat-title"
    >
      <header class="chat-widget-header">
        <h2 id="lumina-chat-title">{{ chatName }}</h2>
        <a :href="chatUrl" target="_blank" rel="noopener noreferrer">在新分頁開啟</a>
        <button ref="closeButton" type="button" aria-label="收合聊天視窗" @click="closeChat">×</button>
      </header>
      <iframe :src="chatUrl" :title="chatName" loading="lazy" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue';
import chatIcon from '../../assets/lumina-chat.png';
import { moruUrl as chatUrl } from '../../utils/moru';

const chatName = 'MORU AI';
const hasOpened = ref(false);
const isOpen = ref(false);
const launcher = ref<HTMLButtonElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);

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

  isOpen.value = false;
  launcher.value?.focus({ preventScroll: true });
}
</script>
