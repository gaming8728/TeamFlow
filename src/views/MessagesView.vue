<template>
  <div class="view-container dm-view">
    <div class="dm-panel card" :class="{ 'dm-panel--thread': !!selected }">
      <aside class="dm-sidebar" aria-labelledby="dm-title">
        <header class="dm-sidebar-heading"><h1 id="dm-title">聊天</h1></header>
        <div class="dm-contact-search">
          <input v-model.trim="search" type="search" class="form-input" placeholder="搜尋組員或專題" aria-label="搜尋組員或專題" />
        </div>
        <p v-if="loadingContacts" class="notif-empty" role="status">載入組員中…</p>
        <div v-else-if="contactError" class="notif-empty">
          <p role="alert">{{ contactError }}</p>
          <button class="btn btn-secondary btn-sm" type="button" @click="loadContacts">重試</button>
        </div>
        <p v-else-if="!filteredContacts.length" class="notif-empty">
          {{ search ? '找不到符合的組員或專題。' : '加入專題後，就能和同組組員私訊。' }}
        </p>
        <ul v-else class="dm-contacts">
          <li v-for="contact in filteredContacts" :key="contact.projectId + ':' + contact.userId">
            <button type="button" class="dm-contact" :aria-current="sameContact(contact, selected) ? 'true' : undefined"
              :disabled="sending" @click="selectContact(contact)">
              <UserAvatar :name="contact.name" :avatar-url="contact.avatar" :avatar-color="contact.avatarColor" />
              <span class="dm-contact-label">
                <strong>{{ contact.name }}</strong>
                <small>{{ contact.projectTitle }}</small>
                <span v-if="contact.latestText" class="dm-preview">{{ contact.latestText }}</span>
              </span>
              <span class="dm-contact-meta">
                <time v-if="contact.latestAt" :datetime="contact.latestAt">{{ formatDateTime(contact.latestAt) }}</time>
                <span v-if="unreadFor(contact)" class="badge badge-sage" :aria-label="unreadFor(contact) + ' 則未讀'">{{ unreadFor(contact) }}</span>
              </span>
            </button>
          </li>
        </ul>
      </aside>
      <section v-if="selected" class="dm-thread" aria-label="組員私訊">
        <div class="dm-thread-header">
          <button type="button" class="btn btn-icon btn-sm dm-back" aria-label="返回組員清單" :disabled="sending" @click="backToContacts">
            <AppIcon name="arrow_back" />
          </button>
          <UserAvatar :name="selected.name" :avatar-url="selected.avatar" :avatar-color="selected.avatarColor" />
          <span class="dm-contact-label"><strong>{{ selected.name }}</strong><small>{{ selected.projectTitle }}</small></span>
        </div>
        <div ref="history" class="dm-history" role="region" aria-label="對話記錄" tabindex="0">
          <div v-if="threadError" class="dm-thread-error">
            <p role="alert">{{ threadError }}</p>
            <button type="button" class="btn btn-secondary btn-sm" @click="loadLatest">重試</button>
          </div>
          <button v-if="nextBefore !== null" type="button" class="btn btn-secondary btn-sm dm-older"
            :disabled="loadingOlder" @click="loadOlder">{{ loadingOlder ? '載入中…' : '載入較早的訊息' }}</button>
          <p v-if="!threadReady && !threadError" class="notif-empty" role="status">載入對話中…</p>
          <p v-else-if="threadReady && !messages.length" class="notif-empty">還沒有私訊，打個招呼吧。</p>
          <ol v-if="messages.length" class="dm-messages" aria-live="polite" aria-relevant="additions">
            <li v-for="(message, index) in messages" :key="message.id" class="dm-message-row"
              :class="{ 'dm-message-row--mine': message.senderId === authStore.currentUser?.id }">
              <span v-if="index === 0 || dateLabel(message.createdAt) !== dateLabel(messages[index - 1].createdAt)"
                class="dm-day">{{ dateLabel(message.createdAt) }}</span>
              <div class="dm-message">
                <p>{{ message.text }}</p>
                <small>{{ message.senderId === authStore.currentUser?.id ? '你' : selected.name }} · {{ timeLabel(message.createdAt) }}</small>
              </div>
            </li>
          </ol>
        </div>
        <form class="dm-composer" @submit.prevent="send">
          <p v-if="sendError" class="dm-thread-error" role="alert">{{ sendError }}</p>
          <textarea ref="composer" v-model="draft" class="form-textarea" rows="2" maxlength="2000"
            placeholder="輸入私訊…" aria-label="私訊內容" :disabled="!threadReady || !!threadError || sending" />
          <button type="submit" class="btn btn-primary btn-sm" :disabled="!threadReady || !!threadError || sending || !draft.trim()">
            <AppIcon name="send" /> {{ sending ? '傳送中…' : '傳送' }}
          </button>
        </form>
      </section>
      <div v-else class="dm-thread-empty">
        <AppIcon name="chat_bubble_outline" />
        <p>{{ contacts.length ? '選擇一位組員開始聊天' : '對話會顯示在這裡' }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from '../api';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { formatDateTime, type DirectMessage, type DirectMessageContact } from '../types';
import AppIcon from '../components/common/AppIcon.vue';
import UserAvatar from '../components/common/UserAvatar.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const contacts = ref<DirectMessageContact[]>([]);
const selected = ref<DirectMessageContact>();
const search = ref('');
const messages = ref<DirectMessage[]>([]);
const nextBefore = ref<number | null>(null);
const draft = ref('');
const history = ref<HTMLElement | null>(null);
const composer = ref<HTMLTextAreaElement | null>(null);
const contactError = ref('');
const threadError = ref('');
const sendError = ref('');
const loadingContacts = ref(false);
const loadingOlder = ref(false);
const threadReady = ref(false);
const sending = ref(false);
const lifetime = new AbortController();
let threadController: AbortController | undefined;
let loadingLatest = false;
let readThrough = 0;
let interval: number;

const dates = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', dateStyle: 'medium' });
const times = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });
const dateLabel = (value: string) => dates.format(new Date(value));
const timeLabel = (value: string) => times.format(new Date(value));

