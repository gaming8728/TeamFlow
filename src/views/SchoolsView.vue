<template>
  <div class="view-container schools-view">
    <header class="overview-heading">
      <div>
        <h1>{{ school?.name ?? '學校' }}</h1>
        <p v-if="school">{{ SCHOOL_ROLE_LABELS[school.role] }} · 學校與班級</p>
      </div>
      <div class="school-inline-form">
        <div v-if="workspace.schools.length > 1" class="form-group">
          <label for="managed-school" class="form-label">查看學校</label>
          <FormDropdown>
            <select id="managed-school" v-model="managedSchoolId" class="form-select" :disabled="busy">
              <option v-for="item in workspace.schools" :key="item.id" :value="item.id">{{ item.name }}</option>
            </select>
          </FormDropdown>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="workspace.loading || busy" @click="refresh">
          更新學校
        </button>
      </div>
    </header>
    <p v-if="workspace.error" role="alert">{{ workspace.error }}</p>

    <p v-if="!school && !workspace.loading">尚未加入學校。請提供 TeamFlow 登入信箱給學校管理員。</p>
    <template v-if="school">
      <section v-if="school.role === 'admin'" :key="school.id" class="card school-card" aria-labelledby="school-admin-title">
        <h2 id="school-admin-title">學校管理</h2>
        <div class="school-admin-forms">
          <form class="school-manage-members" @submit.prevent="saveMember(school.id)">
            <div class="form-group">
              <label for="school-member-email" class="form-label">成員的 TeamFlow 信箱</label>
              <input id="school-member-email" v-model.trim="memberEmail" class="form-input" required type="email"
                maxlength="254" placeholder="輸入已註冊的信箱" />
            </div>
            <div class="form-group">
              <label for="school-member-role" class="form-label">學校身分</label>
              <FormDropdown>
                <select id="school-member-role" v-model="memberRole" class="form-select">
                  <option value="student">學生</option>
                  <option value="teacher">老師</option>
                </select>
              </FormDropdown>
            </div>
            <button type="submit" class="btn btn-primary" :disabled="busy">{{ editingMember ? '儲存身分' : '加入學校' }}</button>
            <button v-if="editingMember" type="button" class="btn btn-secondary" :disabled="busy" @click="resetMemberForm">取消</button>
          </form>
          <form class="school-inline-form" @submit.prevent="createClass(school.id)">
            <div class="form-group">
              <label for="school-class-name" class="form-label">新班級名稱</label>
              <input id="school-class-name" v-model.trim="className" class="form-input" required maxlength="100"
                placeholder="例如：二年甲班自然探究" />
            </div>
            <button type="submit" class="btn btn-secondary" :disabled="busy">建立班級</button>
          </form>
        </div>
        <details class="student-form-options">
          <summary>學校成員{{ members.length ? `（${members.length} 人）` : '' }}</summary>
          <div class="student-form-fields">
            <p v-if="memberError" role="alert">{{ memberError }}</p>
            <ul v-else class="school-member-list">
              <li v-for="member in members" :key="member.id">
                <div>
                  <strong>{{ member.name }}</strong>
                  <small>{{ member.email }}</small>
                </div>
                <span class="badge badge-sage">{{ SCHOOL_ROLE_LABELS[member.role] }}</span>
                <button v-if="member.role !== 'admin'" type="button" class="btn btn-secondary btn-sm"
                  :aria-label="`調整${member.name}的身分`" :disabled="busy" @click="editMember(member)">調整身分</button>
              </li>
            </ul>
          </div>
        </details>
      </section>

      <section class="school-class-section" aria-labelledby="school-classes-title">
        <p v-if="!school.classes.length" class="card school-card" id="school-classes-title">
          {{ school.role === 'teacher' ? '目前還沒有指派班級。' : school.role === 'student' ? '請老師將你加入班級。' : '目前還沒有班級。' }}
        </p>
        <div v-else class="school-class-layout">
          <div class="school-class-menu">
            <h2 id="school-classes-title">{{ school.role === 'teacher' ? '負責的班級' : '班級' }}</h2>
            <ul class="school-class-list" aria-label="選擇班級">
              <li v-for="item in school.classes" :key="item.id">
                <button type="button" :aria-pressed="classroom?.id === item.id" :disabled="busy" @click="selectedClassId = item.id">
                  <AppIcon name="groups" /> <span>{{ item.name }}</span> <AppIcon name="chevron_right" class="school-class-chevron" />
                </button>
              </li>
            </ul>
          </div>
          <div v-if="classroom" class="school-class-detail">
            <header class="school-class-banner">
              <span class="class-icon class-icon-large"><AppIcon name="groups" /></span>
              <div>
                <h2>{{ classroom.name }}</h2>
                <p>{{ school.name }}</p>
              </div>
              <button v-if="school.role === 'admin'" type="button" class="btn btn-secondary btn-sm school-delete-class"
                :disabled="busy" @click="deleteClass(classroom.id, classroom.name)">刪除班級</button>
            </header>
            <template v-if="school.role === 'student'">
              <div class="school-heading">
                <h3>我的小組專題</h3>
                <button type="button" class="btn btn-primary"
                  @click="uiStore.openModal('modal-project-create', { classId: classroom.id })">
                  <AppIcon name="add" /> 建立班級專題
                </button>
              </div>
              <div v-if="classProjects.length" class="school-project-list">
                <ClassProjectCard v-for="project in classProjects" :key="project.id" :title="project.title"
                  :description="project.description || project.goal" :status="project.status" :due-date="project.dueDate"
                  :members="project.members" :completed="project.completedTaskCount ?? project.tasks.filter(task => task.status === 'done').length"
                  :total="project.taskCount ?? project.tasks.length">
                  <button type="button" class="btn btn-primary btn-sm" @click="openProject(project.id)">
                    開啟專題 <AppIcon name="chevron_right" />
                  </button>
                </ClassProjectCard>
              </div>
              <div v-else-if="projectStore.isLoading" class="class-empty" role="status">載入小組專題中…</div>
              <div v-else class="class-empty">
                <span class="class-icon"><AppIcon name="folder_open" /></span>
                <strong>還沒有小組專題</strong>
                <p>若組長已建立專題，可在「我的專題」輸入邀請碼加入。</p>
              </div>
            </template>
            <template v-else>
              <section v-if="school.role === 'admin'" class="school-teacher-assignments" aria-label="負責老師">
                <h4>負責老師</h4>
                <p v-if="!teachers.length && !memberError">尚無可指派的老師。</p>
                <label v-for="teacher in teachers" :key="teacher.id" class="school-assignment">
                  <input type="checkbox" :checked="classroom.teacherIds.includes(teacher.id)" :disabled="busy"
                    @change="assignTeacher(classroom.id, teacher.id, $event)" />
                  {{ teacher.name }}
                </label>
              </section>
              <ClassObservationPanel v-if="classroom.canObserve" :key="classroom.id" :class-id="classroom.id" />
              <p v-else>指派給你的班級會顯示學生名單、小組分工與進度。</p>
            </template>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import FormDropdown from '../components/common/FormDropdown.vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import AppIcon from '../components/common/AppIcon.vue';
