<script setup lang="ts">
import type { Frame } from '@shared/gameAssets/intl/model'
defineProps<{ frame: Frame; radius: number }>()
</script>
<template>
  <svg class="scene" viewBox="-4 -10 8 10" role="img">
    <g stroke="#233e54" stroke-width=".012">
      <line v-for="i in 9" :key="i" x1="-4" x2="4" :y1="-i" :y2="-i" />
      <line v-for="i in 7" :key="'v' + i" y1="-10" y2="0" :x1="i - 4" :x2="i - 4" />
    </g>
    <path d="M-3.79 -9.66H3.79L2.88 -.39H-2.88Z" fill="none" stroke="#3b6575" stroke-width=".02" />
    <g
      v-for="(a, i) in frame.targets"
      :key="'e' + i"
      :transform="'translate(' + a[0] + ',' + -a[1]! + ')'"
    >
      <title>
        {{ a[2] }} · {{ a[3]?.toLocaleString(undefined, { maximumFractionDigits: 1 }) }}
      </title>
      <rect
        :x="-a[6]!"
        :y="-a[7]!"
        :width="a[6]! * 2"
        :height="a[7]! * 2"
        rx=".075"
        :fill="a[8] ? '#bc88ff' : '#ef895d'"
        fill-opacity=".24"
        :stroke="a[8] ? '#d2aeff' : '#faa379'"
        stroke-width=".03"
      />
      <rect
        x="-.23"
        y="-.03"
        :width="0.46 * Math.min(1, a[3]! / Math.max(1, a[4]!))"
        height=".06"
        fill="#ffb080"
      />
    </g>
    <circle
      v-for="(b, i) in frame.items"
      :key="'drop' + i"
      :cx="b[0]"
      :cy="-b[1]!"
      r=".061"
      :fill="b[2] === 13 ? '#9bf8b1' : '#f7d271'"
    />
    <circle
      v-for="(b, i) in frame.outgoing"
      :key="'o' + i"
      :cx="b[0]"
      :cy="-b[1]!"
      r=".049"
      fill="#73dffe"
    />
    <circle
      v-for="(b, i) in frame.bullets"
      :key="'b' + i"
      :cx="b[0]"
      :cy="-b[1]!"
      :r="Math.max(0.055, radius)"
      fill="#ff635f"
    />
    <circle
      v-for="(hit, i) in frame.trails"
      :key="'hit' + i"
      :cx="hit[2]"
      :cy="-hit[3]!"
      :r="hit[4] ? 0.16 : 0.09"
      fill="none"
      :stroke="hit[4] ? '#ffda74' : '#9ee8ff'"
      stroke-width=".025"
      opacity=".75"
    />
    <g :transform="'translate(' + frame.x + ',' + -frame.z + ')'">
      <circle
        v-if="frame.transformed || frame.ultimate"
        r=".46"
        fill="#4dfff630"
        stroke="#90ffe1"
        stroke-width=".022"
      />
      <path d="M0 -.32L.27 .18L0 .08L-.27 .18Z" fill="#7af4cb" />
    </g>
  </svg>
</template>
<style scoped>
.scene {
  width: 100%;
  border: 1px solid #34536c;
  border-radius: 10px;
  background: radial-gradient(ellipse at 50% 70%, #122f42, #07111e);
  max-height: 470px;
}
</style>
