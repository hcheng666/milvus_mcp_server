/**
 * Milvus MCP Server 类型定义
 */

// ===== Milvus 数据类型枚举 =====

/**
 * Milvus 支持的字段数据类型
 * 对齐 @zilliz/milvus2-sdk-node 的 DataType 枚举
 */
export enum MilvusDataType {
    BOOL = 'Bool',
    INT8 = 'Int8',
    INT16 = 'Int16',
    INT32 = 'Int32',
    INT64 = 'Int64',
    FLOAT = 'Float',
    DOUBLE = 'Double',
    VARCHAR = 'VarChar',
    JSON = 'JSON',
    ARRAY = 'Array',
    FLOAT_VECTOR = 'FloatVector',
    BINARY_VECTOR = 'BinaryVector',
    FLOAT16_VECTOR = 'Float16Vector',
    BFLOAT16_VECTOR = 'BFloat16Vector',
    SPARSE_FLOAT_VECTOR = 'SparseFloatVector',
}

/**
 * 向量类型集合，用于快速判断某个 dataType 是否为向量类型
 */
export const VECTOR_DATA_TYPES = new Set<string>([
    MilvusDataType.FLOAT_VECTOR,
    MilvusDataType.BINARY_VECTOR,
    MilvusDataType.FLOAT16_VECTOR,
    MilvusDataType.BFLOAT16_VECTOR,
    MilvusDataType.SPARSE_FLOAT_VECTOR,
]);

// ===== 配置文件接口 =====

/**
 * 单个 Milvus 连接配置
 */
export interface MilvusConnectionConfig {
    /** 连接的唯一标识名称 */
    name: string;
    /** Milvus 服务地址，格式 host:port */
    address: string;
    /** 用户名 */
    username: string;
    /** 密码 */
    password: string;
    /** 数据库名称，默认 "default" */
    database?: string;
    /** 连接的业务描述，帮助大模型理解该实例的用途 */
    description?: string;
}

/**
 * Embedding 服务配置（OpenAI 兼容端点）
 */
export interface EmbeddingConfig {
    /** OpenAI 兼容 API 的基础 URL */
    baseUrl: string;
    /** API Key */
    apiKey: string;
    /** 模型名称，如 "text-embedding-v4" */
    model: string;
    /** 输出向量维度 */
    dimensions: number;
}

/**
 * 配置文件的顶层结构
 */
export interface MilvusAppConfig {
    connections: MilvusConnectionConfig[];
    embedding: EmbeddingConfig;
}

/**
 * 脱敏后的连接信息（不含密码），用于返回给模型
 */
export interface MilvusConnectionInfo {
    name: string;
    address: string;
    database: string;
    description?: string;
}

// ===== 工具参数接口 =====

/**
 * create_collection 工具中的字段定义
 */
export interface FieldSchema {
    /** 字段名称 */
    name: string;
    /** 字段数据类型 */
    dataType: MilvusDataType;
    /** 是否为主键 */
    isPrimaryKey?: boolean;
    /** 是否自动生成 ID */
    autoId?: boolean;
    /** 向量维度（向量字段必填） */
    dimension?: number;
    /** VarChar 最大长度（VarChar 字段必填） */
    maxLength?: number;
    /** 字段描述 */
    description?: string;
}

/**
 * create_collection 工具的完整输入参数
 */
export interface CreateCollectionParams {
    /** Collection 名称 */
    collectionName: string;
    /** Collection 描述 */
    description?: string;
    /** 字段定义列表 */
    fields: FieldSchema[];
}

// ===== Embedding API 响应接口 =====

/**
 * OpenAI 兼容 Embedding API 的响应数据项
 */
export interface EmbeddingResponseData {
    object: string;
    index: number;
    embedding: number[];
}

/**
 * OpenAI 兼容 Embedding API 的完整响应
 */
export interface EmbeddingApiResponse {
    object: string;
    data: EmbeddingResponseData[];
    model: string;
    usage: {
        prompt_tokens: number;
        total_tokens: number;
    };
}

// ===== MCP 工具名称枚举 =====

/**
 * 所有注册的 MCP 工具名称枚举
 * 避免在代码中使用魔法字符串
 */
export enum ToolName {
    LIST_MILVUS_CONNECTIONS = 'list_milvus_connections',
    LIST_COLLECTIONS = 'list_collections',
    DESCRIBE_COLLECTION = 'describe_collection',
    CREATE_COLLECTION = 'create_collection',
    DROP_COLLECTION = 'drop_collection',
    INSERT_VECTORS = 'insert_vectors',
    DELETE_ENTITIES = 'delete_entities',
    VECTOR_SEARCH = 'vector_search',
    QUERY_ENTITIES = 'query_entities',
    HYBRID_SEARCH = 'hybrid_search',
}

// ===== 常量 =====

/** Milvus 默认数据库名 */
export const DEFAULT_DATABASE = 'default';

/** Embedding 批量请求的最大条数（通义千问限制） */
export const EMBEDDING_MAX_BATCH_SIZE = 10;

/** 向量搜索默认 topK */
export const DEFAULT_TOP_K = 10;

/** 查询实体默认 limit */
export const DEFAULT_QUERY_LIMIT = 100;

/** Embedding API 请求超时时间（毫秒） */
export const EMBEDDING_REQUEST_TIMEOUT_MS = 30000;
