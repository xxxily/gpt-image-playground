import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const tauriRestrictedImportPattern = {
  group: ["@tauri-apps/*"],
  message:
    "Direct @tauri-apps/* imports are forbidden outside src/lib/desktop-runtime.ts. Use helpers from @/lib/desktop-runtime instead.",
};

const componentsReverseWorkbenchImportPattern = {
  group: [
    "@/features/workbench/page",
    "@/features/workbench/page/*",
    "../features/workbench/page",
    "../features/workbench/page/*",
    "../../features/workbench/page",
    "../../features/workbench/page/*",
    "../../../features/workbench/page",
    "../../../features/workbench/page/*",
  ],
  message:
    "src/components/** must not import from features/workbench/page/*. Pass state and callbacks downward instead.",
};

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      ".next-desktop-stage/**",
      ".next-desktop-out-tmp/**",
      "out/**",
      "src-tauri/target/**",
      "node_modules/**",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "react-hooks/immutability": "error",
      "react-hooks/incompatible-library": "error",
      "react-hooks/preserve-manual-memoization": "error",
      "react-hooks/purity": "error",
      "react-hooks/refs": "error",
      "react-hooks/set-state-in-effect": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/lib/desktop-runtime.ts",
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
      "src/__tests__/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [tauriRestrictedImportPattern],
        },
      ],
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    ignores: [
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
      "src/__tests__/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            tauriRestrictedImportPattern,
            componentsReverseWorkbenchImportPattern,
          ],
        },
      ],
    },
  },
  {
    files: ["src/{app,components,features}/**/*.{ts,tsx}"],
    ignores: [
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
      "src/__tests__/**/*.{ts,tsx}",
    ],
    rules: {
      "max-lines": [
        "warn",
        {
          max: 600,
          skipBlankLines: true,
          skipComments: true,
        },
      ],
    },
  },
];

export default eslintConfig;
