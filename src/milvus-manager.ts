/**
 * Milvus 多连接管理器
 * 持有所有命名 Milvus 连接实例，提供按名称获取连接的能力
 */

import { MilvusConnectionConfig, MilvusConnectionInfo, DEFAULT_DATABASE } from './types.js';
import { MilvusClientWrapper } from './milvus/milvus-client.js';

export class MilvusManager {
    private connections: Map<string, MilvusClientWrapper> = new Map();
    private configs: Map<string, MilvusConnectionConfig> = new Map();

    constructor(connectionConfigs: MilvusConnectionConfig[]) {
        for (const config of connectionConfigs) {
            if (this.connections.has(config.name)) {
                throw new Error(`Duplicate Milvus connection name: "${config.name}"`);
            }
            const client = new MilvusClientWrapper(config);
            this.connections.set(config.name, client);
            this.configs.set(config.name, config);
        }
    }

    /**
     * 初始化所有连接（等待连接就绪）
     */
    public async initializeAll(): Promise<void> {
        const initPromises: Promise<void>[] = [];
        for (const [name, client] of this.connections.entries()) {
            initPromises.push(
                client.connect().catch((err) => {
                    console.error(`Failed to connect to Milvus "${name}": ${err.message}`);
                    throw err;
                })
            );
        }
        await Promise.all(initPromises);
    }

    /**
     * 获取指定名称的 Milvus 连接实例
     * @throws 连接名称不存在时抛出错误
     */
    public getConnection(name: string): MilvusClientWrapper {
        const client = this.connections.get(name);
        if (!client) {
            const available = Array.from(this.connections.keys()).join(', ');
            throw new Error(
                `Milvus connection "${name}" not found. Available connections: [${available}]`
            );
        }
        return client;
    }

    /**
     * 获取指定连接的配置信息
     */
    public getConnectionConfig(name: string): MilvusConnectionConfig {
        const config = this.configs.get(name);
        if (!config) {
            throw new Error(`Milvus connection config "${name}" not found.`);
        }
        return config;
    }

    /**
     * 返回所有连接的脱敏信息（不含密码）
     */
    public getAllConnectionInfos(): MilvusConnectionInfo[] {
        const result: MilvusConnectionInfo[] = [];
        for (const config of this.configs.values()) {
            const info: MilvusConnectionInfo = {
                name: config.name,
                address: config.address,
                database: config.database ?? DEFAULT_DATABASE,
            };
            if (config.description) {
                info.description = config.description;
            }
            result.push(info);
        }
        return result;
    }

    /**
     * 关闭所有连接
     */
    public async closeAll(): Promise<void> {
        const closePromises: Promise<void>[] = [];
        for (const client of this.connections.values()) {
            closePromises.push(client.close());
        }
        await Promise.all(closePromises);
    }
}
