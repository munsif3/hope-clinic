import { node } from './process.mjs';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
await node('tests/seed-demo.mjs');
await node('--test', ['--test-concurrency=1',
    'tests/saveVisit.integration.mjs', 'tests/visitDrafts.integration.mjs',
    'tests/dispensing.integration.mjs', 'tests/scheduling.integration.mjs',
]);
await node('scripts/browser-checks.mjs');
