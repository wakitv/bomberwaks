import { defineConfig, loadEnv } from 'vite';

/** A wrong address would only be noticed later, as a page that cannot connect. */
function checkServerAddress(address = ''): void {
  if (!address.trim()) {
    console.warn('\nVITE_SERVER_URL is not set, so this build has no game server to connect to. See README.md.\n');
  } else if (!/^(https?|wss?):\/\/[^/\s]+/.test(address.trim())) {
    throw new Error(`VITE_SERVER_URL must be a full address such as https://bomberwaks.onrender.com, but it is "${address}"`);
  }
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') checkServerAddress(loadEnv(mode, import.meta.dirname).VITE_SERVER_URL);
  return {
    // Relative asset paths, so the build works from any folder. GitHub Pages
    // serves a project at https://<user>.github.io/<repository>/.
    base: './',
    server: { port: 5173, host: true },
    preview: { port: 4173 },
    build: {
      target: 'es2022',
      // Three.js alone is larger than the default warning limit.
      chunkSizeWarningLimit: 900,
    },
  };
});
