/**
 * dsh-memory-graph — 把 neko-memory 的记忆库画成 3D 星图（Host 侧）。
 *
 * 边界（主人 2026-11-24 定）：「星图只链接记忆库，根据里面的记忆来画图，
 * 星图插件删了也不会影响记忆插件」。
 * ⇒ 只读打开 `<工作区>/.neko-memory/memory.db`，不 import 记忆插件的代码、
 *   不写它的库、不挂它的工具。删掉这个插件，记忆一条都不会少。
 *
 * 数据来源（三种，按优先级）：
 *   ① config.dbPath：直接指到某个 memory.db（2026-11-25 加，用来配「不是本机这套」的记忆库）；
 *   ② config.workspace：工作区目录，读它的 `.neko-memory/memory.db`；
 *   ③ 都没有：读全局目录的 `window-index.json`（sessionId → 工作区路径），
 *      找出最近还在写的那份 memory.db。
 *
 * 升级兼容：改名前的旧库目录（`.dsh-` + 旧品牌名）和旧全局目录也会被找一遍，
 * 旧名拆开拼，发布文件里不留连续字样。
 *
 * 缺列不会崩：查询用 `select *`，外面一律 `r.xxx ?? 默认值`——所以指着别的版本或旧版记忆插件的库也能跑，
 * 只是 path / confidence / due_at / ask 这些本分支独有的列读不到，相关连线与标签会变少。
 */

import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const name = 'dsh-memory-graph'
// 空的 inject：apply 必须同步跑，才能把注入行推进启动时那张表
// （2026-11-22 桌面输入框踩过：对象级 inject 会推迟 apply，注入行永远进不了表）。
export const inject = []

const 层 = ['soul', 'user', 'project', 'fact', 'lesson', 'topic', 'rules']
const 路由 = '/dsh-memory-graph/data'

const 家 = () => process.env.DSH_HOME || join(homedir(), '.dsh')

