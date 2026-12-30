/** Online Playground (Machinations Economy & Mechanics Sandbox) English copy */
export default {
  brand: {
    backHome: '← Official Site',
    badge: 'ONLINE PLAYGROUND',
    subtitle: 'Game Mechanics & Economy Sandbox · Zero-Install Live Demo',
    autoSaved: 'Auto-saved in browser',
    resetDemo: 'Reset Preset'
  },
  presets: {
    label: 'Live Presets:',
    deck: '🃏 Deckbuilder Loop',
    balatro: '🤡 Balatro Mults',
    gacha: '💎 Gacha Soft/Hard Pity',
    survivor: '⚔️ Survivor Waves',
    onmyoji: '🔥 Speed ATB & Orbs',
    tower: '🏰 20-Wave Tower Defense',
    idle: '🏭 Idle Tycoon'
  },
  modes: {
    simple: '✦ Simple Create',
    pro: '⚙ Pro Blueprint',
    playableBtn: '🎮 Playable Card HUD',
    curveDragBtn: '📈 120fps Curve Goal-Seek',
    shareLink: '🔗 Share Preset URL',
    linkCopied: '✓ Link Copied'
  },
  proTriggers: {
    aiWishBtn: '✨ AI Prompt-to-Diagram',
    mcpBtn: '🔌 Claude / Cursor MCP',
    downstreamBtn: '🔗 Downstream Pipeline ▾',
    saveProjectBtn: '💾 Save to Local Project',
    downloadCta: '⬇ Download Full Desktop App (Free)',
    dsPlayableHtml: '🕹️ Wire to One-Prompt Playable HTML5 Game',
    dsSpine: '🦴 Wire to 2D Rigging Stage (Spine 2D Export)',
    dsNovel: '📚 Wire to Novel & 5-Stage Short Drama Studio'
  },
  banner: {
    tip: '💡 Pro Tip: Press ▶ below to simulate, switch to "Playable Card Prototype" to play hands-on, or drag chart curves directly in "Results" for 120fps inverse Goal-Seek!',
    tryAiLink:
      'Want AI to synthesize full economy diagrams from a single sentence? Get the free Desktop App →',
    dismiss: 'Dismiss'
  },
  toast: {
    exportedTitle: 'Exported {file}!',
    exportedBody:
      'Connect Game Mechanics, Numerical System and Economy Model on the same desktop canvas.',
    exportedAction: 'Explore Full Desktop App →',
    importedOk: 'Imported diagram: {title}',
    importedErr: 'Import failed: please select a valid Machinations JSON file'
  },
  modal: {
    eyebrow: 'AI ART ENGINE · DESKTOP FULL EDITION (v10.0.2)',
    closeAria: 'Close dialog',
    freeTag: 'GPL-3.0 Free & Open Source · 100% Local Projects · Built-in Zero-Key Demo',
    reasons: {
      ai_agent: {
        badge: '✨ AI Agent Prompt-to-Diagram & Auto-Balancing',
        title: 'AI natural-language diagram synthesis runs in the Full Desktop Edition',
        desc: 'The web Playground runs our pure client-side simulation engine. In the free Desktop Edition, simply describe a mechanic in chat (e.g. "Build a gacha soft-pity banner with starglitter exchange and stamina sink") and the built-in Agent wires the topology, runs Monte Carlo checks, and fixes inflation automatically — with Zero-Key trial or 30+ cloud/Ollama BYOK models.'
      },
      downstream: {
        badge: '🔗 Multimodal DAG Downstream Pipeline',
        title: 'Connect your economy sandbox to 10+ production studios on Desktop',
        desc: 'The web app includes Game Mechanics, Numerical System and Economy Model. Link multiple nodes on the desktop canvas.'
      },
      mcp: {
        badge: '🔌 102-Tool Local Bi-Directional MCP Server',
        title: 'Let Claude Code, Cursor & Codex drive your economy and art pipelines',
        desc: 'Use the local MCP server in the desktop app to inspect curves, tune parameters and export code.'
      },
      workspace: {
        badge: '💾 Local Multi-Project Disk Persistence & PNG-as-Workflow',
        title: 'Save multi-project workspaces locally with 6-session parallel Agents',
        desc: 'Browser edits are cached in localStorage only. Export your current .mx.json below, install the Desktop Edition, and import it with zero loss — unlocking 100% local disk projects, 24h scheduled runs, and aiae:graph PNG-as-Workflow.'
      },
      export_nudge: {
        badge: '🚀 Go from Economy Loop to Complete Game Assets',
        title: 'Tune parameters and export animation and playable prototypes',
        desc: 'Continue editing your model, create Spine 2D animations or build HTML5 prototypes in the desktop app.'
      },
      cta: {
        badge: '🎁 Unlock All 10+ Specialized Dive Studios & AI Agents',
        title: 'Download AI Art Engine Desktop — Free & Open Source (GPL-3.0)',
        desc: 'This browser sandbox is just 1 of 10+ specialized Dive workbenches inside AI Art Engine. Get the full desktop studio for Windows, macOS, and Linux — no subscriptions, no cloud lock-in, and built-in Zero-Key live demo.'
      }
    },
    highlightsTitle: 'What you unlock in the Full Desktop Edition:',
    highlights: {
      h1Title: 'Embedded AI Chat & 6-Session Parallelism',
      h1Desc: 'Design mechanics, tune values and write scripts.',
      h2Title: 'Numerical System and Economy Model',
      h2Desc: 'Define inputs, tables, formulas and processes and track changes through the ledger.',
      h3Title: 'Spine 2D Rigging & Playable HTML5 Games',
      h3Desc: 'Static art to Spine 2D bundles; headless Chromium smoke-tested web games',
      h4Title: '102-Tool MCP & 21-Genre Short Drama Studio',
      h4Desc: 'Claude Code / Cursor / Blender MCP + locked-cast episodes to CapCut drafts'
    },
    carryWorkTitle: 'Bring your current sandbox work seamlessly:',
    carryWorkDesc:
      'Save the diagram as .mx.json and use Import JSON in the desktop Game Mechanics node.',
    exportCurrentBtn: '📦 Export Current .mx.json',
    primaryWin: '⬇ Download for Windows (.exe)',
    primaryMac: '⬇ Download for macOS (.dmg)',
    primaryLinux: '⬇ Download for Linux (.AppImage)',
    allPlatforms: 'All Platforms & Checksums (GitHub Releases)',
    giteeMirror: 'China Fast Mirror (Gitee Releases)',
    mcpSnippetLabel: 'Zero-dep MCP bridge once Desktop is running:',
    continueSandbox: 'Keep Playing in Browser Sandbox'
  }
} as const
