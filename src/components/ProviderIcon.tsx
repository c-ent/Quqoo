"use client";

import { useId } from "react";
import { Bot } from "lucide-react";
import { resolveProviderIconKey, type ProviderIconKey } from "@/domain/providers";

export interface ProviderIconProps {
  provider: string;
  className?: string;
}

const CHATGPT_PETAL_ANGLES = [0, 60, 120, 180, 240, 300] as const;

const CHATGPT_BACKGROUND_PATH =
  "M1 578.4C1 259.5 259.5 1 578.4 1h1249.1c319 0 577.5 258.5 577.5 577.4V2406H578.4C259.5 2406 1 2147.5 1 1828.6V578.4z";

const CHATGPT_PETAL_PATH =
  "M1107.3 299.1c-197.999 0-373.9 127.3-435.2 315.3L650 743.5v427.9c0 21.4 11 40.4 29.4 51.4l344.5 198.515V833.3h.1v-27.9L1372.7 604c33.715-19.52 70.44-32.857 108.47-39.828L1447.6 450.3C1361 353.5 1237.1 298.5 1107.3 299.1zm0 117.5-.6.6c79.699 0 156.3 27.5 217.6 78.4-2.5 1.2-7.4 4.3-11 6.1L952.8 709.3c-18.4 10.4-29.4 30-29.4 51.4V1248l-155.1-89.4V755.8c-.1-187.099 151.601-338.9 339-339.2z";

const CLAUDE_PATH =
  "m19.6 66.5 19.7-11 .3-1-.3-.5h-1l-3.3-.2-11.2-.3L14 53l-9.5-.5-2.4-.5L0 49l.2-1.5 2-1.3 2.9.2 6.3.5 9.5.6 6.9.4L38 49.1h1.6l.2-.7-.5-.4-.4-.4L29 41l-10.6-7-5.6-4.1-3-2-1.5-2-.6-4.2 2.7-3 3.7.3.9.2 3.7 2.9 8 6.1L37 36l1.5 1.2.6-.4.1-.3-.7-1.1L33 25l-6-10.4-2.7-4.3-.7-2.6c-.3-1-.4-2-.4-3l3-4.2L28 0l4.2.6L33.8 2l2.6 6 4.1 9.3L47 29.9l2 3.8 1 3.4.3 1h.7v-.5l.5-7.2 1-8.7 1-11.2.3-3.2 1.6-3.8 3-2L61 2.6l2 2.9-.3 1.8-1.1 7.7L59 27.1l-1.5 8.2h.9l1-1.1 4.1-5.4 6.9-8.6 3-3.5L77 13l2.3-1.8h4.3l3.1 4.7-1.4 4.9-4.4 5.6-3.7 4.7-5.3 7.1-3.2 5.7.3.4h.7l12-2.6 6.4-1.1 7.6-1.3 3.5 1.6.4 1.6-1.4 3.4-8.2 2-9.6 2-14.3 3.3-.2.1.2.3 6.4.6 2.8.2h6.8l12.6 1 3.3 2 1.9 2.7-.3 2-5.1 2.6-6.8-1.6-16-3.8-5.4-1.3h-.8v.4l4.6 4.5 8.3 7.5L89 80.1l.5 2.4-1.3 2-1.4-.2-9.2-7-3.6-3-8-6.8h-.5v.7l1.8 2.7 9.8 14.7.5 4.5-.7 1.4-2.6 1-2.7-.6-5.8-8-6-9-4.7-8.2-.5.4-2.9 30.2-1.3 1.5-3 1.2-2.5-2-1.4-3 1.4-6.2 1.6-8 1.3-6.4 1.2-7.9.7-2.6v-.2H49L43 72l-9 12.3-7.2 7.6-1.7.7-3-1.5.3-2.8L24 86l10-12.8 6-7.9 4-4.6-.1-.5h-.3L17.2 77.4l-4.7.6-2-2 .2-3 1-1 8-5.5Z";

