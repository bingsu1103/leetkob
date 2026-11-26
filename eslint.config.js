import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const backendDependencies = {
  domain: [],
  application: ["domain"],
  infrastructure: ["application", "domain"],
  presentation: ["application", "domain"],
};

const backendLayerRules = Object.entries(backendDependencies).map(
  ([layer, allowed]) => ({
    name: `backend/layers/${layer}`,
    files: [`backend/src/${layer}/**/*.ts`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...Object.keys(backendDependencies)
                  .filter(
                    (other) => other !== layer && !allowed.includes(other),
                  )
                  .map((other) => `**/${other}/**`),
                "**/app.js",
                "**/app-options.js",
                "**/server.js",
                "**/worker.js",
              ],
              message:
                "Keep imports within the layer or point them toward an allowed inner layer.",
            },
            ...(layer === "domain" || layer === "application"
              ? [
                  {
                    regex: "^(?![.]{1,2}/)",
                    message:
                      "Keep the core independent from Nest, Express and Node infrastructure.",
                  },
                ]
              : []),
          ],
        },
      ],
      ...(layer === "domain" || layer === "application"
        ? {
            "no-restricted-syntax": [
              "error",
              {
                selector: "ImportExpression, TSImportType",
                message:
                  "Declare core dependencies with static relative imports.",
              },
            ],
          }
        : {}),
    },
  }),
);

export default tseslint.config(
  {
    ignores: ["coverage/**", "dist/**", "node_modules/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ["**/*.{ts,tsx}"],
  })),
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-floating-promises": "error",
    },
  },
  ...backendLayerRules,
);
