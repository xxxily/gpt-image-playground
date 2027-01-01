import { createTaskServiceServer } from './server.js';

const rawHost = process.env.TASK_SERVICE_HOST || process.env.HOST || '127.0.0.1';
const host = rawHost.trim() || '127.0.0.1';
const parsedPort = Number.parseInt(process.env.TASK_SERVICE_PORT ?? '8787', 10);
const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8787;
const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
const baseUrl = process.env.TASK_SERVICE_BASE_URL ?? `http://${displayHost}:${port}`;
const assetRootDir = process.env.TASK_SERVICE_ASSET_ROOT_DIR || undefined;

const server = createTaskServiceServer({ baseUrl, assetRootDir });

server.listen(port, host, () => {
    console.log(`gpt-image-task-service listening on http://${host}:${port} (baseUrl=${baseUrl})`);
});

process.on('SIGTERM', () => {
    server.close(() => {
        process.exit(0);
    });
});
