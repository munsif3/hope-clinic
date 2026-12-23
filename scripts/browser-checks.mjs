import { createServer } from 'vite';
import { node } from './process.mjs';

process.env.VITE_USE_EMULATORS = 'true';
const server = await createServer({
    server: {
        host: '127.0.0.1', port: 15179, strictPort: true,
        watch: { ignored: ['**/.local-test/**'] },
    },
});

try {
    await server.listen();
    await node('node_modules/@playwright/test/cli.js', ['test'], {
        env: { ...process.env, PLAYWRIGHT_EXTERNAL_SERVER: 'true' },
    });
} finally {
    await server.close();
}
