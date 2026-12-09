<template>
  <details ref="menu" class="workspace-switcher" @keydown.esc.stop="close(true)" @focusout="closeOnBlur" @toggle="refreshTeams">
    <summary ref="trigger" class="btn btn-secondary btn-sm" :title="workspace.activeClass?.name ?? '個人'"
      :aria-label="`切換團隊，目前是${workspace.activeClass?.name ?? '個人'}`">
      <AppIcon :name="workspace.activeClass ? 'group' : 'person'" />
      <span class="workspace-switcher-label">{{ workspace.activeClass?.name ?? '個人' }}</span>
      <AppIcon name="expand_less" class="workspace-switcher-chevron" />
    </summary>
    <div class="card workspace-switcher-panel" role="group" aria-label="切換團隊">
      <button v-for="team in workspace.classTeams" :key="team.id" type="button" class="workspace-option"
        :aria-pressed="workspace.activeClassId === team.id" @click="switchTo(team.id)">
        <AppIcon name="group" />
        <span>{{ team.name }} <small>{{ team.schoolName }} · {{ SCHOOL_ROLE_LABELS[team.role] }}</small></span>
        <AppIcon v-if="workspace.activeClassId === team.id" name="check" />
      </button>
      <button type="button" class="workspace-option" :aria-pressed="workspace.activeClassId === null"
        @click="switchTo(null)">
        <AppIcon name="person" /> <span>個人</span>
        <AppIcon v-if="workspace.activeClassId === null" name="check" />
      </button>
      <button v-if="workspace.error" type="button" class="workspace-option" @click="workspace.refresh()">重新載入班級</button>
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

function switchTo(classId: string | null) {
  close(true);
  if (classId === workspace.activeClassId || !workspace.select(classId)) return;
  ui.projectSearch = '';
  ui.taskSearch = '';
  void router.push({ name: 'Projects' });
}
</script>
