<template>
  <div class="teamflow-home">
    <header class="home-header">
      <div class="app-brand"><BrandMark /></div>
      <div class="home-actions">
        <RouterLink :to="{ name: 'Auth' }" class="btn btn-secondary btn-sm">登入</RouterLink>
        <ThemeToggle />
      </div>
    </header>

    <section class="home-hero" aria-labelledby="home-title">
      <p class="home-theme">為學生打造的公平協作平台</p>
      <h1 id="home-title">讓每一份努力，都被看見。</h1>
      <p>TeamFlow 是專為學生打造的小組協作平台，結合 AI 智慧分工、透明化進度追蹤與貢獻紀錄，讓分組合作更加公平、有效率。</p>
      <div class="home-actions">
        <RouterLink :to="{ name: 'Auth' }" class="btn btn-primary">開始我的專題</RouterLink>
        <RouterLink :to="{ name: 'Home', hash: '#teamflow' }" class="btn btn-secondary">了解 TeamFlow</RouterLink>
      </div>
    </section>

    <section class="home-section" aria-labelledby="home-problems">
      <h2 id="home-problems">分組時，你也遇過這些事嗎？</h2>
      <ul class="home-questions">
        <li>每次分組都是同一個人在做？</li>
        <li>不知道其他組員做到哪裡？</li>
        <li>花了很多時間協助同學，卻沒有人知道？</li>
        <li>不知道該如何公平分配工作？</li>
        <li>組員遇到困難，卻不知道如何開口求助？</li>
      </ul>
    </section>

    <section id="teamflow" ref="mechanismsSection" class="home-section" aria-labelledby="home-mechanisms" tabindex="-1">
      <h2 id="home-mechanisms">公平分工、智慧協作、共同成長</h2>
      <p>無論是小組專題、分組報告、課堂作業或競賽，都可以從一起規劃、互相協助開始。</p>
      <div class="home-mechanisms">
        <article v-for="mechanism in mechanisms" :key="mechanism.title" class="card home-mechanism">
          <h3><AppIcon :name="mechanism.icon" /> {{ mechanism.title }}</h3>
          <p class="home-mechanism-lead">{{ mechanism.lead }}</p>
          <p>{{ mechanism.description }}</p>
        </article>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, watchPostEffect } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '../components/common/AppIcon.vue';
import BrandMark from '../components/common/BrandMark.vue';
import ThemeToggle from '../components/common/ThemeToggle.vue';

const route = useRoute();
const mechanismsSection = ref<HTMLElement | null>(null);

watchPostEffect(() => {
  if (route.name === 'Home' && route.hash === '#teamflow') {
    mechanismsSection.value?.focus({ preventScroll: true });
  }
});

const mechanisms = [
  {
    icon: 'auto_awesome',
    title: '智慧分工',
    lead: '讓適合的人，做適合的事。',
    description: '用 AI 協助拆解任務，再一起參考組員的專長、可投入時間和手上工作，討論並調整分工。'
  },
  {
    icon: 'view_kanban',
    title: '透明協作',
    lead: '讓團隊進度不再是秘密。',
    description: '用看板掌握誰負責、何時截止和做到哪裡。遇到卡關時說明需要什麼幫忙，組員就知道從哪裡支援。'
  },
  {
    icon: 'list_alt',
    title: '貢獻可視化',
    lead: '讓每一份付出都留下紀錄。',
    description: '留下完成紀錄、工時和成果。資料整理、幫忙除錯或協助組員，也可以記在自己的幕後貢獻裡。'
  },
  {
    icon: 'group',
    title: '團隊成長',
    lead: '讓每一次合作都能共同進步。',
    description: '和組員一起看成果、給回饋，也可以在 Moru AI 延續專題對話。AI 對話評分可供討論與審核參考。'
  }
];
</script>
