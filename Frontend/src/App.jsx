import { useState, useEffect, useRef, useCallback } from 'react'
import axios from 'axios'
import './App.css'
import Markdown from 'react-markdown'
import * as THREE from 'three'

// ── Debounce utility ────────────────────────────────────────────────
function useDebounce(value, delay) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

// ── Prism-style token regex (JS subset) ─────────────────────────────
const TOKEN_RULES = [
  { type: 'comment',   re: /\/\/[^\n]*/g },
  { type: 'comment',   re: /\/\*[\s\S]*?\*\//g },
  { type: 'string',    re: /`[\s\S]*?`|'[^']*'|"[^"]*"/g },
  { type: 'keyword',   re: /\b(function|return|const|let|var|if|else|for|while|class|import|export|default|new|this|typeof|throw|try|catch|async|await|from|of|in)\b/g },
  { type: 'builtin',   re: /\b(console|Math|Object|Array|Promise|Error|JSON|parseInt|parseFloat|isNaN|undefined|null|true|false|NaN|Infinity)\b/g },
  { type: 'number',    re: /\b\d+(\.\d+)?\b/g },
  { type: 'operator',  re: /[+\-*/%=<>!&|^~?:]+/g },
  { type: 'punctuation', re: /[{}()[\];,.]/g },
  { type: 'function',  re: /\b([a-zA-Z_$][\w$]*)\s*(?=\()/g },
]

function tokenize(code) {
  // Build array of {start,end,type} spans, non-overlapping, sorted
  const spans = []
  const used = new Uint8Array(code.length + 1)

  for (const rule of TOKEN_RULES) {
    rule.re.lastIndex = 0
    let m
    while ((m = rule.re.exec(code)) !== null) {
      const s = m.index, e = m.index + m[0].length
      let overlap = false
      for (let i = s; i < e; i++) { if (used[i]) { overlap = true; break } }
      if (!overlap) {
        spans.push({ s, e, type: rule.type })
        for (let i = s; i < e; i++) used[i] = 1
      }
    }
  }
  spans.sort((a, b) => a.s - b.s)

  // Build HTML
  let html = ''
  let cursor = 0
  for (const sp of spans) {
    if (cursor < sp.s) html += escHtml(code.slice(cursor, sp.s))
    html += `<span class="tok-${sp.type}">${escHtml(code.slice(sp.s, sp.e))}</span>`
    cursor = sp.e
  }
  html += escHtml(code.slice(cursor))
  return html
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ── Copilot ghost-text suggestions ─────────────────────────────────
const SUGGESTIONS = [
  { trigger: 'function sum',   ghost: '(a, b) {\n  return a + b;\n}' },
  { trigger: 'console.',       ghost: 'log()' },
  { trigger: 'return',        ghost: ' result;' },
  { trigger: 'const ',        ghost: 'name = ' },
  { trigger: 'async function', ghost: ' fetchData() {\n  const res = await fetch(url);\n  return res.json();\n}' },
  { trigger: 'for (',         ghost: 'let i = 0; i < arr.length; i++) {' },
  { trigger: 'if (',          ghost: 'condition) {\n  \n}' },
  { trigger: 'try {',         ghost: '\n  \n} catch (err) {\n  console.error(err);\n}' },
]

function getGhostText(code) {
  const lines = code.split('\n')
  const lastLine = lines[lines.length - 1].trimStart()
  for (const s of SUGGESTIONS) {
    if (lastLine.startsWith(s.trigger) && lastLine.length > s.trigger.length - 3) {
      return s.ghost
    }
  }
  return ''
}

// ══════════════════════════════════════════════════════════════════
//  THREE.JS SCENE
// ══════════════════════════════════════════════════════════════════
function useThreeScene(canvasRef) {
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(canvas.clientWidth, canvas.clientHeight)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, canvas.clientWidth / canvas.clientHeight, 0.1, 200)
    camera.position.set(0, 0, 30)

    // ── Cyber Grid (BufferGeometry) ──────────────────────────────
    const GRID_SIZE = 80
    const GRID_STEP = 4
    const gridPositions = []
    for (let x = -GRID_SIZE; x <= GRID_SIZE; x += GRID_STEP) {
      gridPositions.push(x, 0, -GRID_SIZE, x, 0, GRID_SIZE)
    }
    for (let z = -GRID_SIZE; z <= GRID_SIZE; z += GRID_STEP) {
      gridPositions.push(-GRID_SIZE, 0, z, GRID_SIZE, 0, z)
    }
    const gridGeo = new THREE.BufferGeometry()
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3))
    const gridMat = new THREE.LineBasicMaterial({ color: 0x00ff41, transparent: true, opacity: 0.07 })
    const grid = new THREE.LineSegments(gridGeo, gridMat)
    grid.rotation.x = -Math.PI / 6
    grid.position.y = -10
    scene.add(grid)

    // ── Floating Particles (BufferGeometry) ─────────────────────
    const PARTICLE_COUNT = 300
    const pPos = new Float32Array(PARTICLE_COUNT * 3)
    const pVel = new Float32Array(PARTICLE_COUNT * 3)
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      pPos[i * 3]     = (Math.random() - 0.5) * 120
      pPos[i * 3 + 1] = (Math.random() - 0.5) * 80
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 60
      pVel[i * 3 + 1] = -(Math.random() * 0.015 + 0.003)
    }
    const particleGeo = new THREE.BufferGeometry()
    particleGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3))
    const particleMat = new THREE.PointsMaterial({
      color: 0x00ff41, size: 0.18, transparent: true, opacity: 0.5, sizeAttenuation: true,
    })
    const particles = new THREE.Points(particleGeo, particleMat)
    scene.add(particles)

    // ── Horizontal Scan Lines (BufferGeometry) ───────────────────
    const scanPositions = []
    for (let y = -40; y <= 40; y += 0.6) {
      scanPositions.push(-70, y, 0, 70, y, 0)
    }
    const scanGeo = new THREE.BufferGeometry()
    scanGeo.setAttribute('position', new THREE.Float32BufferAttribute(scanPositions, 3))
    const scanMat = new THREE.LineBasicMaterial({ color: 0x00ff41, transparent: true, opacity: 0.015 })
    const scanLines = new THREE.LineSegments(scanGeo, scanMat)
    scene.add(scanLines)

    // ── HEX Rings (BufferGeometry) ───────────────────────────────
    function makeRing(radius, segs, y, z) {
      const pts = []
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2
        pts.push(Math.cos(a) * radius, y, Math.sin(a) * radius + z)
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x00b8ff, transparent: true, opacity: 0.12 }))
    }
    const rings = [makeRing(18, 64, -6, -8), makeRing(26, 64, -8, -15), makeRing(12, 64, -4, -5)]
    rings.forEach(r => scene.add(r))

    // ── Matrix rain columns (BufferGeometry) ─────────────────────
    const COLS = 30
    const dropPositions = new Float32Array(COLS * 3)
    const dropSpeeds   = new Float32Array(COLS)
    for (let i = 0; i < COLS; i++) {
      dropPositions[i * 3]     = (Math.random() - 0.5) * 100
      dropPositions[i * 3 + 1] = (Math.random()) * 60
      dropPositions[i * 3 + 2] = -20
      dropSpeeds[i] = Math.random() * 0.2 + 0.05
    }
    const rainGeo = new THREE.BufferGeometry()
    rainGeo.setAttribute('position', new THREE.Float32BufferAttribute(dropPositions, 3))
    const rainMat = new THREE.PointsMaterial({ color: 0x00ff41, size: 0.5, transparent: true, opacity: 0.35 })
    const rain = new THREE.Points(rainGeo, rainMat)
    scene.add(rain)

    // ── Animation loop ───────────────────────────────────────────
    let frame
    let t = 0
    function animate() {
      frame = requestAnimationFrame(animate)
      t += 0.008

      // Slow grid drift
      grid.position.z = (t * 1.5) % GRID_STEP

      // Particle rain
      const pos = particleGeo.attributes.position.array
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        pos[i * 3 + 1] += pVel[i * 3 + 1]
        if (pos[i * 3 + 1] < -40) pos[i * 3 + 1] = 40
      }
      particleGeo.attributes.position.needsUpdate = true

      // Matrix drops
      const rpos = rainGeo.attributes.position.array
      for (let i = 0; i < COLS; i++) {
        rpos[i * 3 + 1] -= dropSpeeds[i]
        if (rpos[i * 3 + 1] < -40) rpos[i * 3 + 1] = 40
      }
      rainGeo.attributes.position.needsUpdate = true

      // Rings pulse
      rings.forEach((r, i) => {
        r.rotation.y = t * (0.1 + i * 0.05)
        r.material.opacity = 0.08 + Math.sin(t + i) * 0.04
      })

      // Subtle camera sway
      camera.position.x = Math.sin(t * 0.3) * 2
      camera.position.y = Math.cos(t * 0.2) * 1
      camera.lookAt(0, 0, 0)

      renderer.render(scene, camera)
    }
    animate()

    // Resize
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth, h = canvas.clientHeight
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    })
    observer.observe(canvas)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      renderer.dispose()
    }
  }, [canvasRef])
}

