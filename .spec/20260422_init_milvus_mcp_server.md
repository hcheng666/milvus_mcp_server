# Milvus MCP Server — 初始化

## 概述

为大语言模型设计的 Milvus 向量数据库 MCP 接入服务，独立于 db_mcp_server（关系型数据库）项目。

## 技术栈

- **运行时**: Node.js v18+
- **语言**: TypeScript
- **MCP SDK**: @modelcontextprotocol/sdk ^1.29.0
- **Milvus SDK**: @zilliz/milvus2-sdk-node ^2.6.10（对应 Milvus 2.6）
- **Embedding**: 通义千问 text-embedding-v4，通过 OpenAI 兼容端点调用
- **CLI**: commander ^14.0.3

## 架构设计

```
index.ts (MCP 入口 + 工具注册/调用分发)
    ├── MilvusManager (多连接管理)
    │       └── MilvusClientWrapper (对 SDK MilvusClient 的封装)
    └── EmbeddingService (OpenAI 兼容 Embedding API 调用)
```

### 核心模块

| 文件 | 职责 |
|------|------|
| `src/types.ts` | 所有类型定义、枚举、常量 |
| `src/embedding-service.ts` | 调用 OpenAI 兼容端点将文本转为向量，自动分批 |
| `src/milvus/milvus-client.ts` | Milvus SDK 封装，提供业务方法 |
| `src/milvus-manager.ts` | 多连接管理，按名称查找连接 |
| `src/index.ts` | MCP Server 入口，CLI 解析，10 个工具的注册和调用处理 |

## 配置文件格式

```json
{
  "connections": [
    {
      "name": "my-milvus",
      "address": "localhost:19530",
      "username": "root",
      "password": "Milvus",
      "database": "default",
      "description": "本地开发 Milvus 实例"
    }
  ],
  "embedding": {
    "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "apiKey": "sk-xxx",
    "model": "text-embedding-v4",
    "dimensions": 1024
  }
}
```

### 连接认证

- 使用用户名 + 密码认证方式

### Embedding 配置

- 使用 OpenAI 兼容端点
- 通义千问 text-embedding-v4 模型
- 支持维度：2048, 1536, 1024(默认), 768, 512, 256, 128, 64
- 单次最多 10 条文本，超出自动分批
- 请求超时 30 秒

## MCP 工具清单（共 10 个）

### 连接与 Collection 管理

| 工具 | 参数 | 说明 |
|------|------|------|
| `list_milvus_connections` | 无 | 列出所有配置的 Milvus 连接（脱敏，不含密码） |
| `list_collections` | connectionName | 列出指定连接下所有 Collection |
| `describe_collection` | connectionName, collectionName | 查看 schema、索引、行数统计 |

### Collection 生命周期

| 工具 | 参数 | 说明 |
|------|------|------|
| `create_collection` | connectionName, collectionName, description?, fields[] | 创建 Collection，自动建 AUTOINDEX + 加载 |
| `drop_collection` | connectionName, collectionName, **confirmDrop**(必填 true) | 删除 Collection。独立工具可单独禁用，且需 confirmDrop=true 双重保险 |

### 数据操作

| 工具 | 参数 | 说明 |
|------|------|------|
| `insert_vectors` | connectionName, collectionName, data[] | 插入数据（向量+标量字段） |
| `delete_entities` | connectionName, collectionName, filter | 按过滤表达式删除。独立工具可单独禁用 |

### 搜索与查询

| 工具 | 参数 | 说明 |
|------|------|------|
| `vector_search` | connectionName, collectionName, text/vector, topK?, filter?, outputFields? | 向量搜索。text 自动调 Embedding 转向量 |
| `query_entities` | connectionName, collectionName, filter, outputFields?, limit? | 标量条件查询，不涉及向量 |
| `hybrid_search` | connectionName, collectionName, text/vector, **filter**(必填), topK?, outputFields? | 向量搜索 + 必填标量过滤 |

## 关键设计决策

1. **Embedding 内置**: MCP Server 内部调用 Embedding API，LLM 只需传文本即可搜索
2. **create_collection 自动化**: 创建后自动建 AUTOINDEX + loadCollection，无需额外操作
3. **drop_collection 双重保险**: 工具级可禁用 + confirmDrop 参数
4. **hybrid_search 定义**: 实现为「向量搜索 + 必填标量过滤」，非 Milvus 原生多向量联合搜索
5. **枚举和常量**: 所有工具名、数据类型、默认值均使用枚举/常量，无魔法字符串

## 启动方式

```bash
milvus-mcp-server --config <path-to-config.json>
```
