---
search: false
head:
  - - meta
    - name: robots
      content: noindex
---

<script setup>
import { onMounted } from 'vue'
import { withBase } from 'vitepress'

onMounted(() => {
  const { search, hash } = window.location
  window.location.replace(withBase('/model/heuristic.html') + search + hash)
})
</script>

# The heuristic model

This page moved. [Read about the heuristic model](./heuristic.md).
