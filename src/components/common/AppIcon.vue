<template>
  <svg v-if="outline" class="app-icon app-icon--outline" viewBox="0 0 24 24"
    aria-hidden="true" focusable="false">
    <path :d="outline" />
  </svg>
  <span v-else-if="glyph" class="app-icon" aria-hidden="true">{{ glyph }}</span>
</template>

<script lang="ts">
// Use the code points in the bundled Material Symbols subset directly.
const codePoints: Partial<Record<string, number>> = {
  add: 0xe145,
  arrow_back: 0xe5c4,
  attach_file: 0xe226,
  auto_awesome: 0xe65f,
  bolt: 0xea0b,
  chat_bubble_outline: 0xe0ca,
  check: 0xe5ca,
  chevron_left: 0xe408,
  chevron_right: 0xe409,
  close: 0xe14c,
  create_new_folder: 0xe2cc,
  dark_mode: 0xe51c,
  dashboard: 0xe871,
  delete: 0xe872,
  edit: 0xe150,
  expand_more: 0xe5cf,
  folder_open: 0xe2c8,
  format_list_bulleted: 0xe241,
  group: 0xe7ef,
  history: 0xe28e,
  hourglass_empty: 0xe88b,
  info: 0xe88e,
  layers: 0xe53b,
  light_mode: 0xe518,
  link: 0xe157,
  list_alt: 0xe0ee,
  logout: 0xe9ba,
  notifications: 0xe7f4,
  person: 0xe7fd,
  person_add: 0xe7fe,
  photo_camera: 0xe3b0,
  play_arrow: 0xe037,
  push_pin: 0xf10d,
  schedule: 0xe192,
  search: 0xe8b6,
  settings: 0xe8b8,
  undo: 0xe166,
  verified: 0xe031,
  view_kanban: 0xeb7f,
  visibility: 0xe417,
  visibility_off: 0xe8f5,
  vpn_key: 0xe0da,
  warning: 0xe002
};

// Keep symbols missing from the subset local as well.
const upChevron = 'm6 15 6-6 6 6';
const outlines: Partial<Record<string, string>> = {
  accessibility_new: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM3 8l7 2h4l7-2M10 10v5l-2 7m6-12v5l2 7',
  badge: 'M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-4M9 3h6v4H9zM10 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm-5 6a3 3 0 0 1 6 0m3-6h4m-4 4h4',
  bar_chart: 'M4 20h16M7 16v-4m5 4V8m5 8V4',
  directions_walk: 'M16 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM6 12l3-3 4-1 3 4 3 1m-6-5-2 7 4 3v4m-4-7-2 4-4 3',
  event: 'M6 4h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 2v4m8-4v4M4 9h16',
  expand_less: upChevron,
  favorite: 'M20 5a5 5 0 0 0-7 0l-1 1-1-1a5 5 0 0 0-7 7l8 8 8-8a5 5 0 0 0 0-7Z',
  groups: 'M15 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm16 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM6 20v-2a6 6 0 0 1 12 0v2H6Zm-5-3v-1a3 3 0 0 1 4-3m18 4v-1a3 3 0 0 0-4-3',
  home: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  keyboard_arrow_up: upChevron,
  water_drop: 'M12 2c-2 3-7 8-7 12a7 7 0 1 0 14 0c0-4-5-9-7-12ZM8 15a4 4 0 0 0 4 3'
};
</script>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name: string }>();

const outline = computed(() => Object.hasOwn(outlines, props.name) ? outlines[props.name] : undefined);
const glyph = computed(() => {
  const codePoint = Object.hasOwn(codePoints, props.name) ? codePoints[props.name] : undefined;
  return codePoint === undefined ? '' : String.fromCodePoint(codePoint);
});
</script>
