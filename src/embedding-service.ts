/**
 * Embedding 服务封装
 * 通过 OpenAI 兼容端点将文本转换为向量
 * 支持通义千问 text-embedding-v4 等模型
 */

import {
    EmbeddingConfig,
    EmbeddingApiResponse,
    EMBEDDING_MAX_BATCH_SIZE,
    EMBEDDING_REQUEST_TIMEOUT_MS,
} from './types.js';

export class EmbeddingService {
    private readonly config: EmbeddingConfig;

    constructor(config: EmbeddingConfig) {
        this.config = config;
    }

    /**
     * 单条文本转向量
     * @param text 输入文本
     * @returns 向量数组
     */
    public async embedText(text: string): Promise<number[]> {
        const results = await this.callEmbeddingApi([text]);
        return results[0];
    }

    /**
     * 批量文本转向量
     * 通义千问单次最多 10 条，超过时自动分批调用
     * @param texts 输入文本数组
     * @returns 向量数组列表
     */
    public async embedTexts(texts: string[]): Promise<number[][]> {
        if (texts.length === 0) {
            return [];
        }

        // 按最大批次大小分批
        const allResults: number[][] = [];
        for (let i = 0; i < texts.length; i += EMBEDDING_MAX_BATCH_SIZE) {
            const batch = texts.slice(i, i + EMBEDDING_MAX_BATCH_SIZE);
            const batchResults = await this.callEmbeddingApi(batch);
            allResults.push(...batchResults);
        }

        return allResults;
    }

    /**
     * 调用 OpenAI 兼容的 Embedding API
     * @param input 文本数组（单次不超过 EMBEDDING_MAX_BATCH_SIZE 条）
     * @returns 向量数组列表
     */
    private async callEmbeddingApi(input: string[]): Promise<number[][]> {
        const url = `${this.config.baseUrl.replace(/\/+$/, '')}/embeddings`;

        const requestBody = {
            model: this.config.model,
            input,
            dimensions: this.config.dimensions,
        };

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), EMBEDDING_REQUEST_TIMEOUT_MS);

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.config.apiKey}`,
                },
                body: JSON.stringify(requestBody),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorBody = await response.text();
                throw new Error(
                    `Embedding API request failed with status ${response.status}: ${errorBody}`
                );
            }

            const responseData = (await response.json()) as EmbeddingApiResponse;

            if (!responseData.data || responseData.data.length === 0) {
                throw new Error('Embedding API returned empty data');
            }

            // 按 index 排序确保顺序正确
            const sorted = responseData.data.sort((a, b) => a.index - b.index);
            return sorted.map((item) => item.embedding);
        } catch (error: any) {
            if (error.name === 'AbortError') {
                throw new Error(
                    `Embedding API request timed out after ${EMBEDDING_REQUEST_TIMEOUT_MS}ms`
                );
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
        }
    }
}
