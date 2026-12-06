// Tailwind via PostCSS works with both Turbopack (dev) and webpack (production
// build). The Turbopack-only loader crashed on Hostinger, whose build sandbox
// kills the separate Node process Turbopack starts to run CSS loaders.
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
