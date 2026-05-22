import stylistic from "@stylistic/eslint-plugin";
import jsdoc from "eslint-plugin-jsdoc";

export default [
  stylistic.configs["disable-legacy"],
  jsdoc.configs['flat/recommended'],
  {
    ignores: [
      "**/node_modules/",
      //"test/",
      "docs-output/",
      "benchmark/",
      "coverage/",
      "dev-scripts/",
      "scripts/",
    ],
  },
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module"
    },
    plugins: {
      "@stylistic": stylistic,
      jsdoc
    },
    rules: {
      // Disable semicolon style enforcement - not enforcing style preferences
      "prefer-const": 1,
      "no-unexpected-multiline": "error", // Catch actual ASI hazards
      "jsdoc/tag-lines": 0,
      "jsdoc/reject-any-time": 0,
      "jsdoc/reject-any-type": 0,
      "jsdoc/require-param-description": 0,
      "jsdoc/require-property-description": 0,
      "jsdoc/require-returns-description": 0,
      "jsdoc/require-returns-check": 0,
      "jsdoc/no-undefined-types": ["error", {"definedTypes": ["IteratorObject", "PromiseLike", "AbortController", "AbortSignal"]}],
      "jsdoc/require-jsdoc": [1, {publicOnly: true, minLineCount: 2}],
      "jsdoc/no-defaults": 0,
      // `Function` is intentionally used in module typedefs to represent "any constructable
      // class with .prototype/.name introspection" — narrower constructor signatures don't
      // model `.name` or other Function members the manager reads.
      "jsdoc/reject-function-type": 0
    },
  },
];
