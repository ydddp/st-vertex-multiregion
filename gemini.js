// Vertex AI request/response adaptation based on SillyTavern's Google chat backend (AGPL-3.0).
import { GEMINI_SAFETY, VERTEX_SAFETY } from '../../src/constants.js';
import {
    calculateGoogleBudgetTokens,
    convertGooglePrompt,
    getPromptNames,
    postProcessPrompt,
} from '../../src/prompt-converters.js';
import { flattenSchema } from '../../src/util.js';

const imageModels = new Set([
    'gemini-2.0-flash-exp',
    'gemini-2.0-flash-exp-image-generation',
    'gemini-2.0-flash-preview-image-generation',
    'gemini-2.5-flash-image-preview',
    'gemini-2.5-flash-image',
    'gemini-3-pro-image',
    'gemini-3.1-flash-image',
]);

const noSearchModels = new Set([
    'gemini-2.0-flash-lite',
    'gemini-2.0-flash-lite-001',
    'gemini-2.0-flash-lite-preview-02-05',
    'gemini-robotics-er-1.5-preview',
]);

function getTools(body, allowSearch) {
    const declarations = [];
    const customTools = [];
    for (const tool of Array.isArray(body.tools) ? body.tools : []) {
        if (tool.type === 'function') {
            const { parameters, ...declaration } = tool.function;
            const { $schema, ...schema } = parameters ?? {};
            if (parameters && !(schema.properties && Object.keys(schema.properties).length === 0)) {
                declaration.parameters = schema;
            }
            declarations.push(declaration);
        } else if (tool[tool.type]) {
            customTools.push({ [tool.type]: tool[tool.type] });
        }
    }
    if (declarations.length) {
        return [{ function_declarations: declarations }];
    }
    if (body.enable_web_search && allowSearch) {
        customTools.push({ google_search: {} });
    }
    return customTools;
}

function getFunctionCallingConfig(choice) {
    switch (choice) {
        case 'none': return { mode: 'NONE' };
        case 'auto': return { mode: 'AUTO' };
        case 'required': return { mode: 'ANY' };
    }
    if (choice?.function?.name) {
        return { mode: 'ANY', allowedFunctionNames: [choice.function.name] };
    }
}

export function buildGeminiBody(request) {
    const body = request.body;
    const model = body.model;
    const imageGeneration = body.request_images && imageModels.has(model);
    const gemma = /gemma-3/.test(model);
    const useSystemPrompt = Boolean(body.use_sysprompt && !gemma && !imageGeneration);
    const names = getPromptNames(request);
    const messages = body.custom_prompt_post_processing
        ? postProcessPrompt(body.messages, body.custom_prompt_post_processing, names)
        : body.messages;
    const prompt = convertGooglePrompt(messages, model, useSystemPrompt, names);
    const schema = body.json_schema?.value;
    const generationConfig = {
        maxOutputTokens: body.max_tokens,
        seed: body.seed,
        responseMimeType: body.responseMimeType ?? (body.json_schema ? 'application/json' : undefined),
        responseSchema: body.responseSchema ?? (schema ? flattenSchema(schema, 'vertexai') : schema),
    };

    if (!/gemini-3\.[67]-flash|gemini-3\.5-flash-lite/.test(model)) {
        generationConfig.candidateCount = 1;
        generationConfig.temperature = body.temperature;
        generationConfig.topP = body.top_p;
        generationConfig.topK = body.top_k || undefined;
    }
    if (Array.isArray(body.stop) && body.stop.length) {
        generationConfig.stopSequences = body.stop;
    }

    if (imageGeneration) {
        generationConfig.responseModalities = ['text', 'image'];
        const imageConfig = {};
        if (body.request_image_aspect_ratio) {
            imageConfig.aspectRatio = body.request_image_aspect_ratio;
        }
        if (body.request_image_resolution && /^gemini-3/.test(model)) {
            imageConfig.imageSize = body.request_image_resolution;
        }
        if (Object.keys(imageConfig).length) {
            generationConfig.imageConfig = imageConfig;
        }
    }

    if ((/^gemini-2\.5-(flash|pro)/.test(model) && !/-image(-preview)?$/.test(model)) ||
        /^gemini-3[.\d]*-(flash|pro)/.test(model)) {
        const budget = calculateGoogleBudgetTokens(body.max_tokens, String(body.reasoning_effort), model);
        generationConfig.thinkingConfig = { includeThoughts: budget !== 0 && Boolean(body.include_reasoning) };
        if (Number.isInteger(budget)) {
            generationConfig.thinkingConfig.thinkingBudget = budget;
        }
        if (typeof budget === 'string' && budget.length) {
            generationConfig.thinkingConfig.thinkingLevel = budget;
        }
    }

    const payload = {
        contents: prompt.contents,
        safetySettings: [...GEMINI_SAFETY, ...VERTEX_SAFETY],
        generationConfig,
    };
    if (useSystemPrompt && prompt.system_instruction?.parts?.length) {
        payload.systemInstruction = prompt.system_instruction;
    }

    if (!gemma && !imageGeneration) {
        const tools = getTools(body, !model.includes('learnlm') && !noSearchModels.has(model));
        if (tools.length) {
            payload.tools = tools;
            const functionCallingConfig = getFunctionCallingConfig(body.tool_choice);
            if (functionCallingConfig) {
                payload.toolConfig = { functionCallingConfig };
            }
        }
    }

    return payload;
}

export function parseGeminiReply(data) {
    const candidate = data.candidates?.[0];
    if (!candidate) {
        const reason = data.promptFeedback?.blockReason;
        return { error: { message: reason ? `Vertex AI blocked the prompt (${reason}).` : 'Vertex AI returned no candidate.' } };
    }

    const responseContent = candidate.content ?? candidate.output;
    const parts = candidate.content?.parts ?? [];
    const text = typeof responseContent === 'string'
        ? responseContent
        : responseContent?.parts?.filter(part => !part.thought).map(part => part.text).join('\n\n');
    if (!text && !parts.some(part => part.functionCall || part.inlineData)) {
        return { error: { message: 'Vertex AI returned an empty candidate.' } };
    }
    return { choices: [{ message: { content: text } }], responseContent };
}