function 读JSON(路径, 兜底) {
  try {
    return JSON.parse(readFileSync(路径, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return 兜底
  }
}

const 库目录们 = ['.neko-memory', '.dsh-' + ['me', 'ow'].join('')]
const 旧品牌 = ['me', 'ow'].join('')

/** 全局目录的 window-index.json：新指针 > 新目录 > 旧指针 > 旧目录 > 默认家。 */
function 窗口索引文件() {
  const 根 = 家()
  const 候选 = [
    join(根, 'storages', 'neko-memory-home.json'),
    join(根, 'storages', 'neko-memory', 'window-index.json'),
    join(根, 'storages', 旧品牌 + '-memory-home.json'),
    join(根, 'storages', 旧品牌 + '-memory', 'window-index.json'),
    join(homedir(), '.neko-memory', 'window-index.json'),
  ]
  for (const p of 候选) {
    if (!existsSync(p)) continue
    if (p.endsWith('-home.json')) {
      const j = 读JSON(p, {})
      if (typeof j.homeDir === 'string' && j.homeDir.trim()) {
        const f = join(j.homeDir.trim(), 'window-index.json')
        if (existsSync(f)) return f
      }
      continue
    }
    return p
  }
  return null
}

/** 工作区里的 memory.db：先新目录、再旧目录（升级过渡期两份都在时读新的）。 */
function 工作区里的库(workspace) {
  for (const 名 of 库目录们) {
    const p = join(workspace, 名, 'memory.db')
    try {
      if (existsSync(p)) return p
    } catch {
      /* 读不到换下一个 */
    }
  }
  return null
}

/** 挑一份要读的 memory.db（返回绝对路径）。三种来源按优先级，见文件头。 */
function 找库(config) {
  // ① 直接指到文件
  const 指定 = typeof config?.dbPath === 'string' ? config.dbPath.trim() : ''
  if (指定) {
    const p = 指定.replace(/^["']|["']$/g, '')
    try {
      return existsSync(p) ? p : null
    } catch {
      return null
    }
  }
  // ② 指定工作区目录
  if (typeof config?.workspace === 'string' && config.workspace.trim()) {
    return 工作区里的库(config.workspace.trim())
  }
  // ③ 从窗口索引里挑最近还在写的那个
  const 索引文件 = 窗口索引文件()
  const 索引 = 索引文件 ? 读JSON(索引文件, {}) : {}
  const 候选 = new Set(Object.values(索引).filter((v) => typeof v === 'string'))
  let 最好 = null
  let 最新 = 0
  for (const 目录 of 候选) {
    const 库 = 工作区里的库(目录)
    if (!库) continue
    try {
      let m = statSync(库).mtimeMs
      // SQLite 开了 WAL 时，新写入只落在 -wal 里，主库的 mtime 不动；
      // 只看主库会挑到「刚被别的会话写过、但几乎空」的那份（2026-11-30 星图空白的真因）。
      for (const 副 of [`${库}-wal`, `${库}-shm`]) {
        try {
          const mm = statSync(副).mtimeMs
          if (mm > m) m = mm
        } catch {
          /* 没有这个文件就跳过 */
        }
      }
      if (m > 最新) {
        最新 = m
        最好 = 库
      }
    } catch {
      /* 读不到就跳过 */
    }
  }
  return 最好
}

/** keywords 字段有的存 JSON 数组，有的存逗号分隔。 */
function 解析关键词(raw) {
  if (!raw) return []
  const s = String(raw).trim()
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s)
      if (Array.isArray(arr)) return arr.map((x) => String(x).trim()).filter(Boolean)
    } catch {
      /* 落回分隔符解析 */
    }
  }
  return s.split(/[,，\n|]/).map((x) => x.trim()).filter(Boolean)
}

/**
 * 连边的四种（第五种「同项目时间相邻」已按主人要求删掉——那只是为了凑数）：
 * ① 共同关键词（交集 ≥3，且词不能太泛）
 * ② 内容引用（别人的稀有关键词出现在这条正文里，≥2 个才算）
 * ③ 项目归属（连到虚拟项目节点）
 * ④ 只读报告：没有 project 的记忆不硬连
 */
export function 建图(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  const 节点 = []
  try {
    for (const layer of 层) {
      let rows = []
      try {
        rows = db.prepare(`select * from "${layer}" where status = 'active'`).all()
      } catch {
        continue // 老库可能没有某层表
      }
      for (const r of rows) {
        节点.push({
          id: String(r.id),
          layer,
          project: r.project || '',
          sub: r.subcategory || '',
          path: r.path || '',
          title: r.title || '',
          content: String(r.content || ''),
          keywords: 解析关键词(r.keywords),
          importance: Number(r.importance ?? 1),
          confidence: Number(r.confidence ?? 3),
          createdAt: Number(r.created_at ?? 0),
          updatedAt: Number(r.updated_at ?? 0),
        })
      }
    }
  } finally {
    db.close()
  }

  // ── df：关键词出现在多少条记忆里（泛词不建边） ──
  const df = new Map()
  for (const n of 节点) for (const k of new Set(n.keywords)) df.set(k, (df.get(k) ?? 0) + 1)

  const 倒排 = new Map()
  for (const n of 节点) {
    for (const k of new Set(n.keywords)) {
      if ((df.get(k) ?? 0) > 40) continue
      if (!倒排.has(k)) 倒排.set(k, [])
      倒排.get(k).push(n.id)
    }
  }

  const 边 = new Map()
  const 加边 = (a, b, why, weight) => {
    if (a === b) return
    const [x, y] = a < b ? [a, b] : [b, a]
    const key = `${x}|${y}`
    const prev = 边.get(key)
    if (prev) {
      prev.weight += weight
      if (prev.whys.length < 3 && !prev.whys.includes(why)) prev.whys.push(why)
      return
    }
    边.set(key, { source: x, target: y, weight, whys: [why] })
  }

  // ① 共同关键词
  const 成对 = new Map()
  for (const [k, ids] of 倒排) {
    if (ids.length > 60) continue
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`
        if (!成对.has(key)) 成对.set(key, { a: ids[i], b: ids[j], ks: [] })
        成对.get(key).ks.push(k)
      }
    }
  }
  for (const { a, b, ks } of 成对.values()) {
    if (ks.length < 3) continue
    加边(a, b, `共同关键词：${ks.slice(0, 5).join(' / ')}`, 1 + ks.length * 0.5)
  }

  // ② 内容引用
  for (const n of 节点) {
    const 命中 = new Map()
    for (const [k, ids] of 倒排) {
      if (k.length < 3 || ids.length > 4) continue
      if (!n.content.includes(k)) continue
      for (const id of ids) {
        if (id === n.id) continue
        if (!命中.has(id)) 命中.set(id, [])
        命中.get(id).push(k)
      }
    }
    for (const [id, ks] of 命中) {
      if (ks.length < 2) continue
      加边(n.id, id, `内容里提到：${ks.slice(0, 3).join(' / ')}`, 1 + ks.length * 0.5)
    }
  }

  // ③ 项目归属
  const 项目表 = new Map()
  for (const n of 节点) {
    if (!n.project) continue
    const p = n.project.split(',')[0].trim()
    if (!p) continue
    if (!项目表.has(p)) 项目表.set(p, [])
    项目表.get(p).push(n)
  }
  for (const [p, list] of 项目表) {
    const pid = `project::${p}`
    for (const n of list) 加边(pid, n.id, `项目归属：${p}`, 1)
  }

  const 项目节点 = [...项目表.entries()].map(([p, list]) => ({
    id: `project::${p}`,
    layer: 'project-root',
    project: p,
    title: p,
    content: `${p}（${list.length} 条）`,
    keywords: [],
    importance: 3,
    confidence: 3,
    createdAt: 0,
    updatedAt: 0,
  }))

  const 总数 = 节点.length + 项目节点.length
  return {
    generatedAt: Date.now(),
    dbPath,
    stats: {
      nodes: 总数,
      links: 边.size,
      projects: 项目节点.length,
      byLayer: Object.fromEntries(层.map((l) => [l, 节点.filter((n) => n.layer === l).length])),
    },
    nodes: [...节点, ...项目节点],
    links: [...边.values()].map((l) => ({
      source: l.source,
      target: l.target,
      weight: Math.round(l.weight * 100) / 100,
      why: l.whys.join('；'),
    })),
  }
}

export function apply(ctx, config = {}) {
  let 缓存 = null
  let 缓存时刻 = 0
  let 缓存键 = ''

  const 取图 = () => {
    const dbPath = 找库(config)
    if (!dbPath) throw new Error('没找到记忆库（config.dbPath / config.workspace / 窗口索引都没指到 .neko-memory/memory.db）')
    let mtime = 0
    try {
      mtime = statSync(dbPath).mtimeMs
      // 同上：新写入在 -wal 里，缓存键也得跟着它变，不然刚记下的一条要等一分钟才上星图。
      for (const 副 of [`${dbPath}-wal`, `${dbPath}-shm`]) {
        try {
          const mm = statSync(副).mtimeMs
          if (mm > mtime) mtime = mm
        } catch {
          /* 没有就算了 */
        }
      }
    } catch {
      /* 无所谓 */
    }
    const key = `${dbPath}|${mtime}`
    if (缓存 && 缓存键 === key && Date.now() - 缓存时刻 < 60_000) return 缓存
    缓存 = 建图(dbPath)
    缓存键 = key
    缓存时刻 = Date.now()
    return 缓存
  }

  // ── 数据路由：只读 JSON ──
  // ⚠ 2026-11-24 踩过：apply 里直接摸 `ctx.webServer`（没 inject 的话它是 undefined）
  //   会被下面的 catch 吞掉，路由压根不注册、页面拿到 404。必须等 webServer 服务就位再挂。
  const 令牌 = randomUUID()
  const 挂路由 = (服务) => {
    try {
      服务.effect(() =>
        服务.webServer.register({
        kind: 'exact',
        path: 路由,
        handler: async (req, res) => {
          // 本机页面同源请求会带 Referer；但页面可能设了 referrer-policy: no-referrer，
          // 那就一个 Referer 也收不到（2026-11-24 实测：无 Referer → 403 → 页面「读不到数据」）。
          // 所以客户端额外带一个自定义头 x-graph-client（跨站请求要过 CORS 预检，本服务不应答 OPTIONS，进不来）。
          const ref = String(req.headers?.referer || '')
          const tok = String(req.headers?.['x-graph-token'] || '')
          const 自家 = String(req.headers?.['x-graph-client'] || '') === '1'
          const ok = 自家 || tok === 令牌 || ref.startsWith('http://127.0.0.1:') || ref.startsWith('http://localhost:')
          if (!ok) {
            res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: false, 说: '需要同源页面或令牌' }))
            return
          }
          try {
            const 图 = 取图()
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
            res.end(JSON.stringify(图))
          } catch (error) {
            res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: false, 说: String((error && error.message) || error) }))
          }
        },
      }),
      )
    } catch {
      /* 注册失败也不影响别的 */
    }
  }
  try {
    ctx.inject(['webServer'], 挂路由)
  } catch {
    try { 挂路由(ctx) } catch { /* 没有 webServer 服务就只留日志 */ }
  }

  // ── 把令牌交给页面（客户端拿它调上面的路由） ──
  const 行文 =
    '(function(){try{window.__dshMemoryGraph={url:"' +
    路由 +
    '",token:"' +
    令牌 +
    '"}}catch(e){}})()'
  try {
    ctx.on('webserver/index-inject', (table) => {
      if (!Array.isArray(table)) return
      if (table.some((row) => typeof row?.text === 'string' && row.text.includes('__dshMemoryGraph'))) return
      table.push({ kind: 'script', placement: 'body', text: 行文 })
    })
  } catch {
    /* 注入通道不可用：客户端还能靠 Referer 取数据 */
  }

  ctx.logger?.info?.('dsh-memory-graph ready：只读', 找库(config) ?? '(未找到库)')
}
