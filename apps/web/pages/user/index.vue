<template>
  <ContainerPageMobileFull>
    <div
      class="mx-auto w-full max-w-5xl min-w-0 space-y-7 px-4 pb-6 pt-4 text-gray-900 sm:space-y-9 sm:px-0 sm:pb-0 sm:pt-0 dark:text-gray-100"
    >
      <UserInfoCard />
      <UserFunctionsCard />
      <UserHistory />
      <UserFollow />
    </div>
  </ContainerPageMobileFull>
</template>

<script setup>
useHead({ title: "我的" });
</script>
