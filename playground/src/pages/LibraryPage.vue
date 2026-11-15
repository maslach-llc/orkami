<script setup lang="ts">
// The library (doc 14): every traditional model of models/ as a still of the finished paper (the
// stills `npm run models` draws from each model's last keyframe, docs/img/library/), filtered by
// kind and base. Opening one plays it on the Models page from the flat square, with its captions,
// the slow toggle and the step scrubber, both ways; each card links to its script on GitHub.
// Nothing is compiled here: `library()` is the catalogue, the models build when opened.
import { computed, ref } from 'vue'
import { library } from 'orkami'

const stills = import.meta.glob('../../../docs/img/library/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const stillOf = (name: string) => stills[`../../../docs/img/library/${name}.svg`] ?? ''

const ALL = library()
const kinds = [...new Set(ALL.map(e => e.kind))]
const bases = [...new Set(ALL.map(e => e.base))]
const kind = ref('')
const base = ref('')
const shown = computed(() => ALL.filter(e => (!kind.value || e.kind === kind.value) && (!base.value || e.base === base.value)))
const REPO = 'https://github.com/maslach-llc/orkami/blob/main/'
</script>

<template>
  <section>
    <h1>Library</h1>
    <p class="pg-muted">Traditional models, each one script of moves on a square of paper: every step a fold real paper makes, every frame rigid and joined, nothing passing through anything. Open one to fold it from the flat square and back.</p>
    <div class="pg-row lib-filters">
      <label>kind <select v-model="kind"><option value="">all</option><option v-for="k in kinds" :key="k" :value="k">{{ k }}</option></select></label>
      <label>base <select v-model="base"><option value="">all</option><option v-for="b in bases" :key="b" :value="b">{{ b }}</option></select></label>
      <span class="pg-muted">{{ shown.length }} of {{ ALL.length }}</span>
    </div>
    <ul class="lib-grid">
      <li v-for="e in shown" :key="e.name" class="lib-card">
        <a class="lib-open" :href="`#models?model=${e.name}&play=1`" :aria-label="`Fold the ${e.title.replace(/^The /, '').toLowerCase()}`">
          <span class="lib-still" v-html="stillOf(e.name)" />
          <strong>{{ e.title }}</strong>
        </a>
        <span class="pg-muted lib-meta">{{ e.kind }} · {{ e.base }} · {{ e.steps }} steps · {{ e.difficulty }}</span>
        <span class="pg-muted lib-meta">{{ e.moves.join(', ') }}</span>
        <a class="lib-src" :href="REPO + e.file">script</a>
      </li>
    </ul>
  </section>
</template>

<style>
.lib-filters { margin: 16px 0 24px; }
.lib-grid { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr)); gap: 20px; }
.lib-card { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--pg-line); border-radius: 10px; background: var(--pg-card); color: var(--pg-card-ink); }
.lib-open { display: flex; flex-direction: column; gap: 8px; color: inherit; text-decoration: none; }
.lib-open:hover strong, .lib-open:focus-visible strong { color: var(--pg-accent); }
.lib-still svg { display: block; width: 100%; height: auto; aspect-ratio: 1; }
.lib-meta { font-size: 13px; }
.lib-src { font-size: 13px; align-self: flex-start; }
</style>
