import type { Config } from "tailwindcss";
import tailwindAspectRatio from "@tailwindcss/aspect-ratio";
import tailwindTypography from "@tailwindcss/typography";

export default <Partial<Config>>{
  darkMode: "class",
  content: [],
  theme: {
    extend: {
      borderRadius: {
        // 语义类（新代码统一使用）
        xs: "var(--radius-xs)",
        control: "var(--radius-control)",
        card: "var(--radius-card)",
        modal: "var(--radius-modal)",
        pill: "var(--radius-pill)",
        // 兼容旧类，让存量代码自动对齐到语义标度
        sm: "var(--radius-xs)",
        DEFAULT: "var(--radius-xs)",
        md: "var(--radius-xs)",
        lg: "var(--radius-control)",
        xl: "var(--radius-card)",
        "2xl": "var(--radius-modal)",
        "3xl": "var(--radius-modal)",
        full: "var(--radius-pill)",
      },
    },
  },
  corePlugins: {
    aspectRatio: false,
  },
  plugins: [tailwindAspectRatio, tailwindTypography],
};
