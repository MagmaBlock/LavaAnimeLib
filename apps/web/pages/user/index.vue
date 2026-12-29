<template>
  <ContainerPage width="default">
    <div
      class="min-w-0 space-y-7 text-gray-900 sm:space-y-9 dark:text-gray-100"
    >
      <UserInfoCard />
      <UserFunctionsCard />
      <UserHistory />
      <UserFollow />
    </div>
  </ContainerPage>
</template>

<script setup>
useHead({ title: "我的" });
</script>
