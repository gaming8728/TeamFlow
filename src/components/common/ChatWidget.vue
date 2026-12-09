<template>
  <div class="chat-widget" @keydown.esc.stop="closeChat">
    <button
      ref="launcher"
      type="button"
      class="chat-widget-launcher"
      :aria-label="isOpen ? `收合 ${chatName}` : `開啟 ${chatName}`"
      :aria-expanded="isOpen"
      :aria-controls="hasOpened ? 'lumina-chat-panel' : undefined"
      :title="chatName"
      @click="toggleChat"
    >
      <MoruMascot
        size="sm"
        :mood="isSending ? 'thinking' : isOpen ? 'happy' : 'idle'"
      />
    </button>

    <section
      v-if="hasOpened"
      v-show="isOpen"
      id="lumina-chat-panel"
      class="chat-widget-panel"
      aria-labelledby="lumina-chat-title"
    >
      <header class="chat-widget-header">
        <div class="chat-widget-brand">
          <MoruMascot size="xs" :mood="isSending ? 'thinking' : 'idle'" />
          <h2 id="lumina-chat-title">{{ chatName }}</h2>
          <span
            class="chat-widget-status"
            :class="statusClass"
            :title="statusTooltip"
          >
            <span class="chat-widget-status-dot" aria-hidden="true" />
            {{ statusLabel }}
          </span>
        </div>
        <div class="chat-widget-header-actions">
          <button
            v-if="messages.length > 0"
            type="button"
            class="chat-widget-text-btn"
            :disabled="isSending"
            @click="startNewChat"
          >
            新對話
          </button>
          <a
            :href="chatUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="chat-widget-external"
          >
            在新分頁開啟
          </a>
          <button
            ref="closeButton"
            type="button"
            class="chat-widget-close-btn"
            aria-label="收合聊天視窗"
            @click="closeChat"
          >
            ×
          </button>
        </div>
      </header>

      <div ref="messagesContainer" class="chat-widget-body">
        <!-- Welcome screen with animated interactive MORU mascot -->
        <div v-if="messages.length === 0" class="chat-widget-welcome">
          <div class="chat-widget-mascot-stage">
            <transition name="moru-bubble-fade">
              <div v-if="pokeGreeting" class="chat-widget-mascot-bubble" role="status">
                {{ pokeGreeting }}
              </div>
            </transition>
            <MoruMascot
              size="lg"
              :mood="isSending ? 'thinking' : 'idle'"
              interactive
              @poke="handleMascotPoke"
            />
          </div>

          <h3 class="chat-widget-welcome-title">
            今天想<span class="chat-widget-accent">聊些什麼？</span>
          </h3>
          <p class="chat-widget-welcome-sub">
            和 MORU 一起發想、寫作、解題，或討論目前的專題分工。
          </p>

          <div class="chat-widget-prompts">
            <button
              v-for="card in promptCards"
              :key="card.id"
              type="button"
              class="chat-prompt-card"
              :disabled="isSending"
              @click="applyPromptCard(card)"
            >
              <span class="chat-prompt-icon" :class="`chat-prompt-icon--${card.tone}`" aria-hidden="true">
                <svg v-if="card.icon === 'bulb'" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.3 1 2.3h6c0-1 .3-1.7 1-2.3A7 7 0 0 0 12 2Z" />
                </svg>
                <svg v-else-if="card.icon === 'pen'" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
                <svg v-else-if="card.icon === 'code'" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="16 18 22 12 16 6" />
                  <polyline points="8 6 2 12 8 18" />
                </svg>
                <svg v-else-if="card.icon === 'project'" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="4" y="4" width="16" height="16" rx="2" />
                  <path d="M8 9h8M8 13h8M8 17h5" />
                </svg>
                <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v18H4.5A2.5 2.5 0 0 0 2 23.5V5.5Z" />
                  <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13v18h6.5a2.5 2.5 0 0 1 2.5 2.5V5.5Z" />
                </svg>
              </span>
              <span class="chat-prompt-copy">
                <strong>{{ card.title }}</strong>
                <span>{{ card.subtitle }}</span>
              </span>
            </button>
          </div>
        </div>

        <!-- Conversation history -->
        <div v-else class="chat-widget-messages" role="log" aria-live="polite">
          <article
            v-for="msg in messages"
            :key="msg.id"
            class="chat-msg"
            :class="`chat-msg--${msg.role}`"
          >
            <div v-if="msg.role === 'assistant'" class="chat-msg-avatar">
              <MoruMascot size="xs" mood="idle" />
            </div>
            <div class="chat-msg-bubble">
              <img
                v-if="msg.image"
                :src="`data:${msg.image.mimeType};base64,${msg.image.data}`"
                :alt="msg.image.name || '已上傳的圖片'"
                class="chat-msg-image"
              />
              <div
                v-if="msg.role === 'assistant'"
                class="chat-msg-content chat-msg-markdown"
                v-html="renderMarkdown(msg.text)"
              />
              <div v-else class="chat-msg-content chat-msg-plain">{{ msg.text }}</div>
              <div v-if="msg.role === 'assistant'" class="chat-msg-actions">
                <button
                  type="button"
                  class="chat-msg-copy-btn"
                  @click="copyMessage(msg)"
                >
                  {{ copiedMessageId === msg.id ? '已複製' : '複製' }}
                </button>
              </div>
            </div>
          </article>

          <article v-if="isSending" class="chat-msg chat-msg--assistant chat-msg--thinking">
            <div class="chat-msg-avatar">
              <MoruMascot size="xs" mood="thinking" />
            </div>
            <div class="chat-msg-bubble chat-msg-thinking-bubble">
              <span class="chat-thinking-dots" aria-hidden="true">
                <span /><span /><span />
              </span>
              <span>MORU 正在思考中…</span>
            </div>
          </article>

          <div v-if="errorMessage" class="chat-widget-error" role="alert">
            <span>{{ errorMessage }}</span>
            <button
              v-if="lastFailedPayload"
              type="button"
              class="chat-widget-retry-btn"
              :disabled="isSending"
              @click="retryLastMessage"
            >
              重試
            </button>
          </div>
        </div>
      </div>

      <footer class="chat-widget-composer">
        <div v-if="activeProject" class="chat-widget-context-row">
          <button
            type="button"
            class="chat-context-pill"
            :class="{ 'is-active': includeProjectContext }"
            :aria-pressed="includeProjectContext"
            @click="includeProjectContext = !includeProjectContext"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              <line v-if="!includeProjectContext" x1="3" y1="3" x2="21" y2="21" />
            </svg>
            <span>{{ includeProjectContext ? `已連結專題：${activeProject.title}` : '未連結目前專題（點此開啟）' }}</span>
          </button>
        </div>

        <div v-if="pendingImage" class="chat-image-preview">
          <img
            :src="`data:${pendingImage.mimeType};base64,${pendingImage.data}`"
            :alt="pendingImage.name || '預覽圖片'"
          />
          <span class="chat-image-preview-name">{{ pendingImage.name || '已附加圖片' }}</span>
          <button
            type="button"
            class="chat-image-remove-btn"
            aria-label="移除圖片"
            @click="pendingImage = null"
          >
            ×
          </button>
        </div>

        <form class="chat-composer-box" @submit.prevent="sendMessage">
          <textarea
            ref="inputEl"
            v-model="draft"
            class="chat-composer-input"
            rows="1"
            maxlength="6000"
            placeholder="輸入你的訊息…（Enter 送出，Shift+Enter 換行）"
            :disabled="isSending"
            @input="autoResizeInput"
            @keydown.enter.exact.prevent="sendMessage"
          />
          <div class="chat-composer-toolbar">
            <span class="chat-composer-hint">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                <path d="M12 2 14.4 8.6 21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2Zm7 13 1 2.7 2.7 1-2.7 1L19 22.4l-1-2.7-2.7-1 2.7-1L19 15Z" />
              </svg>
              <span>MORU AI 助理</span>
            </span>
            <div class="chat-composer-controls">
              <input
                ref="fileInput"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                class="chat-file-input"
                @change="handleImageSelect"
              />
              <button
                type="button"
                class="chat-icon-btn"
                title="上傳圖片提問"
                aria-label="上傳圖片提問"
                :disabled="isSending"
                @click="fileInput?.click()"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2.5" />
                  <circle cx="8.5" cy="9.5" r="1.5" />
                  <path d="m21 15-4.5-4.5L7 20" />
                </svg>
              </button>
              <button
                type="submit"
                class="chat-send-btn"
                aria-label="送出訊息"
                :disabled="!canSend"
              >
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M22 2 11 13" />
                  <path d="m22 2-7 20-4-9-9-4 20-7Z" />
                </svg>
              </button>
            </div>
          </div>
        </form>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { api } from '../../api';
