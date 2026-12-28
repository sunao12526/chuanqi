import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0d0b0a',
        bronze: '#b88a44',
        crimson: '#9e1c1c',
      },
    },
  },
  plugins: [],
} satisfies Config;
