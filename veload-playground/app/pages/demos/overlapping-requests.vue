<script setup lang="ts">
import AppBreadcrumbs from "~/components/AppBreadcrumbs.vue";
import OverlappingRequestsDemo from "~/components/OverlappingRequestsDemo.vue";
import PageIntro from "~/components/PageIntro.vue";

usePageSeo({
  title: "Overlapping requests",
  description:
    "Interactive demo of useDelayedLoading tracking overlapping requests when an earlier request fails while a later request is still pending.",
  path: "/demos/overlapping-requests",
});
</script>

<template>
  <div class="container demo-page">
    <AppBreadcrumbs
      :items="[
        { label: 'Home', to: '/' },
        { label: 'API', to: '/docs/api' },
        { label: 'Overlapping requests' },
      ]"
    />

    <PageIntro
      eyebrow="Composable demo"
      title="Overlapping requests"
      lead="See how useDelayedLoading tracks pendingCount and keeps the visible loader active when an earlier request rejects while a later request is still in flight."
    />

    <OverlappingRequestsDemo />
  </div>
</template>

<style scoped>
.demo-page {
  padding-bottom: 3rem;
}
</style>
