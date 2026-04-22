#!/usr/bin/env node

/**
 * Milvus MCP Server 主入口
 * 注册 MCP 工具并处理工具调用
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
    CallToolRequestSchema,
    ErrorCode,
    ListToolsRequestSchema,
    McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { program } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { MilvusManager } from './milvus-manager.js';
import { EmbeddingService } from './embedding-service.js';
import {
    MilvusAppConfig,
    ToolName,
    CreateCollectionParams,
    DEFAULT_TOP_K,
    DEFAULT_QUERY_LIMIT,
} from './types.js';

// ===== CLI 参数解析 =====
program
    .name('milvus-mcp-server')
    .description('MCP Server for Milvus vector database operations with built-in embedding support')
    .requiredOption('-c, --config <path>', 'Path to the JSON configuration file')
    .parse(process.argv);

const cliOptions = program.opts();

// ===== 读取并校验配置文件 =====
const configPath = path.resolve(cliOptions.config);
if (!fs.existsSync(configPath)) {
    console.error(`Configuration file not found: ${configPath}`);
    process.exit(1);
}

let appConfig: MilvusAppConfig;
try {
    const rawContent = fs.readFileSync(configPath, 'utf-8');
    appConfig = JSON.parse(rawContent) as MilvusAppConfig;
} catch (err: any) {
    console.error(`Failed to parse configuration file: ${err.message}`);
    process.exit(1);
}

if (!appConfig.connections || appConfig.connections.length === 0) {
    console.error('Configuration file must contain at least one Milvus connection.');
    process.exit(1);
}

if (!appConfig.embedding) {
    console.error('Configuration file must contain an "embedding" section.');
    process.exit(1);
}

// ===== 初始化管理器与服务 =====
const milvusManager = new MilvusManager(appConfig.connections);
const embeddingService = new EmbeddingService(appConfig.embedding);

// ===== 初始化 MCP Server =====
const server = new Server(
    {
        name: 'milvus-mcp-server',
        version: '1.0.0',
    },
    {
        capabilities: {
            tools: {},
        },
    }
);

// ===== 注册工具列表 =====
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [
            // --- 连接与 Collection 管理 ---
            {
                name: ToolName.LIST_MILVUS_CONNECTIONS,
                description:
                    'List all available Milvus connections configured in this MCP server. Each connection includes a description explaining its business purpose and data content — use this to choose the right Milvus instance.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {},
                },
            },
            {
                name: ToolName.LIST_COLLECTIONS,
                description:
                    'List all collections in the specified Milvus connection. Returns collection names and their basic information.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                    },
                    required: ['connectionName'],
                },
            },
            {
                name: ToolName.DESCRIBE_COLLECTION,
                description:
                    'Get detailed schema information for a specific collection, including field definitions (name, data type, dimensions), indexes, and row count statistics.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to describe.',
                        },
                    },
                    required: ['connectionName', 'collectionName'],
                },
            },

            // --- Collection 生命周期 ---
            {
                name: ToolName.CREATE_COLLECTION,
                description:
                    'Create a new collection with the specified schema. Automatically creates AUTOINDEX on vector fields and loads the collection for immediate use. Supported data types: Bool, Int8, Int16, Int32, Int64, Float, Double, VarChar, JSON, Array, FloatVector, BinaryVector, Float16Vector, BFloat16Vector, SparseFloatVector.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the new collection.',
                        },
                        description: {
                            type: 'string',
                            description: 'Optional description for the collection.',
                        },
                        fields: {
                            type: 'array',
                            description: 'Array of field definitions.',
                            items: {
                                type: 'object',
                                properties: {
                                    name: {
                                        type: 'string',
                                        description: 'Field name.',
                                    },
                                    dataType: {
                                        type: 'string',
                                        description:
                                            'Field data type. For vector fields use "FloatVector", etc.',
                                    },
                                    isPrimaryKey: {
                                        type: 'boolean',
                                        description: 'Whether this field is the primary key.',
                                    },
                                    autoId: {
                                        type: 'boolean',
                                        description: 'Whether to auto-generate IDs.',
                                    },
                                    dimension: {
                                        type: 'number',
                                        description:
                                            'Vector dimension. Required for vector fields.',
                                    },
                                    maxLength: {
                                        type: 'number',
                                        description:
                                            'Maximum string length. Required for VarChar fields.',
                                    },
                                    description: {
                                        type: 'string',
                                        description: 'Optional field description.',
                                    },
                                },
                                required: ['name', 'dataType'],
                            },
                        },
                    },
                    required: ['connectionName', 'collectionName', 'fields'],
                },
            },
            {
                name: ToolName.DROP_COLLECTION,
                description:
                    'Drop (permanently delete) a collection and all its data. This is an irreversible destructive operation. You must set confirmDrop to true to confirm the deletion. This tool can be independently enabled/disabled in the MCP client.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to drop.',
                        },
                        confirmDrop: {
                            type: 'boolean',
                            description:
                                'Must be set to true to confirm the drop operation. This is a safety mechanism to prevent accidental deletion.',
                        },
                    },
                    required: ['connectionName', 'collectionName', 'confirmDrop'],
                },
            },

            // --- 数据操作 ---
            {
                name: ToolName.INSERT_VECTORS,
                description:
                    'Insert data (vectors and scalar fields) into a collection. Each item in the data array should be an object containing field values matching the collection schema.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to insert data into.',
                        },
                        data: {
                            type: 'array',
                            description:
                                'Array of data objects to insert. Each object should contain field values matching the collection schema.',
                            items: {
                                type: 'object',
                            },
                        },
                    },
                    required: ['connectionName', 'collectionName', 'data'],
                },
            },
            {
                name: ToolName.DELETE_ENTITIES,
                description:
                    'Delete entities from a collection by filter expression. Example filters: \'id in [1, 2, 3]\', \'age > 30\'. This tool can be independently enabled/disabled in the MCP client.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to delete from.',
                        },
                        filter: {
                            type: 'string',
                            description:
                                'Milvus filter expression to match entities to delete. E.g., \'id in [1, 2, 3]\' or \'status == "inactive"\'.',
                        },
                    },
                    required: ['connectionName', 'collectionName', 'filter'],
                },
            },

            // --- 搜索与查询 ---
            {
                name: ToolName.VECTOR_SEARCH,
                description:
                    'Perform a vector similarity search. You can provide either "text" (which will be automatically converted to a vector using the built-in embedding service) or a raw "vector" array. Optionally filter results with a scalar expression.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to search.',
                        },
                        text: {
                            type: 'string',
                            description:
                                'Search text. Will be converted to a vector using the embedding service. Provide either "text" or "vector", not both.',
                        },
                        vector: {
                            type: 'array',
                            items: { type: 'number' },
                            description:
                                'Raw search vector. Provide either "text" or "vector", not both.',
                        },
                        topK: {
                            type: 'number',
                            description: `Number of results to return. Default: ${DEFAULT_TOP_K}.`,
                        },
                        filter: {
                            type: 'string',
                            description:
                                'Optional Milvus filter expression for scalar filtering. E.g., \'category == "tech"\'.',
                        },
                        outputFields: {
                            type: 'array',
                            items: { type: 'string' },
                            description:
                                'List of field names to include in results. If empty, returns all scalar fields.',
                        },
                    },
                    required: ['connectionName', 'collectionName'],
                },
            },
            {
                name: ToolName.QUERY_ENTITIES,
                description:
                    'Query entities by scalar filter expression without vector search. Use this for exact-match or range-based lookups. Example filters: \'id in [1, 2, 3]\', \'age > 18 AND status == "active"\'.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to query.',
                        },
                        filter: {
                            type: 'string',
                            description:
                                'Milvus filter expression. E.g., \'id in [1, 2, 3]\' or \'age > 18\'.',
                        },
                        outputFields: {
                            type: 'array',
                            items: { type: 'string' },
                            description:
                                'List of field names to include in results. If empty, returns all scalar fields.',
                        },
                        limit: {
                            type: 'number',
                            description: `Maximum number of results to return. Default: ${DEFAULT_QUERY_LIMIT}.`,
                        },
                    },
                    required: ['connectionName', 'collectionName', 'filter'],
                },
            },
            {
                name: ToolName.HYBRID_SEARCH,
                description:
                    'Perform a vector similarity search with a mandatory scalar filter. This combines semantic search with structured filtering. You can provide either "text" or a raw "vector" for the semantic part, and must provide a "filter" expression for the scalar part.',
                inputSchema: {
                    type: 'object' as const,
                    properties: {
                        connectionName: {
                            type: 'string',
                            description: 'Name of the Milvus connection to use.',
                        },
                        collectionName: {
                            type: 'string',
                            description: 'Name of the collection to search.',
                        },
                        text: {
                            type: 'string',
                            description:
                                'Search text. Will be converted to a vector using the embedding service. Provide either "text" or "vector", not both.',
                        },
                        vector: {
                            type: 'array',
                            items: { type: 'number' },
                            description:
                                'Raw search vector. Provide either "text" or "vector", not both.',
                        },
                        filter: {
                            type: 'string',
                            description:
                                'Required Milvus filter expression for scalar filtering. E.g., \'category == "tech" AND year > 2023\'.',
                        },
                        topK: {
                            type: 'number',
                            description: `Number of results to return. Default: ${DEFAULT_TOP_K}.`,
                        },
                        outputFields: {
                            type: 'array',
                            items: { type: 'string' },
                            description:
                                'List of field names to include in results. If empty, returns all scalar fields.',
                        },
                    },
                    required: ['connectionName', 'collectionName', 'filter'],
                },
            },
        ],
    };
});

// ===== 辅助函数：将文本或向量解析为搜索向量 =====
async function resolveSearchVector(
    text?: string,
    vector?: number[]
): Promise<number[]> {
    if (text && vector) {
        throw new McpError(
            ErrorCode.InvalidParams,
            'Provide either "text" or "vector", not both.'
        );
    }
    if (!text && !vector) {
        throw new McpError(
            ErrorCode.InvalidParams,
            'Either "text" or "vector" must be provided for search.'
        );
    }

    if (text) {
        return embeddingService.embedText(text);
    }

    return vector!;
}

// ===== 处理工具调用 =====
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
        const toolName = request.params.name as ToolName;

        // --- list_milvus_connections ---
        if (toolName === ToolName.LIST_MILVUS_CONNECTIONS) {
            const infos = milvusManager.getAllConnectionInfos();
            return {
                content: [{ type: 'text', text: JSON.stringify(infos, null, 2) }],
            };
        }

        // --- list_collections ---
        if (toolName === ToolName.LIST_COLLECTIONS) {
            const { connectionName } = request.params.arguments as {
                connectionName: string;
            };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            const client = milvusManager.getConnection(connectionName);
            const result = await client.listCollections();
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        // --- describe_collection ---
        if (toolName === ToolName.DESCRIBE_COLLECTION) {
            const { connectionName, collectionName } = request.params.arguments as {
                connectionName: string;
                collectionName: string;
            };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            const client = milvusManager.getConnection(connectionName);
            const result = await client.describeCollection(collectionName);
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        // --- create_collection ---
        if (toolName === ToolName.CREATE_COLLECTION) {
            const { connectionName, collectionName, description, fields } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    description?: string;
                    fields: any[];
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            if (!fields || fields.length === 0) {
                throw new McpError(ErrorCode.InvalidParams, 'fields array is required and must not be empty');
            }

            const params: CreateCollectionParams = {
                collectionName,
                description,
                fields,
            };

            const client = milvusManager.getConnection(connectionName);
            const result = await client.createCollection(params);
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify(
                            {
                                message: `Collection "${collectionName}" created successfully with auto-index and loaded.`,
                                result,
                            },
                            null,
                            2
                        ),
                    },
                ],
            };
        }

        // --- drop_collection ---
        if (toolName === ToolName.DROP_COLLECTION) {
            const { connectionName, collectionName, confirmDrop } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    confirmDrop: boolean;
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            if (confirmDrop !== true) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: 'SAFETY CHECK: confirmDrop must be set to true to proceed with dropping the collection. This operation is irreversible and will permanently delete all data in the collection.',
                        },
                    ],
                    isError: true,
                };
            }

            const client = milvusManager.getConnection(connectionName);
            const result = await client.dropCollection(collectionName);
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify(
                            {
                                message: `Collection "${collectionName}" has been permanently dropped.`,
                                result,
                            },
                            null,
                            2
                        ),
                    },
                ],
            };
        }

        // --- insert_vectors ---
        if (toolName === ToolName.INSERT_VECTORS) {
            const { connectionName, collectionName, data } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    data: Record<string, any>[];
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            if (!data || data.length === 0) {
                throw new McpError(ErrorCode.InvalidParams, 'data array is required and must not be empty');
            }

            const client = milvusManager.getConnection(connectionName);
            const result = await client.insert(collectionName, data);
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        // --- delete_entities ---
        if (toolName === ToolName.DELETE_ENTITIES) {
            const { connectionName, collectionName, filter } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    filter: string;
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            if (!filter) {
                throw new McpError(ErrorCode.InvalidParams, 'filter expression is required');
            }

            const client = milvusManager.getConnection(connectionName);
            const result = await client.deleteEntities(collectionName, filter);
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        // --- vector_search ---
        if (toolName === ToolName.VECTOR_SEARCH) {
            const { connectionName, collectionName, text, vector, topK, filter, outputFields } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    text?: string;
                    vector?: number[];
                    topK?: number;
                    filter?: string;
                    outputFields?: string[];
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }

            const searchVector = await resolveSearchVector(text, vector);
            const client = milvusManager.getConnection(connectionName);
            const result = await client.search(
                collectionName,
                searchVector,
                topK ?? DEFAULT_TOP_K,
                { filter, outputFields }
            );
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        // --- query_entities ---
        if (toolName === ToolName.QUERY_ENTITIES) {
            const { connectionName, collectionName, filter, outputFields, limit } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    filter: string;
                    outputFields?: string[];
                    limit?: number;
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            if (!filter) {
                throw new McpError(ErrorCode.InvalidParams, 'filter expression is required');
            }

            const client = milvusManager.getConnection(connectionName);
            const result = await client.query(
                collectionName,
                filter,
                outputFields,
                limit ?? DEFAULT_QUERY_LIMIT
            );
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        // --- hybrid_search ---
        if (toolName === ToolName.HYBRID_SEARCH) {
            const { connectionName, collectionName, text, vector, filter, topK, outputFields } =
                request.params.arguments as {
                    connectionName: string;
                    collectionName: string;
                    text?: string;
                    vector?: number[];
                    filter: string;
                    topK?: number;
                    outputFields?: string[];
                };
            if (!connectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'connectionName is required');
            }
            if (!collectionName) {
                throw new McpError(ErrorCode.InvalidParams, 'collectionName is required');
            }
            if (!filter) {
                throw new McpError(
                    ErrorCode.InvalidParams,
                    'filter expression is required for hybrid_search. If you only need vector search without filtering, use vector_search instead.'
                );
            }

            const searchVector = await resolveSearchVector(text, vector);
            const client = milvusManager.getConnection(connectionName);
            const result = await client.search(
                collectionName,
                searchVector,
                topK ?? DEFAULT_TOP_K,
                { filter, outputFields }
            );
            return {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            };
        }

        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${request.params.name}`);
    } catch (error: any) {
        // McpError 直接抛出让 SDK 处理
        if (error instanceof McpError) {
            throw error;
        }
        return {
            content: [{ type: 'text', text: `Error: ${error.message}` }],
            isError: true,
        };
    }
});

// ===== 启动服务 =====
async function run() {
    // 初始化所有 Milvus 连接
    await milvusManager.initializeAll();

    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('Milvus MCP server is running on stdio');
    console.error(
        `Loaded ${appConfig.connections.length} connection(s): ${appConfig.connections.map((c) => c.name).join(', ')}`
    );
    console.error(
        `Embedding service: model=${appConfig.embedding.model}, dimensions=${appConfig.embedding.dimensions}`
    );
}

run().catch((error) => {
    console.error('Fatal error running server:', error);
    process.exit(1);
});
