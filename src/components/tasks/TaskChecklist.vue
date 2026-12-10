<template>
  <section class="task-detail-steps" aria-labelledby="task-detail-steps-heading">
    <header>
      <h4 id="task-detail-steps-heading">完成小步驟</h4>
      <span role="status">{{ steps.filter(step => step.done).length }} / {{ steps.length }}</span>
    </header>
    <ul v-if="steps.length">
      <li v-for="step in steps" :key="step.id">
        <label :class="{ 'is-complete': step.done }">
          <input type="checkbox" :checked="step.done" :disabled="saving || !!projectStore.observation"
            @change="toggleStep(step, $event)" />
          <span>{{ step.text }}</span>
        </label>
        <button v-if="!projectStore.observation" type="button" class="btn btn-icon btn-sm"
          :aria-label="`移除小步驟：${step.text}`" :disabled="saving" @click="save(steps.filter(item => item.id !== step.id))">
          <AppIcon name="close" />
        </button>
      </li>
    </ul>
    <form v-if="!projectStore.observation && steps.length < 3" class="task-detail-step-form" @submit.prevent="addStep">
      <input v-model="newStep" type="text" class="form-input" aria-label="新的小步驟" placeholder="新增小步驟" maxlength="120" required />
      <button type="submit" class="btn btn-secondary btn-sm" :disabled="saving || !newStep.trim()">新增</button>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useProjectStore } from '../../stores/project';
import type { ChecklistItem, Task } from '../../types';
import AppIcon from '../common/AppIcon.vue';

const props = defineProps<{ task: Task }>();
const projectStore = useProjectStore();
const steps = computed(() => props.task.checklist ?? []);
const newStep = ref('');
const saving = ref(false);

async function save(checklist: ChecklistItem[]) {
  if (saving.value || projectStore.observation) return false;
  saving.value = true;
  try {
    await projectStore.saveTask({ id: props.task.id, checklist, expectedChecklist: steps.value });
    return true;
  } catch {
    return false;
  } finally {
    saving.value = false;
  }
}

async function addStep() {
  const text = newStep.value.trim();
  if (!text || steps.value.length >= 3) return;
  if (await save([...steps.value, { id: crypto.randomUUID(), text, done: false }])) newStep.value = '';
}

function toggleStep(step: ChecklistItem, event: Event) {
  const { checked } = event.target as HTMLInputElement;
  void save(steps.value.map(item => item.id === step.id ? { ...item, done: checked } : item));
}
</script>
