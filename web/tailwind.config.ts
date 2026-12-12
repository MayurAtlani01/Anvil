import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#0B0D10',
          surface: '#12151A',
          card: '#171B22',
          elevated: '#1D222B',
          border: '#252A34',
          borderHover: '#353C4A',
          accent: '#34D399',
          accentMuted: '#10B981',
          coral: '#FF6B5A',
          text: '#F3F4F6',
          textMuted: '#9CA3AF',
          textDim: '#6B7280',
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
