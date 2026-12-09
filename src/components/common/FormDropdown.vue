<template>
  <div ref="root" class="form-dropdown" @focusout="closeOnBlur" @keydown.esc="handleEscape">
    <slot />
    <button ref="trigger" type="button" :class="['form-select', 'form-dropdown-trigger', controlClass]"
      :style="controlStyle" :disabled="disabled" :aria-label="label ? `${label}：${selectedLabel}` : selectedLabel"
      :aria-describedby="descriptionId" :aria-expanded="open" :aria-controls="panelId"
      @click="open ? close() : openMenu()" @keydown.down.prevent="openMenu()" @keydown.up.prevent="openMenu(true)">
      <span>{{ selectedLabel }}</span>
      <AppIcon name="expand_more" />
    </button>
    <div v-show="open" :id="panelId" ref="panel" class="card form-dropdown-panel" popover="manual"
      role="group" :aria-label="label || selectedLabel" @keydown="navigateOptions">
      <button v-for="option in options" :key="option.index" type="button" class="workspace-option"
        :aria-pressed="selectedIndex === option.index" :disabled="option.disabled" @click="choose(option.index)">
        <span>{{ option.label }}</span>
        <AppIcon v-if="selectedIndex === option.index" name="check" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, onUpdated, ref, useId } from 'vue';
import AppIcon from './AppIcon.vue';

const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const panelId = useId();
const open = ref(false);
const options = ref<{ index: number; label: string; disabled: boolean }[]>([]);
const selectedIndex = ref(-1);
const disabled = ref(false);
const label = ref('');
const descriptionId = ref<string>();
const controlClass = ref('');
const controlStyle = ref('');
const selectedLabel = computed(() => options.value.find(option => option.index === selectedIndex.value)?.label ?? '請選擇');
let select: HTMLSelectElement | null = null;

// Keep the native control as the source of truth for Vue bindings and form validation.
function sync() {
  if (!select) return;
  selectedIndex.value = select.selectedIndex;
  disabled.value = select.disabled;
  label.value = select.getAttribute('aria-label') || select.labels?.[0]?.textContent?.trim() || '';
  descriptionId.value = select.getAttribute('aria-describedby') ?? undefined;
  controlClass.value = select.className;
  controlStyle.value = select.style.cssText;
  const choices = Array.from(select.options, (option, index) => ({ index, label: option.label.trim(), disabled: option.disabled }));
  if (choices.length !== options.value.length || choices.some((option, index) =>
    option.label !== options.value[index]?.label || option.disabled !== options.value[index]?.disabled)) options.value = choices;
  if (disabled.value && open.value) close(false);
}

function positionMenu() {
  const bounds = trigger.value?.getBoundingClientRect();
  if (!bounds || !panel.value) return;
  const below = window.innerHeight - bounds.bottom - 12;
  const above = bounds.top - 12;
  const placeAbove = below < 200 && above > below;
  const width = Math.min(Math.max(bounds.width, 180), window.innerWidth - 16);
  Object.assign(panel.value.style, {
    width: `${width}px`,
    left: `${Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8))}px`,
    maxHeight: `${Math.max(56, Math.min(280, placeAbove ? above : below))}px`,
    top: placeAbove ? 'auto' : `${bounds.bottom + 4}px`,
    bottom: placeAbove ? `${window.innerHeight - bounds.top + 4}px` : 'auto'
  });
}

function optionButtons() {
  return Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
}

async function openMenu(fromEnd = false) {
  sync();
  if (open.value || disabled.value || !options.value.length) return;
  open.value = true;
  await nextTick();
  if (!open.value) return;
  positionMenu();
  panel.value?.showPopover?.();
  const buttons = optionButtons();
  (buttons.find(button => button.getAttribute('aria-pressed') === 'true') ?? buttons.at(fromEnd ? -1 : 0))?.focus();
}

function close(returnFocus = true) {
  open.value = false;
  panel.value?.hidePopover?.();
  if (returnFocus) trigger.value?.focus();
}

function closeOnBlur(event: FocusEvent) {
  if (open.value && (!(event.relatedTarget instanceof Node) || !root.value?.contains(event.relatedTarget))) close(false);
}

function handleEscape(event: KeyboardEvent) {
  if (!open.value) return;
  event.preventDefault();
  event.stopPropagation();
  close();
}

function navigateOptions(event: KeyboardEvent) {
  const buttons = optionButtons();
  if (!buttons.length) return;
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const target = {
    ArrowDown: (current + 1) % buttons.length,
    ArrowUp: (current - 1 + buttons.length) % buttons.length,
    Home: 0,
    End: buttons.length - 1
  }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  buttons[target]?.focus();
}

function choose(index: number) {
  if (select && select.selectedIndex !== index && !select.options[index]?.disabled) {
    select.selectedIndex = index;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
  }
  close();
}

function focusTrigger() {
  trigger.value?.focus();
}

function reposition() {
  if (open.value) positionMenu();
}

onMounted(() => {
  select = root.value?.querySelector('select') ?? null;
  if (select) {
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.addEventListener('change', sync);
    select.addEventListener('focus', focusTrigger);
  }
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);
  sync();
});
onUpdated(sync);
onUnmounted(() => {
  window.removeEventListener('resize', reposition);
  window.removeEventListener('scroll', reposition, true);
  select?.removeEventListener('change', sync);
  select?.removeEventListener('focus', focusTrigger);
});
</script>
