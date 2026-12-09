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
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../components/common/AppIcon.vue';
import BrandMark from '../components/common/BrandMark.vue';
import ThemeToggle from '../components/common/ThemeToggle.vue';

const examples = [
  { icon: 'list_alt', title: '國中分組報告', description: '分配找資料、做簡報和上台報告，記下各自要完成的日期。' },
  { icon: 'view_kanban', title: '高中職探究與專題', description: '把訪談、實驗或原型製作拆成任務，遇到困難就請組員支援。' },
  { icon: 'group', title: '大學課程與小組專案', description: '安排研究、製作和成果審閱，交件前掌握各項工作的進度。' }
];
</script>