import { useProjectStore } from '../../stores/project';
import type { AiChatImage, AiChatMessage } from '../../types';
import { moruUrl as chatUrl } from '../../utils/moru';
import MoruMascot from './MoruMascot.vue';

interface PromptCard {
  id: string;
  title: string;
  subtitle: string;
  icon: 'bulb' | 'pen' | 'code' | 'project' | 'book';
  tone: 'lavender' | 'rose' | 'slate' | 'sage';
  prompt: string;
  autoSend?: boolean;
}

const STORAGE_KEY = 'teamflow_moru_chat_messages_v1';
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const projectStore = useProjectStore();
const chatName = 'MORU AI';
const hasOpened = ref(false);
const isOpen = ref(false);
const isSending = ref(false);
const draft = ref('');
const errorMessage = ref('');
const copiedMessageId = ref<string | null>(null);
const pendingImage = ref<AiChatImage | null>(null);
const includeProjectContext = ref(true);
const serverAvailable = ref<boolean | null>(null);
const serverModel = ref('');
const pokeGreeting = ref('');
const pokeIndex = ref(0);
const lastFailedPayload = ref<{
  messages: { role: 'user' | 'assistant'; text: string; image?: { mimeType: string; data: string } | null }[];
  projectId: string | null;
} | null>(null);

