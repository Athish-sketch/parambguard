/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
      },
      colors: {
        forest: {
          950: '#0f291e',
          900: '#1b4332',
          800: '#23533d',
          700: '#2d6a4f',
          600: '#40916c',
          500: '#52b788',
          100: '#e8f3ec',
          50: '#f4f7f2',
        },
        bark: {
          700: '#7c4a21',
          600: '#9c5d28',
          100: '#fef3c7',
        },
      },
    },
  },
  plugins: [],
};
