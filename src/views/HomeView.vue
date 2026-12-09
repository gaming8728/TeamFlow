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
      <h1 id="home-title">分組作業，一起做完。</h1>
      <p>TeamFlow 讓同學一起分工、追蹤截止日、回報卡關，也能記下幫忙找資料、改簡報等幕後付出。</p>
      <div class="home-actions">
        <RouterLink :to="{ name: 'Auth' }" class="btn btn-primary">建立或加入小組</RouterLink>
        <RouterLink :to="{ name: 'Home', hash: '#teamflow' }" class="btn btn-secondary">看看怎麼用</RouterLink>
      </div>
    </section>

    <section class="home-section" aria-labelledby="home-examples">
      <h2 id="home-examples">你們可以用 TeamFlow 做什麼？</h2>
      <div class="home-student-examples">
        <article v-for="example in examples" :key="example.title" class="card home-mechanism">
          <h3><AppIcon :name="example.icon" /> {{ example.title }}</h3>
          <p>{{ example.description }}</p>
        </article>
      </div>
    </section>

    <section id="teamflow" ref="mechanismsSection" class="home-section" aria-labelledby="home-mechanisms" tabindex="-1">
      <h2 id="home-mechanisms">從分工到交成果</h2>
      <div class="home-mechanisms">
        <article v-for="mechanism in mechanisms" :key="mechanism.title" class="card home-mechanism">
          <h3><AppIcon :name="mechanism.icon" /> {{ mechanism.title }}</h3>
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

const examples = [
  { icon: 'list_alt', title: '國中分組報告', description: '分配找資料、做簡報和上台報告，記下各自要完成的日期。' },
  { icon: 'view_kanban', title: '高中職探究與專題', description: '把訪談、實驗或原型製作拆成任務，遇到困難就請組員支援。' },
  { icon: 'group', title: '大學課程與小組專案', description: '安排研究、製作和成果審閱，交件前掌握各項工作的進度。' }
];

const mechanisms = [
  {
    icon: 'auto_awesome',
    title: '一起排分工',
    description: '用 AI 協助拆解任務，再一起參考組員的專長、可投入時間和手上工作，討論並調整分工。'
  },
  {
    icon: 'view_kanban',
    title: '看進度與求助',
    description: '用看板掌握誰負責、何時截止和做到哪裡。遇到卡關時說明需要什麼幫忙，組員就知道從哪裡支援。'
  },
  {
    icon: 'list_alt',
    title: '記下幕後貢獻',
    description: '留下完成紀錄、工時和成果。資料整理、幫忙除錯或協助組員，也可以記在自己的幕後貢獻裡。'
  },
  {
    icon: 'group',
    title: '交件前互相檢查',
    description: '需要時開啟成果審核。負責人交出成果後，其他組員可看內容、留建議或退回修改。'
  }
];
</script>
