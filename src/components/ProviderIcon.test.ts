import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProviderIcon } from "./ProviderIcon";

describe("ProviderIcon", () => {
  it("renders the Antigravity SVG icon with unique mask and filter IDs per instance", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(ProviderIcon, { provider: "Antigravity" }),
        createElement(ProviderIcon, { provider: "Antigravity" }),
      ),
    );

    expect(html).toContain('viewBox="0 0 180 180"');
    expect(html).toContain('fill="#3186FF"');
    expect(html).toContain('fill="#FC413D"');
    expect(html).toContain('fill="#00B95C"');
    expect(html).toContain('fill="#FFE432"');
    expect(html).toContain('style="mask-type:alpha"');
    expect(html).toContain('color-interpolation-filters="sRGB"');

    const maskMatches = Array.from(html.matchAll(/mask id="([^"]+)"/g), (match) => match[1]);
    expect(maskMatches).toHaveLength(2);
    expect(maskMatches[0]).toBeTruthy();
    expect(maskMatches[1]).toBeTruthy();
    expect(maskMatches[0]).not.toBe(maskMatches[1]);

    const filterMatches = Array.from(
      html.matchAll(/filter id="(antigravity-filter-0-[^"]+)"/g),
      (match) => match[1],
    );
    expect(filterMatches).toHaveLength(2);
    expect(filterMatches[0]).not.toBe(filterMatches[1]);
  });

  it("renders the Claude brand SVG icon with its coral fill", () => {
    const html = renderToStaticMarkup(createElement(ProviderIcon, { provider: "Claude" }));

    expect(html).toContain('viewBox="0 0 100 100"');
    expect(html).toContain('fill="hsl(14.8, 63.1%, 59.6%)"');
    expect(html).toContain('d="m19.6 66.5');
  });

  it("renders the Gemini brand SVG icon with unique mask, filter, and gradient IDs per instance", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(ProviderIcon, { provider: "Gemini" }),
        createElement(ProviderIcon, { provider: "Gemini" }),
      ),
    );

    expect(html).toContain('viewBox="0 0 65 65"');
    expect(html).toContain('fill="#3186FF"');
    expect(html).toContain('fill="#FC413D"');
    expect(html).toContain('fill="#00B95C"');
    expect(html).toContain('fill="#FFE432"');
    expect(html).toContain('style="mask-type:alpha"');
    expect(html).toContain('color-interpolation-filters="sRGB"');

    const maskMatches = Array.from(html.matchAll(/mask id="(gemini-mask-[^"]+)"/g), (match) => match[1]);
    expect(maskMatches).toHaveLength(2);
    expect(maskMatches[0]).not.toBe(maskMatches[1]);

    const filterMatches = Array.from(
      html.matchAll(/filter id="(gemini-filter-0-[^"]+)"/g),
      (match) => match[1],
    );
    expect(filterMatches).toHaveLength(2);
    expect(filterMatches[0]).not.toBe(filterMatches[1]);

    const gradientMatches = Array.from(
      html.matchAll(/linearGradient id="(gemini-paint-[^"]+)"/g),
      (match) => match[1],
    );
    expect(gradientMatches).toHaveLength(2);
    expect(gradientMatches[0]).not.toBe(gradientMatches[1]);
  });

  it("renders the ChatGPT brand SVG icon with its teal background and six petals", () => {
    const html = renderToStaticMarkup(createElement(ProviderIcon, { provider: "ChatGPT" }));

    expect(html).toContain('viewBox="0 0 2406 2406"');
    expect(html).toContain('fill="#74aa9c"');
    expect(html).toContain('fill="#fff"');
    expect(html).toContain('transform="rotate(300 1203 1203)"');
  });

  it("renders the GitHub Copilot brand SVG icon", () => {
    const html = renderToStaticMarkup(createElement(ProviderIcon, { provider: "GitHub Copilot" }));

    expect(html).toContain('viewBox="0 2.5 24 19"');
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('fill-rule="evenodd"');
    expect(html).toContain('d="M19.245 5.364');
  });

  it("renders the Cursor brand SVG icon", () => {
    const html = renderToStaticMarkup(createElement(ProviderIcon, { provider: "Cursor" }));

    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('d="M11.503.131');
  });

  it("renders the DeepSeek brand SVG icon", () => {
    const html = renderToStaticMarkup(createElement(ProviderIcon, { provider: "DeepSeek" }));

    expect(html).toContain('viewBox="0 0 512 509.64"');
    expect(html).toContain('fill="#fff"');
    expect(html).toContain('fill="#4D6BFE"');
  });

  it("renders the Muse brand SVG icon with unique gradient IDs per instance", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(ProviderIcon, { provider: "Muse" }),
        createElement(ProviderIcon, { provider: "Muse Wonder" }),
      ),
    );

    expect(html).toContain('viewBox="0 0 100 100"');
    expect(html).toContain('stop-color="#0082FB"');
    expect(html).toContain('stop-color="#0040DC"');

    const gradientMatches = Array.from(
      html.matchAll(/linearGradient id="(muse-paint-[^"]+)"/g),
      (match) => match[1],
    );
    expect(gradientMatches).toHaveLength(2);
    expect(gradientMatches[0]).not.toBe(gradientMatches[1]);
  });
});