import ClassObservationPanel from '../components/schools/ClassObservationPanel.vue';
import ClassProjectCard from '../components/schools/ClassProjectCard.vue';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { useWorkspaceStore } from '../stores/workspace';
import { SCHOOL_ROLE_LABELS, type SchoolMember } from '../types';

const uiStore = useUiStore();
const projectStore = useProjectStore();
const workspace = useWorkspaceStore();
const router = useRouter();
const route = useRoute();
const lifecycle = new AbortController();
onMounted(() => void workspace.refresh());
onUnmounted(() => lifecycle.abort());

const busy = ref(false);
const selectedSchoolId = ref('');
const selectedClassId = ref('');
const memberEmail = ref('');
const memberRole = ref<'teacher' | 'student'>('student');
const editingMember = ref(false);
const className = ref('');
const members = ref<SchoolMember[]>([]);
const memberError = ref('');
const refreshMembers = ref(0);

const school = computed(() => workspace.schools.find(item => item.id === selectedSchoolId.value)
  ?? workspace.schools.find(item => item.classes.some(item => item.id === route.query.class))
  ?? workspace.schools.find(item => item.id === workspace.activeClass?.schoolId)
  ?? workspace.schools[0]);
const managedSchoolId = computed({
  get: () => school.value?.id ?? '',
  set: (id: string) => { selectedSchoolId.value = id; }
});
const classroom = computed(() => school.value?.classes.find(item => item.id === selectedClassId.value)
  ?? school.value?.classes.find(item => item.id === route.query.class)
  ?? school.value?.classes.find(item => item.id === workspace.activeClassId)
  ?? school.value?.classes[0]);