const launcher = ref<HTMLButtonElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const messagesContainer = ref<HTMLDivElement | null>(null);

let pokeTimer: ReturnType<typeof setTimeout> | null = null;
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const POKE_GREETINGS = [
  '嗨！有什麼想法想一起聊聊嗎？ ✨',
  '需要發想靈感或潤飾報告都可以找我喔！',
  '卡關了嗎？把題目或程式碼貼給我看看！',
  '今天也一起把專題進度穩穩推進吧 💪'
];

function loadSavedMessages(): AiChatMessage[] {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is AiChatMessage => Boolean(item && typeof item.id === 'string' && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string'))
      .slice(-24);
  } catch {
    return [];
  }
}

const messages = ref<AiChatMessage[]>(loadSavedMessages());

watch(messages, list => {
  try {
    // 儲存純文字歷史，避免 base64 圖片撐爆 sessionStorage
    const compact = list.slice(-24).map(item => ({
      id: item.id,
      role: item.role,
      text: item.text,
      createdAt: item.createdAt
    }));
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}, { deep: true });

const activeProject = computed(() => projectStore.activeProject);

const canSend = computed(() => !isSending.value && (draft.value.trim().length > 0 || Boolean(pendingImage.value)));

const statusLabel = computed(() => {
  if (serverAvailable.value === false) return '尚未就緒';
  if (serverAvailable.value === true) return '已就緒';
  return '連線中';
});

const statusClass = computed(() => {
  if (serverAvailable.value === false) return 'is-offline';
  if (serverAvailable.value === true) return 'is-ready';
  return 'is-loading';
});

const statusTooltip = computed(() => {
  if (serverAvailable.value === false) return '請確認伺服器環境變數設定';
  if (serverModel.value) return `MORU AI 已就緒（${serverModel.value}）`;
  return 'MORU AI 已就緒';
});

const promptCards = computed<PromptCard[]>(() => {
  const fourthCard: PromptCard = activeProject.value
    ? {
        id: 'project-review',
        title: '檢視專題進度',
        subtitle: '盤點目前分工與下一步建議',
        icon: 'project',
        tone: 'sage',
        prompt: `請幫我根據目前的「${activeProject.value.title}」專題進度與任務狀況，整理重點提醒與接下來最優先的三個行動建議。`,
        autoSend: true
      }
    : {
        id: 'explore',
        title: '探索新知',
        subtitle: '把複雜的主題變簡單',
        icon: 'book',
        tone: 'sage',
        prompt: '請用淺顯易懂的方式，搭配一個生活例子，幫我解釋：'
      };

  return [
    {
      id: 'brainstorm',
      title: '激發靈感',
      subtitle: '為新點子找個有趣的起點',
      icon: 'bulb',
      tone: 'lavender',
      prompt: '我們正在做小組專題，請幫我發想 3 個有創意又容易展示的亮點方向：'
    },
    {
      id: 'polish',
      title: '潤飾文字',
      subtitle: '把想說的話寫得更清楚',
      icon: 'pen',
      tone: 'rose',
      prompt: '請幫我把以下專題報告段落潤飾得更有條理、適合簡報呈現：\n'
    },
    {
      id: 'coding',
      title: '協助寫程式',
      subtitle: '解釋程式碼或一起除錯',
      icon: 'code',
      tone: 'slate',
      prompt: '請幫我檢查這段程式碼有沒有問題，並說明如何改進：\n'
    },
    fourthCard
  ];
});

async function checkStatus() {
  try {
    const status = await api.aiChatStatus();
    serverAvailable.value = status.available;
    serverModel.value = status.model || '';
  } catch {
    if (serverAvailable.value === null) serverAvailable.value = true;
  }
}

async function toggleChat() {
  if (isOpen.value) {
    closeChat();
    return;
  }

  hasOpened.value = true;
  isOpen.value = true;
  if (serverAvailable.value === null) void checkStatus();
  await nextTick();
  scrollToBottom();
  inputEl.value?.focus({ preventScroll: true });
}

function closeChat() {
  if (!isOpen.value) return;
  isOpen.value = false;
  launcher.value?.focus({ preventScroll: true });
}

function startNewChat() {
  if (isSending.value) return;
  messages.value = [];
  errorMessage.value = '';
  lastFailedPayload.value = null;
  pendingImage.value = null;
  void nextTick(() => inputEl.value?.focus({ preventScroll: true }));
}

function handleMascotPoke() {
  pokeGreeting.value = POKE_GREETINGS[pokeIndex.value % POKE_GREETINGS.length];
  pokeIndex.value += 1;
  if (pokeTimer) clearTimeout(pokeTimer);
  pokeTimer = setTimeout(() => {
    pokeGreeting.value = '';
  }, 2600);
}

async function applyPromptCard(card: PromptCard) {
  if (isSending.value) return;
  draft.value = card.prompt;
  await nextTick();
  autoResizeInput();
  if (card.autoSend) {
    void sendMessage();
  } else {
    inputEl.value?.focus();
    const len = draft.value.length;
    inputEl.value?.setSelectionRange(len, len);
  }
}

function autoResizeInput() {
  const el = inputEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
}

function scrollToBottom() {
  const el = messagesContainer.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
}

function handleImageSelect(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = '';
  if (!file) return;

  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    errorMessage.value = '僅支援 PNG、JPG、WEBP 或 GIF 圖片格式。';
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    errorMessage.value = '圖片檔案請小於 3 MB。';
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const result = typeof reader.result === 'string' ? reader.result : '';
    const base64 = result.replace(/^data:[^;]+;base64,/, '');
    if (!base64) return;
    errorMessage.value = '';
    pendingImage.value = {
      mimeType: file.type,
      data: base64,
      name: file.name
    };
  };
  reader.readAsDataURL(file);
}

