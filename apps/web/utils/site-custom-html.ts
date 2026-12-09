let injected = false;

function createExecutableScript(source: HTMLScriptElement): HTMLScriptElement {
  const script = document.createElement("script");
  for (const { name, value } of Array.from(source.attributes)) {
    script.setAttribute(name, value);
  }
  script.textContent = source.textContent;
  return script;
}

// cloneNode 得到的 script 不会执行，需要在原位置替换为新建的 script 元素。
function replaceNestedScripts(root: Element): void {
  root.querySelectorAll("script").forEach((source) => {
    source.replaceWith(createExecutableScript(source as HTMLScriptElement));
  });
}

/**
 * 把管理员配置的 HTML 原样插入 document.head。
 * 顶层与嵌套的 script 都会被重建以真正执行；同一页面只注入一次。
 */
export function injectSiteCustomHtml(html: string): void {
  if (injected || !html.trim()) return;
  injected = true;

  try {
    const template = document.createElement("template");
    template.innerHTML = html;

    for (const node of Array.from(template.content.childNodes)) {
      if (node instanceof HTMLScriptElement) {
        document.head.appendChild(createExecutableScript(node));
        continue;
      }

      const clone = node.cloneNode(true);
      if (clone instanceof Element) {
        replaceNestedScripts(clone);
      }
      document.head.appendChild(clone);
    }
  } catch (error) {
    console.warn("[siteCustomHtml] 自定义 HTML 注入失败", error);
  }
}
