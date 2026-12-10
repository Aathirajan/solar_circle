// SolarCircle Tailwind preset — use in tailwind.config.js:  presets: [require('./tailwind.preset.js')]
module.exports = {
  theme: {
    extend: {
      colors: {
        brand: {
          900: '#072B1F', 800: '#0A3B2A', 700: '#134D38', 600: '#2F6B4F',
          DEFAULT: '#0A3B2A',
        },
        lime: { 100: '#EAF6C8', 400: '#B8E62E', 500: '#8DBA12', DEFAULT: '#B8E62E' },
        mist: '#F4F8F5',
        line: '#DCE7DF',
        ink: { DEFAULT: '#0A3B2A', muted: '#3D5A4C', 'on-dark': '#FFFFFF', 'on-dark-muted': '#D3E4DA' },
      },
      fontFamily: {
        display: ['Montserrat', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      letterSpacing: { display: '-0.02em' },
      borderRadius: { sm: '6px', md: '10px', lg: '16px' },
      boxShadow: { card: '0 1px 2px rgba(10,59,42,.06), 0 8px 24px rgba(10,59,42,.08)' },
    },
  },
};
