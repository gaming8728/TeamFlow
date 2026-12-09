<template>
  <span
    class="moru-mascot"
    :class="[
      `moru-mascot--${size}`,
      `moru-mascot--${effectiveMood}`,
      { 'moru-mascot--interactive': interactive }
    ]"
    :role="interactive ? 'button' : undefined"
    :tabindex="interactive ? 0 : undefined"
    :aria-label="interactive ? '和 MORU 互動' : undefined"
    :aria-hidden="!interactive ? 'true' : undefined"
    @click="handlePoke"
    @keydown.enter.prevent="handlePoke"
    @keydown.space.prevent="handlePoke"
  >
    <span class="moru-mascot-stage">
      <span class="moru-mascot-sparkles" aria-hidden="true">
        <svg class="moru-sparkle moru-sparkle--1" viewBox="0 0 24 24" fill="#8b6cc4">
          <path d="M12 2 14.3 9.7 22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3Z" />
        </svg>
        <svg class="moru-sparkle moru-sparkle--2" viewBox="0 0 24 24" fill="#0f766e">
          <path d="M12 2 14.3 9.7 22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3Z" />
        </svg>
        <svg class="moru-sparkle moru-sparkle--3" viewBox="0 0 24 24" fill="#f0839d">
          <path d="M12 21s-7-4.5-9.2-8.7C1.2 9.2 3 5.5 6.6 5.5c2 0 3.5 1 4.4 2.4.9-1.4 2.4-2.4 4.4-2.4 3.6 0 5.4 3.7 3.8 6.8C19 16.5 12 21 12 21Z" />
        </svg>
      </span>

      <img
        :src="moruMascotImg"
        alt=""
        class="moru-mascot-img"
        draggable="false"
      />

      <span v-if="size === 'lg' || size === 'md'" class="moru-mascot-shadow" aria-hidden="true" />
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import moruMascotImg from '../../assets/moru-mascot.png';

export type MoruMood = 'idle' | 'thinking' | 'happy';

const props = withDefaults(defineProps<{
  mood?: MoruMood;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
}>(), {
  mood: 'idle',
  size: 'lg',
  interactive: false
});

const emit = defineEmits<{ (e: 'poke'): void }>();

const isPoked = ref(false);
let pokeTimer: ReturnType<typeof setTimeout> | null = null;

const effectiveMood = computed<MoruMood>(() => (isPoked.value ? 'happy' : props.mood));

function handlePoke() {
  if (!props.interactive) return;
  isPoked.value = true;
  if (pokeTimer) clearTimeout(pokeTimer);
  pokeTimer = setTimeout(() => {
    isPoked.value = false;
  }, 1400);
  emit('poke');
}

onUnmounted(() => {
  if (pokeTimer) clearTimeout(pokeTimer);
});
</script>