function sameContact(a: DirectMessageContact, b?: DirectMessageContact) {
  return !!b && a.projectId === b.projectId && a.userId === b.userId;
}

function matches(contact: DirectMessageContact, notification: (typeof projectStore.notifications)[number]) {
  return !!notification.directMessageId && notification.projectId === contact.projectId
    && notification.senderId === contact.userId;
}

function unreadFor(contact: DirectMessageContact) {
  return projectStore.notifications.filter(notification => !notification.isRead && matches(contact, notification)).length;
}

const filteredContacts = computed(() => {
  const query = search.value.toLocaleLowerCase();
  return contacts.value.filter(contact => [contact.name, contact.projectTitle].some(text => text.toLocaleLowerCase().includes(query)))
    .sort((a, b) => Number(unreadFor(b) > 0) - Number(unreadFor(a) > 0));
});

async function loadContacts() {
  if (loadingContacts.value) return;
  loadingContacts.value = true;
  contactError.value = '';
  try {
    const response = await api.listDirectMessageContacts(lifetime.signal);
    if (!lifetime.signal.aborted) contacts.value = response.contacts;
  } catch (error) {
    if (!lifetime.signal.aborted) contactError.value = error instanceof Error ? error.message : '無法載入組員。';
  } finally {
    loadingContacts.value = false;
  }
}

function selectContact(contact: DirectMessageContact) {
  if (sending.value || sameContact(contact, selected.value)) return;
  threadController?.abort();
  threadController = new AbortController();
  selected.value = contact;
  messages.value = [];
  draft.value = '';
  threadError.value = '';
  sendError.value = '';
  nextBefore.value = null;
  readThrough = 0;
  threadReady.value = loadingOlder.value = loadingLatest = false;
  void loadLatest();
}