const COPILOT_PATH =
  "M19.245 5.364c1.322 1.36 1.877 3.216 2.11 5.817.622 0 1.2.135 1.592.654l.73.964c.21.278.323.61.323.955v2.62c0 .339-.173.669-.453.868C20.239 19.602 16.157 21.5 12 21.5c-4.6 0-9.205-2.583-11.547-4.258-.28-.2-.452-.53-.453-.868v-2.62c0-.345.113-.679.321-.956l.73-.963c.392-.517.974-.654 1.593-.654l.029-.297c.25-2.446.81-4.213 2.082-5.52 2.461-2.54 5.71-2.851 7.146-2.864h.198c1.436.013 4.685.323 7.146 2.864zm-7.244 4.328c-.284 0-.613.016-.962.05-.123.447-.305.85-.57 1.108-1.05 1.023-2.316 1.18-2.994 1.18-.638 0-1.306-.13-1.851-.464-.516.165-1.012.403-1.044.996a65.882 65.882 0 00-.063 2.884l-.002.48c-.002.563-.005 1.126-.013 1.69.002.326.204.63.51.765 2.482 1.102 4.83 1.657 6.99 1.657 2.156 0 4.504-.555 6.985-1.657a.854.854 0 00.51-.766c.03-1.682.006-3.372-.076-5.053-.031-.596-.528-.83-1.046-.996-.546.333-1.212.464-1.85.464-.677 0-1.942-.157-2.993-1.18-.266-.258-.447-.661-.57-1.108-.32-.032-.64-.049-.96-.05zm-2.525 4.013c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zm5 0c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zM7.635 5.087c-1.05.102-1.935.438-2.385.906-.975 1.037-.765 3.668-.21 4.224.405.394 1.17.657 1.995.657h.09c.649-.013 1.785-.176 2.73-1.11.435-.41.705-1.433.675-2.47-.03-.834-.27-1.52-.63-1.813-.39-.336-1.275-.482-2.265-.394zm6.465.394c-.36.292-.6.98-.63 1.813-.03 1.037.24 2.06.675 2.47.968.957 2.136 1.104 2.776 1.11h.044c.825 0 1.59-.263 1.995-.657.555-.556.765-3.187-.21-4.224-.45-.468-1.335-.804-2.385-.906-.99-.088-1.875.058-2.265.394zM12 7.615c-.24 0-.525.015-.84.044.03.16.045.336.06.526l-.001.159a2.94 2.94 0 01-.014.25c.225-.022.425-.027.612-.028h.366c.187 0 .387.006.612.028-.015-.146-.015-.277-.015-.409.015-.19.03-.365.06-.526a9.29 9.29 0 00-.84-.044z";

const CURSOR_PATH =
  "M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23";

const ANTIGRAVITY_PATH =
  "M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z";

