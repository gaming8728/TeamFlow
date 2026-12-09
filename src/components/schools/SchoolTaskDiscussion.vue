<template>
  <section class="school-task-discussion" :aria-labelledby="headingId">
    <div class="school-heading">
      <h4 :id="headingId"><AppIcon name="chat_bubble_outline" /> 任務留言</h4>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading || posting" @click="loadComments">
        更新留言
      </button>
    </div>
    <p v-if="loading" role="status">載入留言中…</p>
    <p v-if="loadError" role="alert">{{ loadError }}</p>
    <p v-if="comments && !comments.length">此任務目前沒有留言。</p>
    <ul v-if="comments?.length" class="school-note-list">
      <li v-for="comment in comments" :key="comment.id">
        <div class="school-note-byline">
          <div>
            <strong>{{ comment.authorName || '成員' }}</strong>
            <span v-if="comment.authorRole === 'teacher'" class="badge badge-sage">老師</span>
          </div>
          <time :datetime="comment.date">{{ formatDateTime(comment.date) }}</time>
        </div>
        <p v-if="comment.text" class="school-project-text">{{ comment.text }}</p>
        <p v-if="comment.attachmentName" class="school-project-text">附件：{{ comment.attachmentName }}</p>
      </li>
    </ul>
    <form v-if="comments" class="school-note-form" @submit.prevent="postComment">
      <label class="form-label" :for="inputId">寫任務留言</label>
      <textarea :id="inputId" v-model.trim="draft" class="form-input" maxlength="2000"
        rows="3" placeholder="寫下給這項任務的回饋…" :disabled="posting" required></textarea>
      <button type="submit" class="btn btn-primary btn-sm" :disabled="!draft || posting || loading">
        {{ posting ? '發佈中…' : '發佈留言' }}
      </button>
    </form>
    <p v-if="postError" role="alert">{{ postError }}</p>
    <p v-if="published" role="status">留言已發佈。</p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId } from 'vue';
import { api } from '../../api';
import { formatDateTime, type TaskDiscussionComment } from '../../types';
import AppIcon from '../common/AppIcon.vue';

const props = defineProps<{ taskId: string }>();
const headingId = useId();
const inputId = useId();
const controller = new AbortController();
const comments = ref<TaskDiscussionComment[] | null>(null);
const draft = ref('');
const loading = ref(false);
const posting = ref(false);
const published = ref(false);
const loadError = ref('');
const postError = ref('');

async function loadComments() {
  if (loading.value || posting.value) return;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.getTaskDiscussion(props.taskId, controller.signal);
    if (!controller.signal.aborted) comments.value = result.comments.reverse();
  } catch (failure) {
    if (!controller.signal.aborted) loadError.value = failure instanceof Error ? failure.message : '無法載入任務留言。';
  } finally {
    loading.value = false;
  }
}

async function postComment() {
  if (!comments.value || !draft.value || posting.value || loading.value) return;
  posting.value = true;
  postError.value = '';
  published.value = false;
  try {
    const result = await api.addTaskComment(props.taskId, { text: draft.value }, controller.signal);
    if (controller.signal.aborted) return;
    comments.value.unshift(result.comment);
    draft.value = '';
    published.value = true;
  } catch (failure) {
    if (!controller.signal.aborted) postError.value = failure instanceof Error ? failure.message : '無法發佈留言。';
  } finally {
    posting.value = false;
  }
}

onMounted(loadComments);
onUnmounted(() => controller.abort());
</script>