async function sendMessage() {
  const text = draft.value.trim();
  const image = pendingImage.value;
  if (isSending.value || (!text && !image)) return;

  errorMessage.value = '';
  lastFailedPayload.value = null;

  const userMsg: AiChatMessage = {
    id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'user',
    text: text || '請幫我看看這張圖片。',
    image: image || null,
    createdAt: new Date().toISOString()
  };

  messages.value.push(userMsg);
  draft.value = '';
  pendingImage.value = null;
  await nextTick();
  autoResizeInput();
  scrollToBottom();

  const payloadMessages = messages.value.slice(-16).map((item, idx, arr) => ({
    role: item.role,
    text: item.text,
    image: idx === arr.length - 1 && item.image ? { mimeType: item.image.mimeType, data: item.image.data } : null
  }));
  const projectId = includeProjectContext.value && activeProject.value ? activeProject.value.id : null;

  await executeChatRequest({ messages: payloadMessages, projectId });
}

async function retryLastMessage() {
  if (!lastFailedPayload.value || isSending.value) return;
  errorMessage.value = '';
  await executeChatRequest(lastFailedPayload.value);
}

async function executeChatRequest(payload: {
  messages: { role: 'user' | 'assistant'; text: string; image?: { mimeType: string; data: string } | null }[];
  projectId: string | null;
}) {
  isSending.value = true;
  await nextTick();
  scrollToBottom();

  try {
    const res = await api.aiChat(payload.messages, payload.projectId);
    serverAvailable.value = true;
    if (res.model) serverModel.value = res.model;
    messages.value.push({
      id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      role: 'assistant',
      text: res.reply,
      createdAt: new Date().toISOString()
    });
    lastFailedPayload.value = null;
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'MORU 暫時無法回覆，請稍後再試。';
    lastFailedPayload.value = payload;
  } finally {
    isSending.value = false;
    await nextTick();
    scrollToBottom();
    if (isOpen.value) inputEl.value?.focus({ preventScroll: true });
  }
}

