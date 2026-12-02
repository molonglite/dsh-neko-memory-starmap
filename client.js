/**
 * dsh-memory-graph — 记忆星图（Client 侧）。
 *
 * 挂在官方座位 `conversation.view`（跟「聊天 / 轨迹」并列的一个视图），
 * 数据从 Host 的 `/dsh-memory-graph/data` 取；取不到就显示提示，不影响别的视图。
 * 视觉是深色星空（属于作品性配色，不套主题 token）；容器外的控件尽量少。
 */
window.__ModuleLoader__.load({
  id: 'dsh-memory-graph',
  factory(require) {
    const React = require('react')
    const { useEffect, useRef, useState } = React
    const h = React.createElement

    const 颜色 = {
      soul: '#ffd166',
      user: '#5ad1d1',
      project: '#8b93ff',
      fact: '#7fa8d9',
      lesson: '#ff9f5a',
      topic: '#7fe08a',
      rules: '#ff6b81',
      'project-root': '#ffffff',
    }
    const 层名 = {
      soul: '自我',
      user: '关于主人',
      project: '项目',
      fact: '事实',
      lesson: '经验',
      topic: '话题',
      rules: '准则',
      'project-root': '项目节点',
    }
    const 半径 = 230

    function hexA(hex, a) {
      const t = String(hex).replace('#', '')
      const r = parseInt(t.slice(0, 2), 16)
      const g = parseInt(t.slice(2, 4), 16)
      const b = parseInt(t.slice(4, 6), 16)
      return `rgba(${r},${g},${b},${a})`
    }

    function MemoryGraph() {
      const 画布 = useRef(null)
      const 盒 = useRef(null)
      const 状态 = useRef(null) // { nodes, links, adj, byId, rotX, rotY, zoom, hoverId, selId }
      const [统计, 设统计] = useState(null)
      const [错, 设错] = useState(null)
      const [选中, 设选中] = useState(null)

      useEffect(() => {
        const canvas = 画布.current
        const wrap = 盒.current
        if (!canvas || !wrap) return undefined
        const ctx2d = canvas.getContext('2d', { alpha: false })
        const DPR = Math.min(1, window.devicePixelRatio || 1)
        let W = 0
        let H = 0
        let raf = 0
        let 停 = false
        let frame = 0

        const 尺寸 = () => {
          W = wrap.clientWidth || 800
          H = wrap.clientHeight || 600
          canvas.width = Math.floor(W * DPR)
          canvas.height = Math.floor(H * DPR)
          canvas.style.width = `${W}px`
          canvas.style.height = `${H}px`
          ctx2d.setTransform(DPR, 0, 0, DPR, 0, 0)
        }
        尺寸()
        const 观察 = typeof ResizeObserver === 'function' ? new ResizeObserver(尺寸) : null
        观察?.observe(wrap)
        window.addEventListener('resize', 尺寸)

        const 投影 = (p) => {
          const S = 状态.current
          const cy = Math.cos(S.rotY)
          const sy = Math.sin(S.rotY)
          const x = p.x * cy - p.z * sy
          const z = p.x * sy + p.z * cy
          const y = p.y
          const cx = Math.cos(S.rotX)
          const sx = Math.sin(S.rotX)
          const y2 = y * cx - z * sx
          const z2 = y * sx + z * cx
          const f = 900
          const s = (f / (f + z2 + 半径 * 0.9)) * S.zoom
          return { x: W / 2 + x * s, y: H / 2 + y2 * s, s, z: z2 }
        }

        const 物理 = () => {
          const S = 状态.current
          frame++
          for (const l of S.links) {
            const dx = l.t.x - l.s.x
            const dy = l.t.y - l.s.y
            const dz = l.t.z - l.s.z
            const d = Math.hypot(dx, dy, dz) || 1
            const k = 0.003 * Math.min(2, 0.6 + l.weight * 0.35)
            const f = ((d - 42) / d) * k
            l.s.vx += dx * f
            l.s.vy += dy * f
            l.s.vz += dz * f
            l.t.vx -= dx * f
            l.t.vy -= dy * f
            l.t.vz -= dz * f
          }
          const N = S.nodes.length
          const 采样 = 14
          for (let i = 0; i < N; i++) {
            const a = S.nodes[i]
            for (let s = 0; s < 采样; s++) {
              const b = S.nodes[(i * 7919 + frame * 131 + s * 977) % N]
              if (b === a) continue
              const dx = a.x - b.x
              const dy = a.y - b.y
              const dz = a.z - b.z
              const d2 = dx * dx + dy * dy + dz * dz
              if (d2 < 1 || d2 > 90000) continue
              const d = Math.sqrt(d2)
              const f = 20 / d2
              a.vx += (dx / d) * f
              a.vy += (dy / d) * f
              a.vz += (dz / d) * f
            }
            const r = Math.hypot(a.x, a.y, a.z) || 1
            const pull = ((r - 半径) / r) * 0.02
            a.vx -= a.x * pull
            a.vy -= a.y * pull
            a.vz -= a.z * pull
          }
          for (const n of S.nodes) {
            if (n.fixed) {
              n.x = n.fixed.x
              n.y = n.fixed.y
              n.z = n.fixed.z
              n.vx = n.vy = n.vz = 0
              continue
            }
            n.vx *= 0.86
            n.vy *= 0.86
            n.vz *= 0.86
            const sp = Math.hypot(n.vx, n.vy, n.vz)
            if (sp > 1.6) {
              n.vx *= 1.6 / sp
              n.vy *= 1.6 / sp
              n.vz *= 1.6 / sp
            }
            n.x += n.vx
            n.y += n.vy
            n.z += n.vz
          }
        }

        const 画 = () => {
          const S = 状态.current
          if (!S) return
          ctx2d.fillStyle = '#05070d'
          ctx2d.fillRect(0, 0, W, H)
          const proj = new Map()
          for (const n of S.nodes) proj.set(n.id, 投影(n))
          const focus = S.hoverId || S.selId
          const hot = new Set()
          if (focus && S.adj.has(focus)) {
            hot.add(focus)
            for (const l of S.adj.get(focus)) {
              hot.add(l.source)
              hot.add(l.target)
            }
          }
          for (const l of S.links) {
            const a = proj.get(l.source)
            const b = proj.get(l.target)
            if (!a || !b) continue
            const isHot = hot.has(l.source) && hot.has(l.target)
            if (!isHot && focus) continue
            const 根边 = l.s.layer === 'project-root' || l.t.layer === 'project-root'
            const alpha = isHot ? 0.55 : 根边 ? 0.04 : 0.05 + Math.min(0.1, l.weight * 0.02)
            ctx2d.strokeStyle = isHot ? `rgba(160,210,255,${alpha})` : `rgba(120,170,230,${alpha})`
            ctx2d.lineWidth = isHot ? 1.1 : 0.6
            ctx2d.beginPath()
            ctx2d.moveTo(a.x, a.y)
            ctx2d.lineTo(b.x, b.y)
            ctx2d.stroke()
          }
          const 顺序 = S.nodes.slice().sort((p, q) => proj.get(q.id).z - proj.get(p.id).z)
          for (const n of 顺序) {
            const p = proj.get(n.id)
            const base = 颜色[n.layer] || '#88a'
            const isHot = hot.has(n.id)
            const isSel = n.id === S.selId
            const r = (n.layer === 'project-root' ? 4.6 : 1.4 + Math.min(2.4, n.deg * 0.09)) * p.s
            const depth = Math.max(0.25, Math.min(1, (600 - p.z) / 900))
            const a = focus && !isHot ? 0.12 : 0.35 + depth * 0.6
            if (isSel || isHot || n.deg > 12) {
              const g = ctx2d.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 6)
              g.addColorStop(0, hexA(base, 0.34 * a))
              g.addColorStop(1, hexA(base, 0))
              ctx2d.fillStyle = g
              ctx2d.beginPath()
              ctx2d.arc(p.x, p.y, r * 6, 0, 6.2832)
              ctx2d.fill()
            }
            ctx2d.fillStyle = hexA(base, a)
            ctx2d.beginPath()
            ctx2d.arc(p.x, p.y, Math.max(0.8, r), 0, 6.2832)
            ctx2d.fill()
            if (isSel || (isHot && n.layer === 'project-root')) {
              ctx2d.strokeStyle = 'rgba(220,240,255,.9)'
              ctx2d.lineWidth = 1
              ctx2d.beginPath()
              ctx2d.arc(p.x, p.y, Math.max(2, r) + 2, 0, 6.2832)
              ctx2d.stroke()
            }
            if (n.layer === 'project-root' || isSel || S.hoverId === n.id) {
              const 根 = n.layer === 'project-root'
              ctx2d.font = `${根 ? 11 : 12}px "Microsoft YaHei", sans-serif`
              ctx2d.fillStyle = 根 ? 'rgba(214,232,255,.5)' : 'rgba(244,250,255,.96)'
              ctx2d.textAlign = 'left'
              const 标签 = 根 ? n.title : n.title || String(n.content || '').slice(0, 18)
              ctx2d.fillText(标签, p.x + Math.max(2, r) + 5, p.y + 4)
            }
          }
        }

        const 循环 = () => {
          if (停) return
          物理()
          物理()
          画()
          raf = requestAnimationFrame(循环)
        }

        const 挑 = (mx, my) => {
          const S = 状态.current
          if (!S) return null
          let best = null
          let bestD = 16
          for (const n of S.nodes) {
            const p = 投影(n)
            const d = Math.hypot(p.x - mx, p.y - my)
            if (d < bestD) {
              bestD = d
              best = n.id
            }
          }
          return best
        }

        const 位置上 = (e) => {
          const box = canvas.getBoundingClientRect()
          return { x: e.clientX - box.left, y: e.clientY - box.top }
        }

        let 拖 = false
        let 上一 = { x: 0, y: 0 }
        const 按下 = (e) => {
          拖 = true
          上一 = 位置上(e)
        }
        const 松开 = () => {
          拖 = false
        }
        const 移动 = (e) => {
          const S = 状态.current
          if (!S) return
          const p = 位置上(e)
          if (拖) {
            S.rotY += (p.x - 上一.x) * 0.006
            S.rotX += (p.y - 上一.y) * 0.006
            S.rotX = Math.max(-1.3, Math.min(1.3, S.rotX))
            上一 = p
            return
          }
          S.hoverId = 挑(p.x, p.y)
          canvas.style.cursor = S.hoverId ? 'pointer' : 'default'
        }
        const 滚轮 = (e) => {
          const S = 状态.current
          if (!S) return
          e.preventDefault()
          S.zoom *= e.deltaY > 0 ? 0.93 : 1.07
          S.zoom = Math.max(0.45, Math.min(3.2, S.zoom))
        }
        const 点击 = (e) => {
          const S = 状态.current
          if (!S) return
          const p = 位置上(e)
          const id = 挑(p.x, p.y)
          if (!id) {
            S.selId = null
            设选中(null)
            return
          }
          S.selId = id
          设选中(id)
        }

        canvas.addEventListener('mousedown', 按下)
        window.addEventListener('mouseup', 松开)
        canvas.addEventListener('mousemove', 移动)
        canvas.addEventListener('wheel', 滚轮, { passive: false })
        canvas.addEventListener('click', 点击)

        // ── 取数据 ──
        const 入口 = window.__dshMemoryGraph || { url: '/dsh-memory-graph/data', token: '' }
        const 请求头 = { 'x-graph-client': '1' }
        if (入口.token) 请求头['x-graph-token'] = 入口.token
        fetch(入口.url, { headers: 请求头, credentials: 'same-origin' })
          .then((r) => r.json())
          .then((data) => {
            if (data && data.ok === false) throw new Error(data.说 || '取数据失败')
            if (!data || !Array.isArray(data.nodes)) throw new Error('返回里没有 nodes')
            const 节点 = data.nodes.map((n) => ({ ...n, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, deg: 0 }))
            const byId = new Map(节点.map((n) => [n.id, n]))
            const 边 = (data.links || [])
              .filter((l) => byId.has(l.source) && byId.has(l.target))
              .map((l) => ({ ...l, s: byId.get(l.source), t: byId.get(l.target) }))
            const adj = new Map()
            for (const l of 边) {
              l.s.deg++
              l.t.deg++
              if (!adj.has(l.source)) adj.set(l.source, [])
              if (!adj.has(l.target)) adj.set(l.target, [])
              adj.get(l.source).push(l)
              adj.get(l.target).push(l)
            }
            // 斐波那契球面初始位置，按项目分组聚一点
            const 组 = new Map()
            节点.forEach((n) => {
              const g = n.layer === 'project-root' ? `root:${n.project}` : n.project || 'none'
              if (!组.has(g)) 组.set(g, [])
              组.get(g).push(n)
            })
            const 组列 = [...组.entries()]
            组列.forEach(([g, list], gi) => {
              const phi = Math.acos(1 - (2 * (gi + 0.5)) / 组列.length)
              const theta = Math.PI * (1 + Math.sqrt(5)) * (gi + 0.5)
              const cx = Math.sin(phi) * Math.cos(theta)
              const cy = Math.sin(phi) * Math.sin(theta)
              const cz = Math.cos(phi)
              const 根 = g.startsWith('root:')
              const rad = 根 ? 半径 * 1.32 : 半径
              const spread = 根 ? 0 : 0.62
              list.forEach((n, i) => {
                const a = Math.acos(1 - (2 * (i + 0.5)) / list.length)
                const b = Math.PI * (1 + Math.sqrt(5)) * (i + 0.5)
                n.x = cx * rad + Math.sin(a) * Math.cos(b) * rad * spread
                n.y = cy * rad + Math.sin(a) * Math.sin(b) * rad * spread
                n.z = cz * rad + Math.cos(a) * rad * spread
                if (根) n.fixed = { x: cx * rad, y: cy * rad, z: cz * rad }
              })
            })
            状态.current = { nodes: 节点, links: 边, adj, byId, rotX: 0.2, rotY: 0, zoom: 1.15, hoverId: null, selId: null }
            设统计(data.stats)
            raf = requestAnimationFrame(循环)
          })
          .catch((e) => {
            设错(String((e && e.message) || e))
          })

        return () => {
          停 = true
          cancelAnimationFrame(raf)
          观察?.disconnect()
          window.removeEventListener('resize', 尺寸)
          window.removeEventListener('mouseup', 松开)
          canvas.removeEventListener('mousedown', 按下)
          canvas.removeEventListener('mousemove', 移动)
          canvas.removeEventListener('wheel', 滚轮)
          canvas.removeEventListener('click', 点击)
        }
      }, [])

      // ── 右侧详情 ──
      const S = 状态.current
      const 节点 = S && 选中 ? S.byId.get(选中) : null
      const 连线 = S && 选中 && S.adj.has(选中) ? S.adj.get(选中).slice().sort((a, b) => b.weight - a.weight).slice(0, 40) : []

      return h(
        'div',
        { style: { position: 'relative', width: '100%', height: '100%', minHeight: 420, background: '#05070d', overflow: 'hidden' } },
        h('div', { ref: 盒, style: { position: 'absolute', inset: 0 } }, h('canvas', { ref: 画布, style: { display: 'block' } })),
        h(
          'div',
          { style: { position: 'absolute', left: 18, top: 14, pointerEvents: 'none', color: '#cfe3ff', font: '13px "Microsoft YaHei", system-ui, sans-serif', lineHeight: 1.7 } },
          h('div', { style: { fontSize: 17, letterSpacing: '.06em', color: '#eaf4ff', fontWeight: 600 } }, '记忆星图'),
          h(
            'div',
            { style: { opacity: 0.5 } },
            统计 ? `${统计.nodes} 个节点 · ${统计.links} 条连线 · ${统计.projects} 个项目` : 错 ? '读不到' : '星图在建…',
          ),
          h('div', { style: { opacity: 0.35, marginTop: 6 } }, '拖拽旋转 · 滚轮缩放 · 点节点看理由'),
        ),
        h(
          'div',
          { style: { position: 'absolute', left: 18, bottom: 14, pointerEvents: 'none', color: '#cfe3ff', font: '12px "Microsoft YaHei", sans-serif', lineHeight: 1.9, opacity: 0.8 } },
          Object.entries(层名).map(([k, v]) =>
            h(
              'div',
              { key: k },
              h('i', { style: { display: 'inline-block', width: 9, height: 9, borderRadius: '50%', marginRight: 7, transform: 'translateY(-1px)', background: 颜色[k] } }),
              h('span', { style: { opacity: 0.75 } }, v),
            ),
          ),
        ),
        错
          ? h(
              'div',
              { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#ff9f9f', font: '13px "Microsoft YaHei", sans-serif', textAlign: 'center', padding: 24 } },
              h('div', null, h('div', null, '星图没取到数据'), h('div', { style: { opacity: 0.7, marginTop: 8 } }, 错), h('div', { style: { opacity: 0.5, marginTop: 8 } }, '试试刷新页面；若一直这样，看 DSH 日志里 dsh-memory-graph 那条。')),
            )
          : null,
        节点
          ? h(
              'div',
              { style: { position: 'absolute', right: 0, top: 0, height: '100%', width: 360, maxWidth: '92%', background: 'rgba(8,13,24,.94)', borderLeft: '1px solid rgba(120,180,255,.16)', padding: '18px 18px 36px', overflowY: 'auto', color: '#cfe3ff', font: '13px "Microsoft YaHei", sans-serif', lineHeight: 1.75 } },
              h(
                'div',
                { style: { float: 'right', cursor: 'pointer', opacity: 0.5, fontSize: 18 }, onClick: () => { if (S) { S.selId = null; 设选中(null) } } },
                '×',
              ),
              h('div', { style: { fontSize: 15, color: '#eaf4ff', fontWeight: 600, marginBottom: 4 } }, 节点.title || 层名[节点.layer] || '记忆'),
              h(
                'div',
                { style: { fontSize: 11.5, opacity: 0.5, marginBottom: 12 } },
                [层名[节点.layer], 节点.project ? `项目：${节点.project}` : '', 节点.path ? `分类：${节点.path}` : '', 节点.updatedAt ? new Date(节点.updatedAt).toLocaleString('zh-CN') : '']
                  .filter(Boolean)
                  .join(' · '),
              ),
              h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginBottom: 14 } }, 节点.content || '（无正文）'),
              h(
                'div',
                { style: { marginBottom: 8 } },
                (节点.keywords || []).slice(0, 14).map((k) =>
                  h('span', { key: k, style: { display: 'inline-block', fontSize: 11, padding: '1px 7px', borderRadius: 20, background: 'rgba(120,180,255,.12)', margin: '0 5px 5px 0' } }, k),
                ),
              ),
              h('div', { style: { fontSize: 11, letterSpacing: '.12em', opacity: 0.45, margin: '14px 0 8px', borderTop: '1px solid rgba(120,180,255,.12)', paddingTop: 10 } }, '它连了谁 · 凭什么连'),
              连线.length === 0
                ? h('div', { style: { opacity: 0.4 } }, '没有连线')
                : 连线.map((l) => {
                    const other = l.source === 选中 ? l.target : l.source
                    const o = S.byId.get(other)
                    const name = o
                      ? o.layer === 'project-root'
                        ? `项目 · ${o.project}`
                        : o.title || `${层名[o.layer]} · ${String(o.content || '').slice(0, 24)}`
                      : other
                    return h(
                      'div',
                      {
                        key: `${l.source}|${l.target}|${l.why}`,
                        onClick: () => {
                          if (S) {
                            S.selId = other
                            设选中(other)
                          }
                        },
                        style: { padding: '7px 9px', marginBottom: 6, borderRadius: 7, background: 'rgba(120,180,255,.06)', cursor: 'pointer' },
                      },
                      h('div', { style: { color: '#9fd0ff' } }, name),
                      h('div', { style: { opacity: 0.6, fontSize: 11.5 } }, l.why || ''),
                    )
                  }),
            )
          : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register({ name: 'conversation.view', id: 'memory-graph', order: 41, label: '星图' }, MemoryGraph),
        )
      },
    }
  },
})
