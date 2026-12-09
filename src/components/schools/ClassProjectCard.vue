<template>
  <article class="class-project-card">
    <div class="class-project-card-top">
      <span class="class-icon"><AppIcon name="folder_open" /></span>
      <span class="badge" :class="status === 'archived' ? 'badge-slate' : 'badge-sage'">
        {{ status === 'archived' ? '已封存' : status === 'completed' ? '已結案' : '進行中' }}
      </span>
    </div>
    <div class="class-project-card-copy">
      <h3>{{ title }}</h3>
      <p v-if="description">{{ description }}</p>
      <p v-if="members.length" class="class-meta"><AppIcon name="group" /> <span>{{ members.map(member => member.name).join('、') }}</span></p>
      <p v-if="dueDate" class="class-meta">{{ dueDate }} 截止</p>
      <div v-if="overdue || blocked" class="class-project-alerts">
        <span v-if="overdue" class="badge badge-rose">{{ overdue }} 項逾期</span>
        <span v-if="blocked" class="badge badge-amber">{{ blocked }} 項需協助</span>
      </div>
    </div>
    <div class="class-project-card-progress">
      <div class="class-project-progress-label">已完成 {{ completed }} / {{ total }} 項任務</div>
      <ProjectProgress :value="total ? Math.round(completed * 100 / total) : 0" />
    </div>
    <div class="class-project-card-actions"><slot /></div>
  </article>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import ProjectProgress from '../common/ProjectProgress.vue';

defineProps<{
  title: string;
  description?: string;
  status?: string | null;
  dueDate?: string;
  members: { name: string }[];
  completed: number;
  total: number;
  overdue?: number;
  blocked?: number;
}>();
</script>
