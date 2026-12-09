<template>
  <div class="view-container schools-view">
    <header class="overview-heading">
      <div>
        <h1>學校</h1>
        <p>加入班級、和同學分組，或查看你負責的班級進度。</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading || busy" @click="refreshSchools">
        <AppIcon name="refresh" /> 更新學校
      </button>
    </header>

    <form class="card school-card school-inline-form" @submit.prevent="join">
      <div class="form-group">
        <label for="school-join-code" class="form-label">學校或班級邀請碼</label>
        <input id="school-join-code" v-model.trim="joinCode" class="form-input" required maxlength="64"
          autocomplete="off" spellcheck="false" placeholder="貼上收到的邀請碼" />
      </div>
      <button type="submit" class="btn btn-primary" :disabled="busy">接受邀請</button>
    </form>

    <p v-if="loading" role="status">載入學校中…</p>
    <div v-if="loadError" class="school-inline-form">
      <p role="alert">{{ loadError }}</p>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="loadSchools()">重試</button>
    </div>
    <p v-if="!loading && !loadError && !memberships.length">尚未加入學校。請向老師索取邀請碼。</p>

    <template v-if="school">
      <section class="card school-card" aria-labelledby="school-context-title">
        <div class="school-heading">
          <div>
            <h2 id="school-context-title">{{ school.name }}</h2>
            <span class="badge badge-sage">{{ SCHOOL_ROLE_LABELS[school.role] }}</span>
          </div>
          <div v-if="memberships.length > 1" class="form-group">
            <label for="school-selector" class="form-label">切換學校</label>
            <select id="school-selector" v-model="selectedSchoolId" class="form-select" :disabled="busy" @change="resetSelection">
              <option v-for="item in memberships" :key="item.id" :value="item.id">{{ item.name }}</option>
            </select>
          </div>
        </div>

        <div v-if="school.role === 'admin'" class="school-admin-forms">
          <form class="school-inline-form" @submit.prevent="inviteTeacher(school.id)">
            <div class="form-group">
              <label for="teacher-invite-email" class="form-label">老師電子信箱</label>
              <input id="teacher-invite-email" v-model.trim="teacherEmail" class="form-input" required type="email"
                maxlength="254" placeholder="輸入老師的登入信箱" />
            </div>
            <button type="submit" class="btn btn-secondary" :disabled="busy">產生老師邀請</button>
          </form>
          <form class="school-inline-form" @submit.prevent="createClass(school.id)">
            <div class="form-group">
              <label for="school-class-name" class="form-label">新班級名稱</label>
              <input id="school-class-name" v-model.trim="className" class="form-input" required maxlength="100"
                placeholder="例如：二年甲班自然探究" />
            </div>
            <button type="submit" class="btn btn-primary" :disabled="busy">建立班級</button>
          </form>
        </div>

        <div v-if="staffInvite" class="school-invite-result">
          <label for="new-teacher-code" class="form-label">老師邀請碼</label>
          <div class="school-inline-form">
            <input id="new-teacher-code" class="form-input" readonly :value="staffInvite.code" @focus="selectCode" />
            <button type="button" class="btn btn-secondary" @click="copyCode(staffInvite.code)">複製</button>
          </div>
          <p>請私下交給受邀的老師。有效期限 {{ formatExpiry(staffInvite.expiresAt) }}，接受一次後失效。</p>
        </div>
      </section>

      <section class="card school-card" aria-labelledby="school-classes-title">
        <h2 id="school-classes-title">{{ school.role === 'teacher' ? '負責的班級' : '班級' }}</h2>
        <p v-if="!school.classes.length">{{ school.role === 'teacher' ? '目前還沒有指派班級。' : '目前還沒有班級。' }}</p>
        <div v-else class="school-class-layout">
          <ul class="school-class-list" aria-label="選擇班級">
            <li v-for="item in school.classes" :key="item.id">
              <button type="button" class="btn btn-secondary" :aria-pressed="classroom?.id === item.id"
                :disabled="busy" @click="selectClass(item.id)">{{ item.name }}</button>
            </li>
          </ul>
          <div v-if="classroom" class="school-class-detail">
            <h3>{{ classroom.name }}</h3>
            <template v-if="school.role === 'student'">
              <div class="school-heading">
                <h4>我的小組專題</h4>
                <button type="button" class="btn btn-primary btn-sm"
                  @click="uiStore.openModal('modal-project-create', { classId: classroom.id })">
                  <AppIcon name="add" /> 建立班級專題
                </button>
              </div>
              <ul v-if="classProjects.length" class="school-project-list">
                <li v-for="project in classProjects" :key="project.id">
                  <button type="button" class="text-action" @click="openProject(project.id)">{{ project.title }}</button>
                </li>
              </ul>
              <p v-else>已有組長建立專題？請到「我的專題」輸入組長的邀請碼。</p>
            </template>
            <template v-else>
              <section v-if="school.role === 'admin'" class="school-teacher-assignments" aria-label="負責老師">
                <h4>負責老師</h4>
                <label v-for="teacher in school.teachers" :key="teacher.id" class="school-assignment">
                  <input type="checkbox" :checked="classroom.teacherIds.includes(teacher.id)" :disabled="busy"
                    @change="assignTeacher(classroom.id, teacher.id, $event)" />
                  {{ teacher.name }}
                </label>
              </section>
              <p v-if="!classroom.canObserve">指派給你的班級會顯示小組分工與進度。</p>
              <template v-else>
                <div class="school-heading">
                  <div>
                    <h4>邀請學生</h4>
                    <p>{{ classroom.hasStudentInvite ? '更新後，舊邀請碼會失效。已加入的學生可繼續使用。' : '產生邀請碼後，交給這個班級的學生。' }}</p>
                  </div>
                  <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="generateStudentInvite(classroom.id)">
                    {{ classroom.hasStudentInvite ? '更新學生邀請碼' : '產生學生邀請碼' }}
                  </button>
                </div>
                <div v-if="studentInvites[classroom.id]" class="school-invite-result">
                  <label for="new-student-code" class="form-label">學生邀請碼</label>
                  <div class="school-inline-form">
                    <input id="new-student-code" class="form-input" readonly :value="studentInvites[classroom.id]" @focus="selectCode" />
                    <button type="button" class="btn btn-secondary" @click="copyCode(studentInvites[classroom.id])">複製</button>
                  </div>
                </div>
                <ClassObservationPanel :key="classroom.id" :class-id="classroom.id" />
              </template>
            </template>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import AppIcon from '../components/common/AppIcon.vue';
