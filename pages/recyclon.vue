<template>
  <MyRecyclon />
</template>

<script setup>
definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  showAdbar: true,
  showNav: true,
  title: 'Henry Orbit\'s Recyclon',
  description: 'Your recycle history, rewards, and milestones with Henry Orbit\'s Recyclon.'
})

const { clearSidebarMiddle } = useNewsiteLayout()
clearSidebarMiddle()
</script>