// ══════════════════════════════════════════════════════════════════
//  SYNTAX HIGHLIGHTED EDITOR
// ══════════════════════════════════════════════════════════════════
function CodeEditor({ value, onChange }) {
  const textareaRef  = useRef(null)
  const highlightRef = useRef(null)
  const lineNumRef   = useRef(null)

  const debouncedCode = useDebounce(value, 380)
  const ghost = getGhostText(debouncedCode)

  // Use CSS transform to scroll highlight layer — GPU-accelerated, no layout cost,
  // and doesn't mess with the textarea's own caret hit-testing.
  function syncScroll() {
    const ta = textareaRef.current
    if (!ta) return
    if (highlightRef.current) {
      // Shift highlight content by scroll offset so it aligns with textarea viewport
      highlightRef.current.style.transform =
        `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`
    }
    if (lineNumRef.current) {
      lineNumRef.current.scrollTop = ta.scrollTop
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Tab') {
      e.preventDefault()
      const ta    = textareaRef.current
      const start = ta.selectionStart
      const end   = ta.selectionEnd
      if (ghost && start === end) {
        const newCode = value.slice(0, start) + ghost + value.slice(start)
        onChange(newCode)
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + ghost.length
        })
      } else {
        const newCode = value.slice(0, start) + '  ' + value.slice(end)
        onChange(newCode)
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 2
        })
      }
    }
  }

  const highlighted = tokenize(value)
  const lines = value.split('\n')

  return (
    <div className="editor-wrap">
      {/* Line numbers */}
      <div ref={lineNumRef} className="line-numbers" aria-hidden="true">
        {lines.map((_, i) => (
          <span key={i} className="ln">{i + 1}</span>
        ))}
      </div>

      <div className="editor-inner">
        {/*
          Layer 1 — highlight: positioned at top-left of editor-inner,
          shifted by transform to match textarea scroll. NOT scrollable itself.
        */}
        <pre
          ref={highlightRef}
          className="highlight-layer"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: highlighted }}
        />

        {/* Layer 2 — ghost suggestion */}
        {ghost && (
          <pre className="ghost-layer" aria-hidden="true">
            <span className="ghost-spacer">{value}</span>
            <span className="ghost-text">{ghost}</span>
          </pre>
        )}

        {/*
          Layer 3 — textarea: receives all input.
          Text is made invisible via rgba(0,0,0,0) — NOT color:transparent or
          -webkit-text-fill-color:transparent, both of which break caret hit-testing.
        */}
        <textarea
          ref={textareaRef}
          className="code-textarea"
          value={value}
          onChange={e => onChange(e.target.value)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-label="Code input"
        />
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
//  REVIEW PANEL – structured sections
// ══════════════════════════════════════════════════════════════════
function ReviewPanel({ review, loading }) {
  if (loading) {
    return (
      <div className="review-panel scanning">
        <div className="scan-header">
          <span className="scan-label">▶ SCANNING</span>
          <span className="blink-dot" />
        </div>
        <div className="scan-bars">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="scan-bar" style={{ animationDelay: `${i * 0.12}s` }} />
          ))}
        </div>
        <p className="scan-status">Analyzing code structure...</p>
      </div>
    )
  }

  if (!review) {
    return (
      <div className="review-panel empty">
        <div className="empty-icon">{'{ }'}</div>
        <p className="empty-msg">Run a review to see AI analysis</p>
        <p className="empty-sub">Press <kbd>ANALYZE</kbd> to begin scan</p>
      </div>
    )
  }

  return (
    <div className="review-panel">
      <div className="review-header">
        <span className="review-badge">SCAN COMPLETE</span>
        <span className="review-ts">{new Date().toLocaleTimeString()}</span>
      </div>
      <div className="review-body">
        <Markdown
          components={{
            h1: ({children}) => <h1 className="r-h1">{children}</h1>,
            h2: ({children}) => <h2 className="r-h2">{children}</h2>,
            h3: ({children}) => <h3 className="r-h3">{children}</h3>,
            p:  ({children}) => <p className="r-p">{children}</p>,
            li: ({children}) => <li className="r-li">▸ {children}</li>,
            ul: ({children}) => <ul className="r-ul">{children}</ul>,
            ol: ({children}) => <ol className="r-ol">{children}</ol>,
            strong: ({children}) => <strong className="r-strong">{children}</strong>,
            code: ({inline, children}) =>
              inline
                ? <code className="r-code-inline">{children}</code>
                : <pre className="r-code-block"><code>{children}</code></pre>,
          }}
        >
          {review}
        </Markdown>
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
//  APP ROOT
// ══════════════════════════════════════════════════════════════════
function App() {
  const canvasRef = useRef(null)
  useThreeScene(canvasRef)

  const [code, setCode] = useState(`function sum() {\n  return 1 + 1;\n}`)
  const [review, setReview] = useState('')
  const [loading, setLoading] = useState(false)
  const [glitch, setGlitch] = useState(false)

  async function reviewCode() {
    setLoading(true)
    setGlitch(true)
    setTimeout(() => setGlitch(false), 600)
    try {
      const res = await axios.post('http://localhost:3000/ai/get-review', { code })
      setReview(res.data)
    } catch (err) {
      setReview('> ERROR: Could not connect to AI engine.\n\n```\n' + err.message + '\n```')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={`app-root${glitch ? ' glitch' : ''}`}>
      {/* Three.js background canvas */}
      <canvas ref={canvasRef} className="three-canvas" aria-hidden="true" />

      {/* CRT overlay effects */}
      <div className="crt-overlay" aria-hidden="true" />
      <div className="scanline-overlay" aria-hidden="true" />
      <div className="vignette" aria-hidden="true" />

      {/* Top HUD bar */}
      <header className="hud-bar">
        <div className="hud-left">
          <span className="hud-icon">⬡</span>
          <span className="hud-title">CODEREV<span className="hud-accent">_AI</span></span>
          <span className="hud-version">v2.0.1</span>
        </div>
        <div className="hud-center">
          <span className="hud-status-dot" />
          <span className="hud-status">SYSTEM ONLINE</span>
        </div>
        <div className="hud-right">
          <span className="hud-time">{new Date().toLocaleDateString()}</span>
        </div>
      </header>

      {/* Main workspace */}
      <main className="workspace">
        {/* LEFT – Editor pane */}
        <section className="pane pane-editor" aria-label="Code editor">
          <div className="pane-header">
            <span className="pane-icon">◈</span>
            <span className="pane-title">INPUT TERMINAL</span>
            <div className="pane-dots">
              <span /><span /><span />
            </div>
          </div>

          <CodeEditor value={code} onChange={setCode} />

          <div className="editor-footer">
            <span className="footer-hint">
              <kbd>Tab</kbd> to accept suggestion
            </span>
            <button
              className="analyze-btn"
              onClick={reviewCode}
              disabled={loading}
              aria-label="Analyze code"
            >
              {loading ? (
                <><span className="btn-spinner" /> ANALYZING</>
              ) : (
                <><span className="btn-icon">▶</span> ANALYZE</>
              )}
            </button>
          </div>
        </section>

        {/* RIGHT – Review pane */}
        <section className="pane pane-review" aria-label="Code review output">
          <div className="pane-header">
            <span className="pane-icon">◉</span>
            <span className="pane-title">ANALYSIS READOUT</span>
            <div className="pane-signal">
              <span className="sig" /><span className="sig" /><span className="sig" />
            </div>
          </div>

          <ReviewPanel review={review} loading={loading} />
        </section>
      </main>
    </div>
  )
}

export default App
