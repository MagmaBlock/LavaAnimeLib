<template>
  <NConfigProvider
    :locale="zhCN"
    :date-locale="dateZhCN"
    :theme="settings.darkMode.enable ? darkTheme : null"
    :theme-overrides="overrides"
  >
    <slot></slot>
  </NConfigProvider>
</template>

<script setup>
import { darkTheme, dateZhCN, zhCN } from "naive-ui";
import { usePreferredDark } from "@vueuse/core";

const settings = useSettings();

// 用户的系统深色模式设置
const isDark = usePreferredDark();
// 当系统深色模式变化时 改变深色模式的相关响应式
watch(isDark, () => settings.applySystemDark(isDark.value), {
  immediate: true,
});
// 启动时尝试根据时间应用深色模式
settings.applyTimeDark();

// TailwindCSS 的深色应用
useHead({
  htmlAttrs: {
    class: () => (settings.darkMode.enable ? "dark" : ""),
  },
});

// NaiveUI 主题自定义
const baseThemeOverrides = {
  common: {
    primaryColor: "#2080F0FF",
    primaryColorHover: "#4098FCFF",
    primaryColorPressed: "#1060C9FF",
    primaryColorSuppl: "#4098FCFF",
  },
};

// 圆角值统一引用 surface.css 的 CSS 变量（单点修改，Tailwind 与 NaiveUI 同步）
const radius = {
  xs: "var(--radius-xs)",
  control: "var(--radius-control)",
  card: "var(--radius-card)",
  modal: "var(--radius-modal)",
  pill: "var(--radius-pill)",
};

// 浅色 & 深色共用同一份圆角覆盖（已核对 naive-ui@2.44.1 各组件真实字段）
const sharedRadiusThemeOverrides = {
  common: {
    borderRadius: radius.control,
    borderRadiusSmall: radius.xs,
  },
  Button: {
    borderRadiusTiny: radius.xs,
    borderRadiusSmall: radius.control,
    borderRadiusMedium: radius.control,
    borderRadiusLarge: radius.control,
  },
  Card: {
    borderRadius: radius.card,
    closeBorderRadius: radius.pill,
  },
  Dialog: {
    borderRadius: radius.modal,
    closeBorderRadius: radius.pill,
  },
  Drawer: {
    borderRadius: radius.modal,
    closeBorderRadius: radius.pill,
  },
  Popover: {
    borderRadius: radius.card,
  },
  Dropdown: {
    borderRadius: radius.card,
    peers: {
      Popover: { borderRadius: radius.card },
    },
  },
  Input: {
    borderRadius: radius.control,
  },
  Select: {
    peers: {
      InternalSelection: { borderRadius: radius.control },
      InternalSelectMenu: { borderRadius: radius.card },
    },
  },
  Tag: {
    borderRadius: radius.xs,
    closeBorderRadius: radius.pill,
  },
  Alert: {
    borderRadius: radius.card,
    closeBorderRadius: radius.pill,
  },
  Tabs: {
    tabBorderRadius: radius.control,
    closeBorderRadius: radius.pill,
  },
  DataTable: {
    borderRadius: radius.card,
  },
  Pagination: {
    itemBorderRadius: radius.control,
  },
};

// 浅色模式：纯白页面 + 无边框嵌入式浅灰卡片
const lightThemeOverrides = {
  Card: {
    color: "#F4F5F7",
    colorEmbedded: "#F4F5F7",
    actionColor: "#F4F5F7",
    borderColor: "transparent",
    boxShadow: "none",
  },
  Layout: {
    siderColor: "#F4F5F7",
  },
  Button: {
    border: "1px solid transparent",
    borderHover: "1px solid transparent",
    borderPressed: "1px solid transparent",
    borderFocus: "1px solid transparent",
    borderDisabled: "1px solid transparent",
    color: "rgba(46, 51, 56, 0.06)",
    colorHover: "rgba(46, 51, 56, 0.1)",
    colorPressed: "rgba(46, 51, 56, 0.14)",
    colorFocus: "rgba(46, 51, 56, 0.1)",
    colorSecondary: "rgba(46, 51, 56, 0.06)",
    colorSecondaryHover: "rgba(46, 51, 56, 0.1)",
    colorSecondaryPressed: "rgba(46, 51, 56, 0.14)",
  },
  Input: {
    border: "1px solid transparent",
    borderHover: "1px solid transparent",
    borderFocus: "1px solid #2080F0FF",
    borderDisabled: "1px solid transparent",
    color: "#FFFFFF",
    colorFocus: "#FFFFFF",
    groupLabelBorder: "1px solid transparent",
    groupLabelColor: "#ECEEF1",
  },
  InternalSelection: {
    border: "1px solid transparent",
    borderHover: "1px solid transparent",
    borderActive: "1px solid transparent",
    borderFocus: "1px solid #2080F0FF",
    color: "#FFFFFF",
    colorActive: "#FFFFFF",
  },
  // 普通（无类型）标签在浅灰卡面上改成纯白小块，彩色语义标签沿用各 type 自己的底色
  Tag: {
    color: "#FFFFFF",
    colorBordered: "#FFFFFF",
  },
  // 分段控件的底槽要比卡片深一档，白色选中块才浮得起来
  Tabs: {
    colorSegment: "#ECEEF1",
  },
  // 骨架块同理：比卡面深一档，避免和浅灰卡片融平
  Skeleton: {
    color: "#E6E8EC",
  },
  DataTable: {
    tdColor: "#F4F5F7",
    thColor: "#ECEEF1",
    tdColorHover: "#ECEEF1",
    tdColorStriped: "#EEF0F3",
    borderColor: "#E5E7EB",
    thColorHover: "#E6E8EC",
    thColorSorting: "#E6E8EC",
  },
};

const darkThemeOverrides = {
  common: {
    popoverColor: "rgba(39, 39, 42, 1)",
    modalColor: "rgba(24, 24, 28, 1)",
  },
};

/**
 * 根据深色模式计算应该使用的样式覆盖
 */
const overrides = computed(() => {
  const modeOverrides = settings.darkMode.enable
    ? darkThemeOverrides
    : lightThemeOverrides;
  return mergeThemes(
    baseThemeOverrides,
    sharedRadiusThemeOverrides,
    modeOverrides
  );
});

/**
 * 深层合并两个对象
 * @author ChatGPT
 * @param {...Object} themes NaiveUIThemeOverrides
 */
function mergeThemes(...themes) {
  const mergedTheme = {};

  themes.forEach((theme) => {
    Object.keys(theme).forEach((key) => {
      if (!mergedTheme[key]) {
        mergedTheme[key] = theme[key];
      } else {
        if (
          typeof mergedTheme[key] === "object" &&
          typeof theme[key] === "object"
        ) {
          mergedTheme[key] = { ...mergedTheme[key], ...theme[key] };
        } else {
          mergedTheme[key] = theme[key];
        }
      }
    });
  });

  return mergedTheme;
}
</script>
