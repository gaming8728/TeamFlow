<template>
  <details ref="menu" class="workspace-switcher" @keydown.esc.stop="close(true)" @focusout="closeOnBlur" @toggle="refreshTeams">
    <summary ref="trigger" class="btn btn-secondary btn-sm" :aria-label="`切換團隊，目前是${workspace.activeSchool?.name ?? '個人'}`">
      <AppIcon :name="workspace.activeSchool ? 'school' : 'person'" />
      <span class="workspace-switcher-label">{{ workspace.activeSchool?.name ?? '個人' }}</span>
      <AppIcon name="expand_more" />
    </summary>
    <div class="card workspace-switcher-panel" role="group" aria-label="切換團隊">
      <button v-for="school in workspace.schools" :key="school.id" type="button" class="workspace-option"
        :aria-pressed="workspace.activeSchoolId === school.id" @click="switchTo(school.id)">
        <AppIcon name="school" />
        <span>{{ school.name }} <small>{{ SCHOOL_ROLE_LABELS[school.role] }}</small></span>
        <AppIcon v-if="workspace.activeSchoolId === school.id" name="check" />
      </button>
      <button type="button" class="workspace-option" :aria-pressed="workspace.activeSchoolId === null"
        @click="switchTo(null)">
        <AppIcon name="person" /> <span>個人</span>
        <AppIcon v-if="workspace.activeSchoolId === null" name="check" />
      </button>
      <button v-if="workspace.error" type="button" class="workspace-option" @click="workspace.refresh()">重新載入學校</button>
    </div>
  </details>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useWorkspaceStore } from '../../stores/workspace';
import { useUiStore } from '../../stores/ui';
import { SCHOOL_ROLE_LABELS } from '../../types';
import AppIcon from '../common/AppIcon.vue';

const router = useRouter();
const workspace = useWorkspaceStore();
const ui = useUiStore();
const menu = ref<HTMLDetailsElement | null>(null);
const trigger = ref<HTMLElement | null>(null);

function close(returnFocus = false) {
  if (menu.value) menu.value.open = false;
  if (returnFocus) trigger.value?.focus();
}

function closeOnBlur(event: FocusEvent) {
  if (!(event.relatedTarget instanceof Node) || !menu.value?.contains(event.relatedTarget)) close();
}

function refreshTeams() {
  if (menu.value?.open) void workspace.refresh();
}

function switchTo(schoolId: string | null) {
  close(true);
  if (schoolId === workspace.activeSchoolId || !workspace.select(schoolId)) return;
  ui.projectSearch = '';
  ui.taskSearch = '';
  void router.push({ name: 'Projects' });
}
</script>
