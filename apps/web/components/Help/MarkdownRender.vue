<template>
  <div class="min-w-0">
    <div
      class="markdown-body w-full min-w-0 dark:bg-transparent [&>*:first-child]:mt-0"
      v-html="html"
    ></div>
  </div>
</template>

<script>
import { marked } from "marked";
import "github-markdown-css/github-markdown-light.css";
import "~/assets/css/markdown.css";

export default {
  data() {
    return {
      html: marked.parse(this.content),
      notSupport: false,
    };
  },
  props: {
    content: String,
  },
  watch: {
    content(n, o) {
      this.html = marked.parse(n);
    },
  },
};
</script>
