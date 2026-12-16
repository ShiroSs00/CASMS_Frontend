/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_CASMS_RUNTIME_MODE?: 'clean-core' | 'legacy'
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