function backToContacts() {
  threadController?.abort();
  selected.value = undefined;
  void loadContacts();
}

function mergeMessages(incoming: DirectMessage[]) {
  const merged = new Map(messages.value.map(message => [message.id, message]));
  incoming.forEach(message => merged.set(message.id, message));
  messages.value = [...merged.values()].sort((a, b) => a.id - b.id);
}

async function scrollToEnd(signal: AbortSignal) {
  await nextTick();
  if (!signal.aborted && history.value) history.value.scrollTop = history.value.scrollHeight;
}

async function loadLatest() {
  const contact = selected.value;
  const signal = threadController?.signal;
  if (!contact || !signal || document.hidden || loadingLatest) return;
  loadingLatest = true;
  try {
    const result = await api.listDirectMessages(contact, signal);
    if (signal.aborted) return;
    const firstLoad = !threadReady.value;
    const viewport = history.value;
    const atEnd = !viewport || viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 48;
    if (firstLoad) nextBefore.value = result.nextBefore;
    mergeMessages(result.messages);
    threadReady.value = true;
    threadError.value = '';
    if (firstLoad || atEnd) await scrollToEnd(signal);

    const through = result.messages.findLast(message => message.senderId === contact.userId)?.id ?? 0;
    if (!signal.aborted && !document.hidden && through > readThrough) {
      await api.markDirectMessagesRead(contact, through, signal);
      if (signal.aborted) return;
      readThrough = through;
      for (const notification of projectStore.notifications) {
        const id = notification.directMessageId;
        if (id && id <= through && matches(contact, notification)) notification.isRead = true;
      }
      api.invalidateGet('/api/notifications');
    }
  } catch (error) {
    if (!signal.aborted) threadError.value = error instanceof Error ? error.message : '無法載入對話。';
  } finally {
    if (!signal.aborted) loadingLatest = false;
  }
}

async function loadOlder() {
  const contact = selected.value;
  const signal = threadController?.signal;
  if (!contact || !signal || nextBefore.value === null || loadingOlder.value) return;
  loadingOlder.value = true;
  try {
    const result = await api.listDirectMessages(contact, signal, nextBefore.value);
    if (signal.aborted) return;
    const viewport = history.value;
    const height = viewport?.scrollHeight ?? 0;
    mergeMessages(result.messages);
    nextBefore.value = result.nextBefore;
    threadError.value = '';
    await nextTick();
    if (!signal.aborted && viewport) viewport.scrollTop += viewport.scrollHeight - height;
  } catch (error) {
    if (!signal.aborted) threadError.value = error instanceof Error ? error.message : '無法載入較早的私訊。';
  } finally {
    if (!signal.aborted) loadingOlder.value = false;
  }
}

async function send() {
  const contact = selected.value;
  const signal = threadController?.signal;
  const text = draft.value.trim();
  if (!contact || !signal || !text || sending.value || !threadReady.value || threadError.value) return;
  sending.value = true;
  sendError.value = '';
  try {
    const response = await api.sendDirectMessage(contact, text, signal);
    if (signal.aborted) return;
    mergeMessages([response.message]);
    void loadContacts();
    draft.value = '';
    await scrollToEnd(signal);
  } catch (error) {
    if (!signal.aborted) sendError.value = error instanceof Error ? error.message : '無法傳送私訊。';
  } finally {
    if (!signal.aborted) {
      sending.value = false;
      await nextTick();
      if (!signal.aborted) composer.value?.focus();
    }
  }
}

watch(() => {
  return projectStore.notifications.find(notification => notification.directMessageId)?.id;
}, () => {
  void loadContacts();
  void loadLatest();
});

onMounted(() => {
  void loadContacts();
  interval = window.setInterval(loadLatest, 15_000);
  document.addEventListener('visibilitychange', loadLatest);
});

onUnmounted(() => {
  lifetime.abort();
  threadController?.abort();
  window.clearInterval(interval);
  document.removeEventListener('visibilitychange', loadLatest);
});
</script>
