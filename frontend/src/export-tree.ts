import type { Rect } from "@xyflow/react";

const padding = 32;

async function embedFont(rule: CSSFontFaceRule, stylesheet: CSSStyleSheet) {
  const source = rule.style
    .getPropertyValue("src")
    .match(/url\(["']?([^"')]+)["']?\)\s*format\(["']?woff2["']?\)/)?.[1];
  if (!source) return "";
  const url = new URL(source, stylesheet.href ?? document.baseURI);
  if (url.origin !== location.origin) return "";

  const response = await fetch(url);
  if (!response.ok) throw new Error("A bundled font could not be loaded.");
  const font = new Blob([await response.arrayBuffer()], { type: "font/woff2" });
  const embedded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(font);
  });
  return rule.cssText
    .replace(/src\s*:[^;]+;/, `src: url("${embedded}") format("woff2");`)
    .replace("font-display: swap", "font-display: block");
}

async function treeFontCSS(nameSize: string) {
  // Resolve the app's font URLs directly so export works with base-uri 'none'.
  const fonts = Array.from(document.styleSheets).flatMap((stylesheet) => {
    if (stylesheet.href && new URL(stylesheet.href).origin !== location.origin)
      return [];
    return Array.from(stylesheet.cssRules)
      .filter(
        (rule): rule is CSSFontFaceRule => rule instanceof CSSFontFaceRule,
      )
      .map((rule) => embedFont(rule, stylesheet));
  });
  const faces = (await Promise.all(fonts)).join("\n");
  // html-to-image rounds computed font sizes down during cloning.
  return `${faces}\n.card-copy strong { font-size: ${nameSize} !important; }`;
}

export async function downloadTree(canvas: HTMLElement, nodes: Rect) {
  const snapshot = canvas.cloneNode(true) as HTMLElement;
  const viewport = snapshot.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewport) throw new Error("The tree is not ready.");

  // A long relationship can route beyond the outermost person card.
  const paths = Array.from(
    canvas.querySelectorAll<SVGPathElement>(".react-flow__edge-path"),
    (path) => path.getBBox(),
  );
  const bounds = [nodes, ...paths];
  const left = Math.floor(Math.min(...bounds.map(({ x }) => x)));
  const top = Math.floor(Math.min(...bounds.map(({ y }) => y)));
  const right = Math.ceil(Math.max(...bounds.map(({ x, width }) => x + width)));
  const bottom = Math.ceil(
    Math.max(...bounds.map(({ y, height }) => y + height)),
  );
  const legend = canvas.querySelector<HTMLElement>(".canvas-legend");
  const width = right - left + 2 * padding;
  const graphHeight = bottom - top + 2 * padding;
  const x = padding - left;
  const y = padding - top;
  viewport.style.transform = `translate(${x}px, ${y}px) scale(1)`;
  snapshot
    .querySelector(".surname-region-world")
    ?.setAttribute("transform", `translate(${x} ${y})`);
  const surnameLegend = canvas.parentElement
    ?.querySelector<HTMLElement>(".surname-legend")
    ?.cloneNode(true) as HTMLElement | undefined;
  if (surnameLegend) {
    surnameLegend.style.top = `${graphHeight}px`;
    snapshot.append(surnameLegend);
  }
  snapshot
    .querySelectorAll(
      ".react-flow__background, .react-flow__controls, .branch-toggle, .canvas-message, .generation-guides, .generation-index, .edge-highlight",
    )
    .forEach((element) => element.remove());
  snapshot.classList.add("tree-export");
  Object.assign(snapshot.style, {
    width: `${width}px`,
    minHeight: "0",
  });
  const host = document.createElement("div");
  host.inert = true;
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "fixed",
    top: "0",
    left: `-${width + padding}px`,
    width: `${width}px`,
  });
  host.append(snapshot);
  document.body.append(host);

  let png: Blob | null;
  try {
    const { toBlob } = await import("html-to-image");
    await document.fonts.ready;
    const height =
      graphHeight +
      (legend?.offsetHeight ?? 0) +
      (surnameLegend?.offsetHeight ?? 0);
    snapshot.style.height = `${height}px`;
    const name = snapshot.querySelector<HTMLElement>(".card-copy strong");
    const fontEmbedCSS = await treeFontCSS(
      name ? getComputedStyle(name).fontSize : "inherit",
    );
    png = await toBlob(snapshot, {
      width,
      height,
      pixelRatio: 2 * Math.max(2, window.devicePixelRatio),
      backgroundColor: getComputedStyle(canvas)
        .getPropertyValue("--canvas")
        .trim(),
      fontEmbedCSS,
    });
  } finally {
    host.remove();
  }
  if (!png) throw new Error("PNG encoding failed.");
  const url = URL.createObjectURL(png);
  const link = document.createElement("a");
  link.href = url;
  link.download = "korin-tree.png";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
