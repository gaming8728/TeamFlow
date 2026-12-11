<template>
  <img
    v-if="avatarUrl"
    :src="avatarUrl"
    :class="['avatar', sizeClass, extraClass]"
    style="object-fit: cover;"
    :alt="name ?? '成員'"
    :title="title || name || undefined"
  />
  <span
    v-else
    :class="['avatar', sizeClass, extraClass]"
    :style="{ backgroundColor: avatarColor || '#6B8F77', color: 'white' }"
    role="img"
    :aria-label="name || '成員'"
    :title="title || name || undefined"
  >
    <template v-if="displayText">{{ displayText }}</template>
    <AppIcon v-else name="person" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';

const props = withDefaults(
  defineProps<{
    name?: string | null;
    avatarUrl?: string | null;
    avatarColor?: string | null;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    title?: string;
    extraClass?: string;
  }>(),
  {
    name: '成員',
    avatarUrl: null,
    avatarColor: '#6B8F77',
    size: 'sm',
    title: '',
    extraClass: ''
  }
);

const sizeClass = computed(() => {
  switch (props.size) {
    case 'xs': return 'avatar-xs';
    case 'sm': return 'avatar-sm';
    case 'md': return 'avatar-md';
    case 'lg': return 'avatar-lg';
    default: return 'avatar-sm';
  }
});

const displayText = computed(() => {
  const raw = (props.name || '').trim();
  if (!raw || /^\p{Script=Latin}/u.test(raw)) return '';

  // 純數字判定（例如學號 11012345），擷取末 2~3 碼提升辨識度
  if (/^\d+$/.test(raw)) {
    return raw.length >= 3 ? raw.slice(-3) : raw;
  }

  return Array.from(raw)[0];
});
</script>
