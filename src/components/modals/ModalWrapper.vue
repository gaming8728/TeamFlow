<template>
  <Teleport to="body">
  <div
    v-if="isOpen"
    class="modal-backdrop open"
    :class="{ 'modal-backdrop--inspector': inspector }"
    @click.self="handleBackdropClick"
  >
    <div
      ref="dialog"
      class="modal-content"
      :style="contentStyle"
      role="dialog"
      :aria-modal="!focusAlongside"
      :aria-labelledby="titleId"
      tabindex="-1"
      @keydown="!focusAlongside && handleKeyDown($event)"
    >
      <div class="modal-header">
        <div :id="titleId" class="modal-title-slot">
          <slot name="title"></slot>
        </div>
        <div class="modal-header-actions">
          <slot name="actions"></slot>
          <button type="button" class="modal-close" :disabled="dismissible === false" @click="close" aria-label="關閉">
            <AppIcon name="close" />
          </button>
        </div>
      </div>

      <div class="modal-body">
        <slot></slot>
      </div>

      <div class="modal-footer" v-if="$slots.footer">
        <slot name="footer"></slot>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { useUiStore } from '../../stores/ui';
import AppIcon from '../common/AppIcon.vue';

const props = withDefaults(defineProps<{
  name: string;
  maxWidth?: string;
  dismissible?: boolean;
  focusAlongside?: string;
  inspector?: boolean;
}>(), {
  dismissible: true
});

const uiStore = useUiStore();
const titleId = useId();
const dialog = ref<HTMLElement | null>(null);

const isOpen = computed(() => uiStore.activeModal === props.name);

const contentStyle = computed(() => ({
  maxWidth: props.maxWidth || '560px'
}));

function close() {
  if (props.dismissible !== false) uiStore.closeModal();
}

function handleBackdropClick() {
  close();
}

function handleKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing) return;
  const panel = dialog.value;
  if (!panel) return;
  const alongside = props.focusAlongside ? document.getElementById(props.focusAlongside) : null;
  const focused = document.activeElement;
  const focusInPanel = panel.contains(focused);
  if (!focusInPanel && !alongside?.contains(focused)) return;

  if (e.key === 'Escape' && focusInPanel) {
    e.preventDefault();
    close();
    return;
  }
  if (e.key !== 'Tab') return;

  const selector = 'a[href], button, input, select, textarea, summary, iframe, [contenteditable="true"], [tabindex]';
  const controls = [alongside, panel].flatMap(region => Array.from(
    region?.querySelectorAll<HTMLElement>(selector) ?? []
  )).filter(element => element.tabIndex >= 0 && !element.matches(':disabled')
    && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible');
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || (e.shiftKey ? focused === first || !controls.includes(focused as HTMLElement) : focused === last)) {
    e.preventDefault();
    (e.shiftKey ? last ?? panel : first ?? panel).focus();
  }
}

watch(dialog, (panel, _, onCleanup) => {
  if (!panel) return;
  if (props.focusAlongside) {
    document.addEventListener('keydown', handleKeyDown);
    onCleanup(() => document.removeEventListener('keydown', handleKeyDown));
  }
  const initialFocus = panel.querySelector<HTMLElement>('[data-initial-focus]') ?? panel;
  initialFocus.focus({ preventScroll: true });
}, {
  flush: 'post'
});
</script>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgb(16 20 20 / 35%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.modal-content {
  background: var(--bg-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-xl);
  width: 100%;
  max-height: 90vh;
  max-height: 90dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: modalEnter var(--transition-normal);
}

@keyframes modalEnter {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-subtle);
  gap: 0.75rem;
}

.modal-title-slot {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  font-size: 1rem;
  color: var(--text-main);
  min-width: 0;
  flex: 1;
}

.modal-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.modal-close {
  background: none;
  border: none;
  font-size: 1.15rem;
  color: var(--text-muted);
  cursor: pointer;
  padding: 0.2rem 0.4rem;
  display: grid;
  place-items: center;
  min-width: 36px;
  min-height: 36px;
  border-radius: var(--radius-sm);
  transition: all 0.15s ease;
}

.modal-close:hover {
  background: var(--bg-hover);
  color: var(--text-main);
}

.modal-body {
  padding: 1.25rem;
  overflow-y: auto;
  flex: 1;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 0.75rem;
  padding: 0.85rem 1.25rem;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-subtle);
}

.modal-backdrop--inspector {
  align-items: stretch;
  justify-content: flex-end;
  padding: 0;
  background: rgb(16 20 20 / 18%);
  backdrop-filter: none;
}

.modal-backdrop--inspector .modal-content {
  max-height: 100dvh;
  border-radius: var(--radius-lg) 0 0 var(--radius-lg);
  animation-name: inspectorEnter;
}

.modal-backdrop--inspector .modal-body {
  min-height: 0;
  max-height: none;
  overscroll-behavior: contain;
}

@keyframes inspectorEnter {
  from { opacity: 0; transform: translateX(24px); }
  to { opacity: 1; transform: none; }
}

@media (max-width: 600px) {
  .modal-header, .modal-body, .modal-footer { padding-inline: 12px; }
  .modal-backdrop--inspector .modal-content { border-radius: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .modal-content { animation: none; }
}
</style>
