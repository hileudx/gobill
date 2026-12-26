import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // Kode lama masih punya ~419 `any` eksplisit. Strict TS sudah
      // aktif; aturan ini warning (bukan off) agar jumlahnya terlihat
      // dan bisa dikurangi bertahap tanpa memblokir lint.
      '@typescript-eslint/no-explicit-any': 'warn',
      // Pola omit-sensitif ({ api_password: _x, ...rest }) dan variabel
      // berawalan _ memang sengaja tidak dipakai.
      '@typescript-eslint/no-unused-vars': ['warn', { varsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  {
    ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts'],
  },
];

export default eslintConfig;
