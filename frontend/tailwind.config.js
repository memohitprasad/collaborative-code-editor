/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        editor: {
          bg: 'var(--bg)',
          sidebar: 'var(--panel)',
          border: 'var(--edge)',
          text: 'var(--ink)',
          accent: 'var(--accent)',
          green: 'var(--good)',
          red: 'var(--error)',
          yellow: 'var(--warning)',
        }
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
}
