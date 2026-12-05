import { pipeline } from 'node:stream/promises';
import fetch from 'node-fetch';

import { generateJWTToken, getProjectIdFromServiceAccount } from '../../src/endpoints/google.js';
import { readSecret, SECRET_KEYS } from '../../src/endpoints/secrets.js';
import { buildGeminiBody, parseGeminiReply } from './gemini.js';

const hosts = new Map([
    ['global', 'aiplatform.googleapis.com'],
    ['us', 'aiplatform.us.rep.googleapis.com'],
    ['eu', 'aiplatform.eu.rep.googleapis.com'],
]);
const autoRegions = ['global', 'us', 'eu'];
const maxRememberedRoutes = 1000;

export const info = {
    id: 'vertex-multiregion',
    name: 'Vertex AI Multi-region',
    description: 'Vertex AI US and EU multi-region chat completions for SillyTavern.',
};

function errorResponse(response, status, message) {
    return response.status(status).json({ error: { message } });
}

async function readUpstreamError(upstream, signal) {
    const data = await upstream.json().catch(() => null);
    signal.throwIfAborted();
    const message = data?.error?.message;
    return typeof message === 'string' && message
        ? message
        : `Vertex AI returned HTTP ${upstream.status}.`;
}

async function authenticate(serviceAccount, signal) {
    const assertion = await generateJWTToken(serviceAccount);
    const result = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        redirect: 'error',
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
        }),
        signal,
    });
    if (!result.ok) {
        throw new Error(`OAuth HTTP ${result.status}`);
    }
    const { access_token } = await result.json();
    if (typeof access_token !== 'string' || !access_token) {
        throw new Error('OAuth response did not contain an access token');
    }
    return access_token;
}

export function init(router) {
    const lastSuccessfulRegion = new Map();

    router.post('/generate', async (request, response) => {
        response.setHeader('X-ST-Vertex-Multiregion', '1');
        if (!request.user?.directories) {
            return errorResponse(response, 403, 'SillyTavern login is required.');
        }

        const body = request.body;
        const region = typeof body?.vertexai_region === 'string' && body.vertexai_region.trim().toLowerCase();
        if (body?.chat_completion_source !== 'vertexai' || !['auto', 'us', 'eu'].includes(region)) {
            return errorResponse(response, 400, 'This route requires Google Vertex AI with region auto, us, or eu.');
        }
        if (body.vertexai_auth_mode !== 'full' || body.reverse_proxy) {
            return errorResponse(response, 400, 'Vertex AI auto/us/eu requires Full (Service Account) mode and an empty Reverse Proxy URL.');
        }
        if (typeof body.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(body.model) ||
            !Array.isArray(body.messages)) {
            return errorResponse(response, 400, 'A Vertex AI model ID and a messages array are required.');
        }

        const controller = new AbortController();
        response.once('close', () => {
            if (!response.writableFinished) controller.abort();
        });
        const { signal } = controller;

        let payload;
        try {
            payload = buildGeminiBody(request);
        } catch {
            return errorResponse(response, 400, 'Could not convert the chat completion request to a Vertex AI request.');
        }

        let projectId;
        let serviceAccount;
        try {
            const secret = readSecret(request.user.directories, SECRET_KEYS.VERTEXAI_SERVICE_ACCOUNT, body.secret_id);
            if (!secret) {
                return errorResponse(response, 400, 'Save your Service Account JSON in SillyTavern first.');
            }
            serviceAccount = JSON.parse(secret);
            projectId = getProjectIdFromServiceAccount(serviceAccount);
        } catch {
            return errorResponse(response, 400, 'Could not read the Vertex AI service account or its project ID.');
        }

        let token;
        try {
            token = await authenticate(serviceAccount, signal);
        } catch {
            if (!signal.aborted) {
                return errorResponse(response, 502, 'Google OAuth failed to authenticate the Vertex AI service account.');
            }
            return;
        }

        const stream = Boolean(body.stream);
        const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
        const routeKey = region === 'auto'
            ? JSON.stringify([request.user.directories.root, projectId, serviceAccount.client_email, body.model])
            : null;
        const start = autoRegions.indexOf(lastSuccessfulRegion.get(routeKey) ?? 'global');
        const regions = routeKey
            ? [...autoRegions.slice(start), ...autoRegions.slice(0, start)]
            : [region];
        const init = {
            method: 'POST',
            redirect: 'error',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(payload),
            signal,
        };

        try {
            let upstream;
            let first429;
            const attempted = [];
            for (const location of regions) {
                signal.throwIfAborted();
                const url = `https://${hosts.get(location)}/v1/projects/${encodeURIComponent(projectId)}/locations/${location}/publishers/google/models/${body.model}:${action}`;
                attempted.push(location);
                response.setHeader('X-ST-Vertex-Regions', attempted.join('>'));
                upstream = await fetch(url, init);

                if (first429 !== undefined && (upstream.status === 400 || upstream.status === 404)) {
                    upstream.body?.destroy();
                    return errorResponse(response, 429, first429);
                }
                if (upstream.status !== 429 || attempted.length === regions.length) {
                    break;
                }
                if (first429 === undefined) {
                    first429 = await readUpstreamError(upstream, signal);
                } else {
                    upstream.body?.destroy();
                }
            }

            if (!upstream.ok) {
                // A 401 on the same-origin route can clear the browser's HTTP Basic credentials.
                const status = upstream.status === 401 ? 400 : upstream.status;
                return errorResponse(response, status, await readUpstreamError(upstream, signal));
            }

            if (stream) {
                response.setHeader('Content-Type', 'text/event-stream');
                response.setHeader('Cache-Control', 'no-cache, no-transform');
                response.flushHeaders();
                await pipeline(upstream.body, response, { signal });
            } else {
                const reply = parseGeminiReply(await upstream.json());
                if (reply.error) return response.json(reply);
                response.json(reply);
            }

            if (routeKey && !signal.aborted) {
                lastSuccessfulRegion.delete(routeKey);
                lastSuccessfulRegion.set(routeKey, attempted.at(-1));
                if (lastSuccessfulRegion.size > maxRememberedRoutes) {
                    lastSuccessfulRegion.delete(lastSuccessfulRegion.keys().next().value);
                }
            }
        } catch {
            if (!signal.aborted && !response.headersSent) {
                return errorResponse(response, 502, 'Could not complete the request to the Vertex AI multi-region endpoint.');
            }
        }
    });
}
