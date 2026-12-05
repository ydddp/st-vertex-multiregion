const regionList = document.getElementById('vertexai_region_suggestions');

if (regionList) {
    const options = [
        ['auto', '自动 · 遇到 429 循环切换地区'],
        ['us', 'US · United States'],
        ['eu', 'EU · European Union'],
    ];
    for (const [region, label] of options) {
        if ([...regionList.options].some(option => option.value === region)) continue;
        const option = new Option(label, region);
        if (region === 'auto') {
            const global = [...regionList.options].find(item => item.value === 'global');
            if (global) {
                global.after(option);
                continue;
            }
        }
        regionList.append(option);
    }
}

const nativePath = '/api/backends/chat-completions/generate';
const pluginPath = '/api/plugins/vertex-multiregion/generate';
const pluginRegions = new Set(['auto', 'us', 'eu']);
const originalFetch = window.fetch;

// Keep SillyTavern's generation events, request headers, abort signal and response parsing.
window.fetch = async function (input, init) {
    const sameOrigin = typeof input === 'string' &&
        (input === nativePath || input === location.origin + nativePath);

    if (sameOrigin && init?.method?.toUpperCase() === 'POST' && typeof init.body === 'string') {
        let body;
        try {
            body = JSON.parse(init.body);
        } catch {
            // Let SillyTavern handle malformed requests through its normal route.
        }

        const region = typeof body?.vertexai_region === 'string' && body.vertexai_region.trim().toLowerCase();
        if (body?.chat_completion_source === 'vertexai' && pluginRegions.has(region)) {
            const response = await originalFetch.call(this, pluginPath, init);
            if (!response.headers.has('X-ST-Vertex-Multiregion') && (response.status === 404 || response.ok)) {
                return Response.json({
                    error: { message: 'Vertex AI 多地区服务端插件未加载。请在酒馆服务器安装插件，启用 enableServerPlugins 后重启。' },
                }, { status: 503 });
            }
            return response;
        }
    }

    return originalFetch.call(this, input, init);
};