async function copyMessage(msg: AiChatMessage) {
  try {
    await navigator.clipboard.writeText(msg.text);
    copiedMessageId.value = msg.id;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copiedMessageId.value = null;
    }, 1600);
  } catch {
    // Clipboard unavailable
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInline(escaped: string): string {
  return escaped
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function renderMarkdown(raw: string): string {
  const codeBlocks: string[] = [];
  const withPlaceholders = raw.replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${escapeHtml(String(code).replace(/\n$/, ''))}</code></pre>`);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  const lines = escapeHtml(withPlaceholders).split('\n');
  const htmlParts: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { htmlParts.push('</ul>'); inUl = false; }
    if (inOl) { htmlParts.push('</ol>'); inOl = false; }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const blockMatch = trimmed.match(/^\u0000CODEBLOCK_(\d+)\u0000$/);
    if (blockMatch) {
      closeLists();
      htmlParts.push(codeBlocks[Number(blockMatch[1])]);
      continue;
    }
    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) { htmlParts.push('</ol>'); inOl = false; }
      if (!inUl) { htmlParts.push('<ul>'); inUl = true; }
      htmlParts.push(`<li>${formatInline(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (inUl) { htmlParts.push('</ul>'); inUl = false; }
      if (!inOl) { htmlParts.push('<ol>'); inOl = true; }
      htmlParts.push(`<li>${formatInline(olMatch[1])}</li>`);
      continue;
    }
    closeLists();
    if (!trimmed) {
      htmlParts.push('<div class="chat-md-gap"></div>');
    } else if (/^#{1,3}\s+/.test(trimmed)) {
      htmlParts.push(`<p class="chat-md-heading">${formatInline(trimmed.replace(/^#{1,3}\s+/, ''))}</p>`);
    } else {
      htmlParts.push(`<p>${formatInline(line)}</p>`);
    }
  }
  closeLists();
  return htmlParts.join('');
}

onUnmounted(() => {
  if (pokeTimer) clearTimeout(pokeTimer);
  if (copyTimer) clearTimeout(copyTimer);
});
</script>
