import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

// Luật nghiệp vụ ép bằng lint thay vì dặn trong tài liệu.
// 1. Ngày giờ: quán ở VN nhưng máy chạy app có thể ở múi giờ khác → chỉ src/utils/dateVN.ts được tính ngày giờ.
const VN_DATE_ONLY = [
  {
    selector: 'CallExpression[callee.property.name=/^([gs]et(Date|Day|Month|FullYear|Hours|Minutes)|to(Date|Time)String|toLocale(Date|Time)String)$/]',
    message: 'Tính theo giờ của máy, lệch ngày nếu máy không ở múi giờ VN. Dùng hàm trong src/utils/dateVN.ts.',
  },
  {
    selector: 'CallExpression[callee.property.name=/^(slice|split|substring)$/][callee.object.callee.property.name="toISOString"]',
    message: 'Ngày UTC, trước 7h sáng VN bị lùi 1 ngày. Dùng dateStringVN() trong src/utils/dateVN.ts.',
  },
  {
    selector: ':matches(Literal[value=/T\\d\\d:\\d\\d(:\\d\\d)?(\\.\\d+)?$/], TemplateElement[value.raw=/T\\d\\d:\\d\\d(:\\d\\d)?(\\.\\d+)?$/])',
    message: 'Thiếu múi giờ nên hiểu theo giờ của máy. Dùng parseDayVN() trong src/utils/dateVN.ts.',
  },
]
// 2. Dữ liệu máy chủ: chỉ src/services được gọi supabase.rpc/from (đăng nhập và realtime không tính).
const SERVICES_ONLY = {
  selector: 'MemberExpression[object.name="supabase"][property.name=/^(rpc|from)$/]',
  message: 'Chỉ src/services được đọc ghi dữ liệu máy chủ. Thêm hàm vào service rồi gọi hàm đó.',
}

export default defineConfig([
  globalIgnores(['dist', '.claude', 'node_modules', 'android', 'ios']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: {
        ...globals.browser,
        // Build-time constants injected by vite.config.js `define`
        __APP_UPDATE_LOG__: 'readonly',
      },
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', {
        varsIgnorePattern: '^[A-Z_]',
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
  // TypeScript: chỉ dùng parser TS + các luật react-hooks/unused — kiểu đã do tsc lo, không bật bộ luật
  // type-aware của typescript-eslint (ồn và trùng việc với tsc).
  {
    files: ['**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: {
      parser: tseslint.parser,
      globals: { ...globals.browser, __APP_UPDATE_LOG__: 'readonly' },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        varsIgnorePattern: '^[A-Z_]',
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
  // Khối sau đè khối trước (ESLint thay cả danh sách no-restricted-syntax, không gộp).
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', ...VN_DATE_ONLY, SERVICES_ONLY] },
  },
  {
    files: ['src/services/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...VN_DATE_ONLY] },
  },
  {
    files: ['src/utils/dateVN.ts'],
    rules: { 'no-restricted-syntax': ['error', SERVICES_ONLY] },
  },
  // Node-only configs (vite.config.js, scripts) — allow `process`
  {
    files: ['vite.config.js', 'scripts/**/*.{js,mjs}', 'tests/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
])
