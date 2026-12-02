# dsh-memory-graph（星图）

把 neko-memory 的记忆库读成一张 3D 力导向星图：一条记忆一个节点，一颗星连向跟它有关的星，每条连线都写清「凭什么连」。

在 DSH 界面顶部多一个「星图」视图（跟「聊天 / 轨迹」平级）。点一颗星，右侧给正文、关键词、重要度、以及它连了谁、为什么连。

## 边界（重要）

**这是只读插件。** 它只打开 `memory.db` 读，不写、不 import 记忆插件的代码、不挂钩子。删掉它，记忆一条都不会少；反过来，记忆插件不装它也能完全正常工作。

它不「绑定」某个特定版本的 neko-memory——只要目标库有 `soul / user / project / fact / lesson / topic / rules` 这几张表和 `status` 列，就能画。**缺列不会崩**：查询用 `select *`，外加一律给默认值，所以指着上游原版 neko-memory 的库也能跑，只是少几类连线。

## 数据来源（三种，按优先级）

1. **`config.dbPath`**：直接指到某个 `memory.db` 的绝对路径。
2. **`config.workspace`**：工作区目录，读它的 `.neko-memory/memory.db`。
3. 都不配：读 `%DSH_HOME%/storages/neko-memory/window-index.json`，挑最近还在写的那份库。

```yaml
- id: memory-graph
  name: 'dsh-memory-graph'
  config:
    # 三选一，不填就走第 3 种
    dbPath: 'D:\my-project\.neko-memory\memory.db'
```

## 连线的三种依据

- **共同关键词**：两条记忆共享 ≥3 个不常见的词。
- **内容引用**：这条的正文里提到了别人的稀有词（≥2 个）。
- **项目归属**：连到一个虚拟的项目节点上。为了凑数而设的「同项目时间相邻」已删掉。

## 安装

```bash
dsh plugin --profile web add github:molonglite/dsh-neko-memory-starmap
```

装完重启 DSH，页面顶部就有「星图」。它是 client + host 两半的 bundle：host 侧只提供 `GET /dsh-memory-graph/data`（只读 JSON，60 秒缓存），client 侧负责画。

## 接口

`GET /dsh-memory-graph/data` → `{ generatedAt, dbPath, stats: { nodes, links, projects, byLayer }, nodes: [...], links: [...] }`

鉴权：同源页面（带 `x-graph-client: 1` 或本机 Referer）或带 `x-graph-token`。跨站请求要伪造这个头得先过 CORS 预检，而本服务不应答 `OPTIONS`。

## License

MIT

## 注意

这个插件用的许愿式编程，我也不知道会不会有什么大问题，建议装上的时候检查一下会不会有什么大问题（）