import ClassObservationPanel from '../components/schools/ClassObservationPanel.vue';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { SCHOOL_ROLE_LABELS, type SchoolMembership } from '../types';

const uiStore = useUiStore();
const projectStore = useProjectStore();
const router = useRouter();
const controller = new AbortController();
const memberships = ref<SchoolMembership[]>([]);
const loading = ref(true);
const loadError = ref('');
const busy = ref(false);
const selectedSchoolId = ref('');
const selectedClassId = ref('');
const joinCode = ref('');
const teacherEmail = ref('');
const className = ref('');
const staffInvite = ref<{ code: string; expiresAt: string } | null>(null);
const studentInvites = ref<Record<string, string>>({});

const school = computed(() => memberships.value.find(item => item.id === selectedSchoolId.value));
const classroom = computed(() => school.value?.classes.find(item => item.id === selectedClassId.value) ?? school.value?.classes[0]);
const classProjects = computed(() => projectStore.projects.filter(project => project.classId === classroom.value?.id));

async function loadSchools(schoolId = selectedSchoolId.value, classId = selectedClassId.value) {
  loading.value = true;
  loadError.value = '';
  try {
    const { schools } = await api.listSchools(controller.signal);
    if (controller.signal.aborted) return;
    memberships.value = schools;
    selectedSchoolId.value = schools.find(item => item.id === schoolId)?.id ?? schools[0]?.id ?? '';
    selectedClassId.value = classId;
  } catch {
    if (controller.signal.aborted) return;
    memberships.value = [];
    loadError.value = '暫時無法載入學校，請重試。';
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadSchools());
onUnmounted(() => controller.abort());

function resetSelection() {
  selectedClassId.value = '';
  staffInvite.value = null;
  studentInvites.value = {};
  teacherEmail.value = '';
  className.value = '';
}

function refreshSchools() {
  studentInvites.value = {};
  return loadSchools();
}

function selectClass(id: string) {
  selectedClassId.value = id;
}

async function submit(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
  } catch (error) {
    if (!controller.signal.aborted) uiStore.showToast(error instanceof Error ? error.message : '操作失敗，請稍後重試。', 'danger');
  } finally {
    busy.value = false;
  }
}

function join() {
  if (!joinCode.value) return;
  return submit(async () => {
    const { schoolId, classId, role } = await api.joinSchool(joinCode.value);
    if (controller.signal.aborted) return;
    joinCode.value = '';
    resetSelection();
    await loadSchools(schoolId, classId ?? '');
    if (!controller.signal.aborted) uiStore.showToast(role === 'student' ? '已加入班級。' : '已取得學校的老師身分。', 'success');
  });
}

function inviteTeacher(schoolId: string) {
  if (!teacherEmail.value) return;
  return submit(async () => {
    staffInvite.value = null;
    staffInvite.value = await api.inviteSchoolTeacher(schoolId, teacherEmail.value);
    teacherEmail.value = '';
  });
}

function createClass(schoolId: string) {
  if (!className.value) return;
  return submit(async () => {
    const created = await api.createSchoolClass(schoolId, className.value);
    className.value = '';
    await loadSchools(schoolId, created.id);
  });
}

async function assignTeacher(classId: string, teacherId: string, event: Event) {
  const checkbox = event.currentTarget as HTMLInputElement;
  const assigned = checkbox.checked;
  checkbox.checked = !assigned;
  await submit(async () => {
    await api.setClassTeacher(classId, teacherId, assigned);
    await loadSchools(selectedSchoolId.value, classId);
  });
}

function generateStudentInvite(classId: string) {
  return submit(async () => {
    const { code } = await api.createClassInvite(classId);
    studentInvites.value[classId] = code;
    await loadSchools(selectedSchoolId.value, classId);
  });
}

function openProject(id: string) {
  void projectStore.setActiveProject(id);
  void router.push({ name: 'Tasks' });
}

function selectCode(event: FocusEvent) {
  (event.currentTarget as HTMLInputElement).select();
}

const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });
const formatExpiry = (value: string) => dateFormat.format(new Date(value));

async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    uiStore.showToast('已複製邀請碼。', 'success');
  } catch {
    uiStore.showToast('無法自動複製，請選取邀請碼後手動複製。', 'warning');
  }
}
</script>