function AntigravityIcon({ className }: { className: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const maskId = `antigravity-mask-${uid}`;
  const filterId = (index: number) => `antigravity-filter-${index}-${uid}`;

  return (
    <svg
      viewBox="0 0 180 180"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={ANTIGRAVITY_PATH} fill="#3186FF" />
      <mask
        id={maskId}
        style={{ maskType: "alpha" }}
        maskUnits="userSpaceOnUse"
        x="22"
        y="28"
        width="136"
        height="125"
      >
        <path d={ANTIGRAVITY_PATH} fill="white" />
      </mask>
      <g mask={`url(#${maskId})`}>
        <g filter={`url(#${filterId(0)})`}>
          <ellipse
            cx="36.6225"
            cy="43.0872"
            rx="36.6225"
            ry="43.0872"
            transform="matrix(-0.112784 0.99362 -0.99362 -0.112781 106.557 -26.4847)"
            fill="#FFE432"
          />
        </g>
        <g filter={`url(#${filterId(1)})`}>
          <ellipse
            cx="155.163"
            cy="54.9292"
            rx="47.4118"
            ry="48.4541"
            transform="rotate(76.9243 155.163 54.9292)"
            fill="#FC413D"
          />
        </g>
        <g filter={`url(#${filterId(2)})`}>
          <ellipse
            cx="14.6006"
            cy="65.4425"
            rx="49.5515"
            ry="64.192"
            transform="rotate(74.1257 14.6006 65.4425)"
            fill="#00B95C"
          />
        </g>
        <g filter={`url(#${filterId(3)})`}>
          <ellipse
            cx="14.6006"
            cy="65.4425"
            rx="49.5515"
            ry="64.192"
            transform="rotate(74.1257 14.6006 65.4425)"
            fill="#00B95C"
          />
        </g>
        <g filter={`url(#${filterId(4)})`}>
          <ellipse
            cx="18.1226"
            cy="67.414"
            rx="48.5679"
            ry="53.4688"
            transform="rotate(45.6065 18.1226 67.414)"
            fill="#00B95C"
          />
        </g>
        <g filter={`url(#${filterId(5)})`}>
          <ellipse
            cx="121.837"
            cy="166.945"
            rx="46.6356"
            ry="44.9084"
            transform="rotate(76.9243 121.837 166.945)"
            fill="#3186FF"
          />
        </g>
        <g filter={`url(#${filterId(6)})`}>
          <ellipse
            cx="53.9456"
            cy="56.8997"
            rx="53.9456"
            ry="56.8997"
            transform="matrix(-0.409539 0.912293 -0.912294 -0.409537 162.811 -25.895)"
            fill="#FBBC04"
          />
        </g>
        <g filter={`url(#${filterId(7)})`}>
          <path
            d="M4.21557 239.063C-25.3231 227.467 25.1577 132.061 37.7105 100.085C50.2634 68.1097 84.3853 51.5888 113.924 63.1848C143.463 74.7809 178.474 138.65 165.921 170.626C153.368 202.601 33.7543 250.659 4.21557 239.063Z"
            fill="#3186FF"
          />
        </g>
        <g filter={`url(#${filterId(8)})`}>
          <path
            d="M183.197 120.315C175.289 129.545 154.652 124.839 137.102 109.803C119.553 94.7668 111.738 75.0955 119.646 65.8656C127.554 56.6357 148.191 61.3423 165.74 76.3782C183.289 91.414 191.105 111.085 183.197 120.315Z"
            fill="#749BFF"
          />
        </g>
        <g filter={`url(#${filterId(9)})`}>
          <ellipse
            cx="148.928"
            cy="36.7252"
            rx="71.1018"
            ry="44.199"
            transform="rotate(34.0763 148.928 36.7252)"
            fill="#FC413D"
          />
        </g>
        <g filter={`url(#${filterId(10)})`}>
          <ellipse
            cx="37.848"
            cy="46.0346"
            rx="38.1008"
            ry="22.1575"
            transform="rotate(112.516 37.848 46.0346)"
            fill="#FFEE48"
          />
        </g>
      </g>
      <defs>
        <filter
          id={filterId(0)}
          x="4.09591"
          y="-44.1761"
          width="111.037"
          height="98.4416"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="6.25234" />
        </filter>
        <filter
          id={filterId(1)}
          x="46.2974"
          y="-53.0009"
          width="217.731"
          height="215.86"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="30.2268" />
        </filter>
        <filter
          id={filterId(2)}
          x="-100.018"
          y="-36.7558"
          width="229.238"
          height="204.397"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="25.6957" />
        </filter>
        <filter
          id={filterId(3)}
          x="-100.018"
          y="-36.7558"
          width="229.238"
          height="204.397"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="25.6957" />
        </filter>
        <filter
          id={filterId(4)}
          x="-84.3985"
          y="-35.003"
          width="205.042"
          height="204.834"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="25.6957" />
        </filter>
        <filter
          id={filterId(5)}
          x="27.9915"
          y="71.5493"
          width="187.691"
          height="190.791"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="24.4184" />
        </filter>
        <filter
          id={filterId(6)}
          x="-11.8808"
          y="-98.7085"
          width="201.38"
          height="197.45"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="22.1301" />
        </filter>
        <filter
          id={filterId(7)}
          x="-44.4432"
          y="19.9522"
          width="252.513"
          height="260.404"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="19.7631" />
        </filter>
        <filter
          id={filterId(8)}
          x="81.1915"
          y="25.7722"
          width="140.46"
          height="134.637"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="17.6843" />
        </filter>
        <filter
          id={filterId(9)}
          x="55.1499"
          y="-47.2531"
          width="187.555"
          height="167.957"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="14.9365" />
        </filter>
        <filter
          id={filterId(10)}
          x="-24.2633"
          y="-27.1515"
          width="124.223"
          height="146.372"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="18.4865" />
        </filter>
      </defs>
    </svg>
  );
}

const GEMINI_PATH =
  "M32.447 0c.68 0 1.273.465 1.439 1.125a38.904 38.904 0 001.999 5.905c2.152 5 5.105 9.376 8.854 13.125 3.751 3.75 8.126 6.703 13.125 8.855a38.98 38.98 0 005.906 1.999c.66.166 1.124.758 1.124 1.438 0 .68-.464 1.273-1.125 1.439a38.902 38.902 0 00-5.905 1.999c-5 2.152-9.375 5.105-13.125 8.854-3.749 3.751-6.702 8.126-8.854 13.125a38.973 38.973 0 00-2 5.906 1.485 1.485 0 01-1.438 1.124c-.68 0-1.272-.464-1.438-1.125a38.913 38.913 0 00-2-5.905c-2.151-5-5.103-9.375-8.854-13.125-3.75-3.749-8.125-6.702-13.125-8.854a38.973 38.973 0 00-5.905-2A1.485 1.485 0 010 32.448c0-.68.465-1.272 1.125-1.438a38.903 38.903 0 005.905-2c5-2.151 9.376-5.104 13.125-8.854 3.75-3.749 6.703-8.125 8.855-13.125a38.972 38.972 0 001.999-5.905A1.485 1.485 0 0132.447 0z";

const GEMINI_BLUR_LAYERS = [
  {
    d: "M-5.859 50.734c7.498 2.663 16.116-2.33 19.249-11.152 3.133-8.821-.406-18.131-7.904-20.794-7.498-2.663-16.116 2.33-19.25 11.151-3.132 8.822.407 18.132 7.905 20.795z",
    fill: "#FFE432",
    x: "-19.824",
    y: "13.152",
    width: "39.274",
    height: "43.217",
    stdDeviation: "2.46",
  },
  {
    d: "M27.433 21.649c10.3 0 18.651-8.535 18.651-19.062 0-10.528-8.35-19.062-18.651-19.062S8.78-7.94 8.78 2.587c0 10.527 8.35 19.062 18.652 19.062z",
    fill: "#FC413D",
    x: "-15.001",
    y: "-40.257",
    width: "84.868",
    height: "85.688",
    stdDeviation: "11.891",
  },
  {
    d: "M20.184 82.608c10.753-.525 18.918-12.244 18.237-26.174-.68-13.93-9.95-24.797-20.703-24.271C6.965 32.689-1.2 44.407-.519 58.337c.681 13.93 9.95 24.797 20.703 24.271z",
    fill: "#00B95C",
    x: "-20.776",
    y: "11.927",
    width: "79.454",
    height: "90.916",
    stdDeviation: "10.109",
  },
  {
    d: "M20.184 82.608c10.753-.525 18.918-12.244 18.237-26.174-.68-13.93-9.95-24.797-20.703-24.271C6.965 32.689-1.2 44.407-.519 58.337c.681 13.93 9.95 24.797 20.703 24.271z",
    fill: "#00B95C",
    x: "-20.776",
    y: "11.927",
    width: "79.454",
    height: "90.916",
    stdDeviation: "10.109",
  },
  {
    d: "M30.954 74.181c9.014-5.485 11.427-17.976 5.389-27.9-6.038-9.925-18.241-13.524-27.256-8.04-9.015 5.486-11.428 17.977-5.39 27.902 6.04 9.924 18.242 13.523 27.257 8.038z",
    fill: "#00B95C",
    x: "-19.845",
    y: "15.459",
    width: "79.731",
    height: "81.505",
    stdDeviation: "10.109",
  },
  {
    d: "M67.391 42.993c10.132 0 18.346-7.91 18.346-17.666 0-9.757-8.214-17.667-18.346-17.667s-18.346 7.91-18.346 17.667c0 9.757 8.214 17.666 18.346 17.666z",
    fill: "#3186FF",
    x: "29.832",
    y: "-11.552",
    width: "75.117",
    height: "73.758",
    stdDeviation: "9.606",
  },
  {
    d: "M-13.065 40.944c9.33 7.094 22.959 4.869 30.442-4.972 7.483-9.84 5.987-23.569-3.343-30.663C4.704-1.786-8.924.439-16.408 10.28c-7.483 9.84-5.986 23.57 3.343 30.664z",
    fill: "#FBBC04",
    x: "-38.583",
    y: "-16.253",
    width: "78.135",
    height: "78.758",
    stdDeviation: "8.706",
  },
  {
    d: "M34.74 51.43c11.135 7.656 25.896 5.524 32.968-4.764 7.073-10.287 3.779-24.832-7.357-32.488C49.215 6.52 34.455 8.654 27.382 18.94c-7.072 10.288-3.779 24.833 7.357 32.49z",
    fill: "#3186FF",
    x: "8.107",
    y: "-5.966",
    width: "78.877",
    height: "77.539",
    stdDeviation: "7.775",
  },
  {
    d: "M54.984-2.336c2.833 3.852-.808 11.34-8.131 16.727-7.324 5.387-15.557 6.631-18.39 2.78-2.833-3.853.807-11.342 8.13-16.728 7.324-5.387 15.558-6.631 18.39-2.78z",
    fill: "#749BFF",
    x: "13.587",
    y: "-18.488",
    width: "56.272",
    height: "51.81",
    stdDeviation: "6.957",
  },
  {
    d: "M31.727 16.104C43.053 5.598 46.94-8.626 40.41-15.666c-6.53-7.04-21.006-4.232-32.332 6.274s-15.214 24.73-8.683 31.77c6.53 7.04 21.006 4.232 32.332-6.274z",
    fill: "#FC413D",
    x: "-15.526",
    y: "-31.297",
    width: "70.856",
    height: "69.306",
    stdDeviation: "5.876",
  },
  {
    d: "M8.51 53.838c6.732 4.818 14.46 5.55 17.262 1.636 2.802-3.915-.384-10.994-7.116-15.812-6.731-4.818-14.46-5.55-17.261-1.636-2.802 3.915.383 10.994 7.115 15.812z",
    fill: "#FFEE48",
    x: "-14.168",
    y: "20.964",
    width: "55.501",
    height: "51.571",
    stdDeviation: "7.273",
  },
] as const;

function GeminiIcon({ className }: { className: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const maskId = `gemini-mask-${uid}`;
  const gradientId = `gemini-paint-${uid}`;
  const filterId = (index: number) => `gemini-filter-${index}-${uid}`;

  return (
    <svg
      viewBox="0 0 65 65"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <mask
        id={maskId}
        style={{ maskType: "alpha" }}
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="65"
        height="65"
      >
        <path d={GEMINI_PATH} fill="#000" />
        <path d={GEMINI_PATH} fill={`url(#${gradientId})`} />
      </mask>
      <g mask={`url(#${maskId})`}>
        {GEMINI_BLUR_LAYERS.map((layer, index) => (
          <g key={index} filter={`url(#${filterId(index)})`}>
            <path d={layer.d} fill={layer.fill} />
          </g>
        ))}
      </g>
      <defs>
        {GEMINI_BLUR_LAYERS.map((layer, index) => (
          <filter
            key={index}
            id={filterId(index)}
            x={layer.x}
            y={layer.y}
            width={layer.width}
            height={layer.height}
            filterUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
          >
            <feFlood floodOpacity="0" result="BackgroundImageFix" />
            <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
            <feGaussianBlur stdDeviation={layer.stdDeviation} result={`effect1_foregroundBlur_${index}`} />
          </filter>
        ))}
        <linearGradient
          id={gradientId}
          x1="18.447"
          y1="43.42"
          x2="52.153"
          y2="15.004"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#4893FC" />
          <stop offset=".27" stopColor="#4893FC" />
          <stop offset=".777" stopColor="#969DFF" />
          <stop offset="1" stopColor="#BD99FE" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function renderIconByKey(key: ProviderIconKey, className: string) {
  switch (key) {
    case "antigravity":
      return <AntigravityIcon className={className} />;

    case "claude":
      return (
        <svg
          viewBox="0 0 100 100"
          fill="hsl(14.8, 63.1%, 59.6%)"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <path d={CLAUDE_PATH} />
        </svg>
      );

    case "chatgpt":
      return (
        <svg
          viewBox="0 0 2406 2406"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <path d={CHATGPT_BACKGROUND_PATH} fill="#74aa9c" />
          {CHATGPT_PETAL_ANGLES.map((angle) => (
            <path
              key={angle}
              d={CHATGPT_PETAL_PATH}
              fill="#fff"
              transform={angle === 0 ? undefined : `rotate(${angle} 1203 1203)`}
            />
          ))}
        </svg>
      );

    case "gemini":
      return <GeminiIcon className={className} />;

    case "github-copilot":
      return (
        <svg
          viewBox="0 2.5 24 19"
          fill="currentColor"
          fillRule="evenodd"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <path d={COPILOT_PATH} />
        </svg>
      );

    case "cursor":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <path d={CURSOR_PATH} />
        </svg>
      );

    case "custom":
    default:
      return <Bot className={className} aria-hidden="true" />;
  }
}

export function ProviderIcon({ provider, className = "h-4 w-4 shrink-0" }: ProviderIconProps) {
  const iconKey = resolveProviderIconKey(provider);
  return renderIconByKey(iconKey, className);
}