const classProjects = computed(() => projectStore.projects.filter(project => project.classId === classroom.value?.id));
const teachers = computed(() => members.value.filter(member => member.role === 'teacher'));

watch(() => school.value?.id, () => {
  selectedClassId.value = '';
  className.value = '';
  resetMemberForm();
});

watch([() => school.value?.id, () => school.value?.role, refreshMembers], async ([id, role], _, onCleanup) => {
  members.value = [];
  memberError.value = '';
  if (!id || role !== 'admin') return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const result = await api.listSchoolMembers(id, controller.signal);
    if (!controller.signal.aborted) members.value = result.members;
  } catch (error) {
    if (!controller.signal.aborted) memberError.value = error instanceof Error ? error.message : '無法載入學校成員。';
  }
}, { immediate: true });

async function refresh() {
  await workspace.refresh();
  refreshMembers.value++;
}

async function submit(action: () => Promise<void>, success?: string) {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
    if (success && !lifecycle.signal.aborted) uiStore.showToast(success, 'success');
  } catch (error) {
    if (!lifecycle.signal.aborted) uiStore.showToast(error instanceof Error ? error.message : '操作失敗，請稍後重試。', 'danger');
  } finally {
    busy.value = false;
  }
}

function resetMemberForm() {
  memberEmail.value = '';
  memberRole.value = 'student';
  editingMember.value = false;
}

function editMember(member: SchoolMember) {
  if (member.role === 'admin') return;
  memberEmail.value = member.email;
  memberRole.value = member.role;
  editingMember.value = true;
  void nextTick(() => document.getElementById('school-member-role')?.focus());
}

function saveMember(schoolId: string) {
  if (!memberEmail.value) return;
  return submit(async () => {
    await api.setSchoolMember(schoolId, memberEmail.value, memberRole.value);
    if (lifecycle.signal.aborted || school.value?.id !== schoolId) return;
    resetMemberForm();
    await refresh();
  }, '已儲存學校成員身分。');
}

function createClass(schoolId: string) {
  if (!className.value) return;
  return submit(async () => {
    const created = await api.createSchoolClass(schoolId, className.value);
    if (lifecycle.signal.aborted || school.value?.id !== schoolId) return;
    className.value = '';
    await workspace.refresh();
    selectedClassId.value = created.id;
  }, '已建立班級。');
}

function assignTeacher(classId: string, teacherId: string, event: Event) {
  const checkbox = event.currentTarget as HTMLInputElement;
  const assigned = checkbox.checked;
  checkbox.checked = !assigned;
  return submit(async () => {
    await api.setClassTeacher(classId, teacherId, assigned);
    await workspace.refresh();
  });
}

function deleteClass(classId: string, name: string) {
  if (!window.confirm(`確定要刪除「${name}」？此班級的學生名單與授課指派也會移除。`)) return;
  return submit(async () => {
    await api.deleteSchoolClass(classId);
    if (lifecycle.signal.aborted) return;
    selectedClassId.value = '';
    if (route.query.class === classId) {
      const { class: _, ...query } = route.query;
      await router.replace({ name: 'Schools', query });
    }
    await workspace.refresh();
  }, '已刪除班級。');
}

function openProject(id: string) {
  void projectStore.setActiveProject(id);
  void router.push({ name: 'Tasks' });
}
</script>
