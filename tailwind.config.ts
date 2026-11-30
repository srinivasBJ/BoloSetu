import type { Config } from 'tailwindcss';

export default {
  content: ['./client/index.html', './client/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Core CSSS + BoloSetu Editorial Palette (#FDFCF2 cream + #DCDAED lavender + ink black)
        paper: '#FDFCF2',
        cream: '#FDFCF2',
        surface: '#FFFFFF',
        lavender: {
          DEFAULT: '#DCDAED',
          light: '#ECEAF6',
          muted: '#C8C5DE',
        },
        subtle: '#ECEAF6',
        ink: {
          DEFAULT: '#141418',
          muted: '#434354',
          subtle: '#5A5A6E',
        },
        border: {
          DEFAULT: '#CFCCE0',
          strong: '#141418',
        },
        accent: {
          teal: '#0F766E',
          tealHover: '#0D5E58',
          forest: '#0F4A40',
          royal: '#24298E',
          royalHover: '#1B2075',
          saffron: '#D13B3B',
          coral: '#E54D4D',
        },
      },
      fontFamily: {
        sans: [
          'Plus Jakarta Sans',
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Noto Sans Telugu',
          'Noto Sans Devanagari',
          'Noto Sans Gujarati',
          'sans-serif',
        ],
        mono: [
          'JetBrains Mono',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      boxShadow: {
        crisp: '0 2px 0 0 #141418',
        'crisp-sm': '0 1px 0 0 rgba(20, 20, 24, 0.85)',
        soft: '0 8px 24px -10px rgba(36, 41, 142, 0.14)',
      },
    },
  },
  plugins: [],
} satisfies Config;
