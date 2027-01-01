// Only the custom view bridge is available here. The SDK also declares
// QuickJS globals, so its declarations belong in the host check only.
interface PageTheme {
  mode: 'light' | 'dark'
  tokens: Readonly<Record<string, string>>
}

interface ComposerPreferences {
  readonly modelLine: { order: readonly string[]; hidden: readonly string[]; source: 'full' | 'nearest' }
  readonly indicators: readonly string[]
  readonly tokenUnit: 'locale' | 'kmb'
  readonly limits?: 'used' | 'left'
  readonly thread?: {
    readonly thoughtExpand: 'collapsed' | 'expanded'
    readonly autoExpandTools: 'none' | 'failed' | 'all'
    readonly autoExpandDepth: 'groups' | 'details' | 'full'
  }
}

declare const kettu: {
  readonly composer?: ComposerPreferences
  onComposer?(listener: (value: ComposerPreferences) => void): () => void
  readonly locale: string
  readonly theme: PageTheme
  postMessage(message: import('./groups').UiCommand): void
  onMessage(listener: (message: unknown) => void): () => void
  onTheme(listener: (theme: PageTheme) => void): () => void
  onLocale(listener: (locale: string) => void): () => void
}

// dom.js keys both text nodes and elements during reconciliation.
interface Node {
  renderKey?: string | number
}
