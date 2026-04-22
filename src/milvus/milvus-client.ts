/**
 * Milvus SDK 封装层
 * 对 @zilliz/milvus2-sdk-node 的 MilvusClient 进行轻量封装
 * 提供业务语义明确的方法
 */

import { MilvusClient, DataType } from '@zilliz/milvus2-sdk-node';
import {
    MilvusConnectionConfig,
    CreateCollectionParams,
    MilvusDataType,
    VECTOR_DATA_TYPES,
    DEFAULT_DATABASE,
} from '../types.js';

/**
 * MilvusDataType 字符串枚举到 SDK DataType 数字枚举的映射
 */
const DATA_TYPE_MAP: Record<MilvusDataType, DataType> = {
    [MilvusDataType.BOOL]: DataType.Bool,
    [MilvusDataType.INT8]: DataType.Int8,
    [MilvusDataType.INT16]: DataType.Int16,
    [MilvusDataType.INT32]: DataType.Int32,
    [MilvusDataType.INT64]: DataType.Int64,
    [MilvusDataType.FLOAT]: DataType.Float,
    [MilvusDataType.DOUBLE]: DataType.Double,
    [MilvusDataType.VARCHAR]: DataType.VarChar,
    [MilvusDataType.JSON]: DataType.JSON,
    [MilvusDataType.ARRAY]: DataType.Array,
    [MilvusDataType.FLOAT_VECTOR]: DataType.FloatVector,
    [MilvusDataType.BINARY_VECTOR]: DataType.BinaryVector,
    [MilvusDataType.FLOAT16_VECTOR]: DataType.Float16Vector,
    [MilvusDataType.BFLOAT16_VECTOR]: DataType.BFloat16Vector,
    [MilvusDataType.SPARSE_FLOAT_VECTOR]: DataType.SparseFloatVector,
};

export class MilvusClientWrapper {
    private client: MilvusClient;
    private readonly connectionConfig: MilvusConnectionConfig;

    constructor(config: MilvusConnectionConfig) {
        this.connectionConfig = config;
        this.client = new MilvusClient({
            address: config.address,
            username: config.username,
            password: config.password,
            database: config.database ?? DEFAULT_DATABASE,
        });
    }

    /**
     * 等待连接就绪
     */
    public async connect(): Promise<void> {
        await this.client.connectPromise;
    }

    // ===== Collection 管理 =====

    /**
     * 列出所有 Collection
     */
    public async listCollections(): Promise<any> {
        const result = await this.client.showCollections();
        return result;
    }

    /**
     * 获取 Collection 的详细信息（schema、索引、统计）
     */
    public async describeCollection(collectionName: string): Promise<any> {
        const description = await this.client.describeCollection({
            collection_name: collectionName,
        });

        // 获取统计信息（行数等）
        let statistics: any = null;
        try {
            statistics = await this.client.getCollectionStatistics({
                collection_name: collectionName,
            });
        } catch {
            // 统计信息获取失败不影响主流程
        }

        return {
            ...description,
            statistics,
        };
    }

    /**
     * 创建 Collection
     * 自动为向量字段创建 AUTOINDEX 并加载 Collection
     */
    public async createCollection(params: CreateCollectionParams): Promise<any> {
        // 构建字段列表
        const fields = params.fields.map((field) => {
            const sdkDataType = DATA_TYPE_MAP[field.dataType];
            if (sdkDataType === undefined) {
                throw new Error(
                    `Unsupported data type: "${field.dataType}". Supported types: ${Object.values(MilvusDataType).join(', ')}`
                );
            }

            const fieldDef: any = {
                name: field.name,
                data_type: sdkDataType,
                is_primary_key: field.isPrimaryKey ?? false,
                autoID: field.autoId ?? false,
                description: field.description ?? '',
            };

            // 向量字段需要 dim 参数
            if (VECTOR_DATA_TYPES.has(field.dataType) && field.dimension) {
                fieldDef.dim = field.dimension;
            }

            // VarChar 需要 max_length 参数
            if (field.dataType === MilvusDataType.VARCHAR && field.maxLength) {
                fieldDef.max_length = field.maxLength;
            }

            return fieldDef;
        });

        // 创建 Collection
        const createResult = await this.client.createCollection({
            collection_name: params.collectionName,
            description: params.description ?? '',
            fields,
        });

        // 自动为向量字段创建 AUTOINDEX
        const vectorFields = params.fields.filter((f) => VECTOR_DATA_TYPES.has(f.dataType));
        for (const vectorField of vectorFields) {
            await this.client.createIndex({
                collection_name: params.collectionName,
                field_name: vectorField.name,
                index_type: 'AUTOINDEX',
                metric_type: 'COSINE',
            });
        }

        // 自动加载 Collection 使其可搜索
        await this.client.loadCollection({
            collection_name: params.collectionName,
        });

        return createResult;
    }

    /**
     * 删除 Collection
     */
    public async dropCollection(collectionName: string): Promise<any> {
        return this.client.dropCollection({
            collection_name: collectionName,
        });
    }

    // ===== 数据操作 =====

    /**
     * 插入数据
     * @param collectionName Collection 名称
     * @param data 数据数组，每项为一个包含各字段值的对象
     */
    public async insert(collectionName: string, data: Record<string, any>[]): Promise<any> {
        return this.client.insert({
            collection_name: collectionName,
            data,
        });
    }

    /**
     * 按过滤表达式删除实体
     * @param collectionName Collection 名称
     * @param filter Milvus 过滤表达式，如 'id in [1, 2, 3]'
     */
    public async deleteEntities(collectionName: string, filter: string): Promise<any> {
        return this.client.delete({
            collection_name: collectionName,
            filter,
        });
    }

    // ===== 搜索与查询 =====

    /**
     * 向量搜索
     * @param collectionName Collection 名称
     * @param vector 搜索向量
     * @param topK 返回条数
     * @param options 可选参数（filter、outputFields）
     */
    public async search(
        collectionName: string,
        vector: number[],
        topK: number,
        options?: {
            filter?: string;
            outputFields?: string[];
        }
    ): Promise<any> {
        const searchParams: any = {
            collection_name: collectionName,
            data: [vector],
            limit: topK,
        };

        if (options?.filter) {
            searchParams.filter = options.filter;
        }

        if (options?.outputFields && options.outputFields.length > 0) {
            searchParams.output_fields = options.outputFields;
        }

        return this.client.search(searchParams);
    }

    /**
     * 标量条件查询（不涉及向量）
     * @param collectionName Collection 名称
     * @param filter Milvus 过滤表达式
     * @param outputFields 要返回的字段列表
     * @param limit 最大返回条数
     */
    public async query(
        collectionName: string,
        filter: string,
        outputFields?: string[],
        limit?: number
    ): Promise<any> {
        const queryParams: any = {
            collection_name: collectionName,
            filter,
        };

        if (outputFields && outputFields.length > 0) {
            queryParams.output_fields = outputFields;
        }

        if (limit !== undefined) {
            queryParams.limit = limit;
        }

        return this.client.query(queryParams);
    }

    /**
     * 关闭连接
     */
    public async close(): Promise<void> {
        await this.client.closeConnection();
    }
}
