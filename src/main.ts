import { createApp } from 'vue';
import { createPinia } from 'pinia';
import router from './router';
import App from './App.vue';
import { registerSW } from 'virtual:pwa-register';

// Precision Teal design system and application layouts.
import '../css/variables.css';
import '../css/base.css';
import '../css/components.css';
import '../css/chat-widget.css';
import '../css/direct-messages.css';
import '../css/views.css';
import '../css/animations.css';
import '../css/shell.css';
import '../css/precision-views.css';

// 自動註冊 Service Worker 進行版本檢查與離線快取更新
registerSW({
  immediate: true,
  onNeedRefresh() {
    console.log('[TeamFlow PWA] 發現新版本，背景自動更新完成。');
  },
  onOfflineReady() {
    console.log('[TeamFlow PWA] 應用程式已準備好離線支援。');
  }
});

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);

app.mount('#app');
