import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0E14',
        surface: '#131822',
        line: '#222B3A',
        gold: { DEFAULT: '#D4AF37', amber: '#F59E0B' },
        bull: '#10B981',
        bear: '#DC2626',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}

export default config
