import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Dữ liệu từ Neon trả về dạng động; app dùng kiểu Any cho các bản ghi này.
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
];
export default eslintConfig;
