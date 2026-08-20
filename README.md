# Point Render Agent Platform

根据**场景上下文**自动生成批量点数据，并在 **Cesium.js（地理）** 与 **Three.js（局部三维）** 中实时渲染的 Agent 平台。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Vue 3 · TypeScript · Vite · Cesium.js · Three.js |
| 后端 | Node.js · Express · Zod · LangChain.js |
| Agent | 规则点生成 + LangChain.js 结构化上下文增强（可选） |
| 共享 | `@prp/shared` 类型与协议 |

## 快速开始

> 需要 **Node.js ≥ 20**（推荐 22，见 `.nvmrc`）。若本机是 nvm-windows：`nvm use 22.14.0`

```bash
cd point-render-platform
npm install
npm run dev
```

- 前端：http://localhost:5173  
- Agent API：http://localhost:8787/api  

复制 `.env.example` 为 `.env` 可按需配置：

- `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`：启用 LangChain.js（`ChatOpenAI` + structured output）做上下文增强；不配则纯规则 Agent  
- `VITE_CESIUM_ION_TOKEN`：可选；Cesium 本体已改为官网 CDN 加载（见 `packages/web/index.html`）

## 能力概览

1. **上下文 → 批量点**  
   输入自然语言场景描述（城市、IoT、交通、仿真等），Agent 推断 `layout` / `count` / `engine` 并生成点集。

2. **双引擎渲染**  
   - Cesium：`PointPrimitiveCollection` 地理散点 / 聚类 / 路径  
   - Three.js：`Points` + OrbitControls 局部点云  

3. **预设与细化**  
   左侧预设一键填充；可追问细化（例如「改成环状，800 点」），并基于上一 Job 做 refine。

## API

### `POST /api/agent/generate`

```json
{
  "context": {
    "description": "上海交通热点聚类",
    "engine": "both",
    "domain": "traffic",
    "count": 1500,
    "layout": "cluster",
    "geoCenter": { "lon": 121.47, "lat": 31.23, "height": 60 }
  },
  "message": "颜色按拥堵强度",
  "refineFromJobId": "optional-prev-job"
}
```

返回：`job`（含 `points[]`）、`rationale`、`suggestions`。

### 其他

- `GET /api/presets` — 预设上下文  
- `GET /api/jobs` / `GET /api/jobs/:id` — 任务列表  
- `GET /api/chat` — Agent 对话记录  
- `DELETE /api/session` — 清空会话  

## 目录结构

```
packages/
  shared/   # 协议与类型
  server/   # Agent + REST + LangChain.js
  web/      # Vue3 双引擎可视化
```

## Agent 流水线（WebSocket + Worker）

1. 浏览器经 **WebSocket** `/ws/agent` 发送生成请求  
2. 服务端：LangChain 增强（可选）→ 规则点生成  
3. 文本帧推送进度 / `job-meta`；**二进制帧**分片推送点云（20 bytes/点）  
4. 前端 **Web Worker** 解码并预计算 ECEF / 局部坐标  
5. 主线程 Cesium（分块 add）/ Three（BufferGeometry）渲染  

未配置 `OPENAI_API_KEY` 时跳过 LLM，纯规则也能跑通。legacy：`POST /api/agent/generate`（SSE）仍保留。

## 布局推断关键词（规则 Agent）

| 关键词 | layout |
|---|---|
| 环 / ring | ring |
| 路径 / 轨迹 | path |
| 网格 / grid | grid |
| 聚集 / 热点 / 热力 | cluster / heatmap-sample |
| 其他 | scatter |

引擎推断：含「地球/地图/经纬」→ Cesium；含「室内/粒子/three」→ Three；否则 both。
