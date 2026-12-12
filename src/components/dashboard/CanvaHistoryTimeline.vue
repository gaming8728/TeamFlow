<template>
  <ol class="canva-history-timeline">
    <li v-for="(group, index) in groups" :key="index">
      <strong>{{ memberLabel(group.record.author) }}</strong>
      <span class="conversation-note">{{ group.record.timestamp }}</span>
      <details v-if="group.records.length > 1">
        <summary>{{ group.records.length }} 筆連續儲存</summary>
        <ul>
          <li v-for="(record, item) in group.records" :key="item">{{ record.timestamp }}</li>
        </ul>
      </details>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CanvaHistoryImport, CanvaHistoryRecord, Member } from '../../types';

const props = defineProps<{
  records: CanvaHistoryRecord[];
  members: Member[];
  mappings: CanvaHistoryImport['mappings'];
}>();

const groups = computed(() => {
  const groups: { record: CanvaHistoryRecord; records: CanvaHistoryRecord[] }[] = [];
  for (const record of props.records) {
    const previous = groups.at(-1);
    const previousSave = previous?.records.at(-1);
    if (previous && previousSave && record.author && previousSave.author === record.author &&
        record.minute !== null && previousSave.minute !== null && previous.record.minute !== null &&
        Math.abs(record.minute - previousSave.minute) <= 5) {
      previous.records.push(record);
      if (record.minute >= previous.record.minute) previous.record = record;
    } else {
      groups.push({ record, records: [record] });
    }
  }
  return groups;
});

function memberLabel(author: string) {
  if (!author) return '未辨識編輯者';
  const mapped = props.mappings.find(item => item.author === author);
  const member = mapped && props.members.find(item => item.id === mapped.memberId);
  return member ? `${member.name}（Canva：${author}）` : `${author}（未對應組員）`;
}
</script>
