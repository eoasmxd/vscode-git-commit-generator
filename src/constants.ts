export const COMMANDS = {
  GENERATE: "gitCommitGen.generate",
  ABORT: "gitCommitGen.abort",
} as const

export const CONTEXT_KEYS = {
  IS_GENERATING: "gitCommitGen.isGenerating",
} as const

export const CONFIG_SECTION = "gitCommitGen"

export const CONFIG_KEYS = {
  API_URL: "apiUrl",
  API_KEY: "apiKey",
  MODEL: "model",
  SYSTEM_PROMPT: "systemPrompt",
  PROMPT_TEMPLATE: "promptTemplate",
} as const

export const DEFAULT_CONFIG = {
  DIFF_MAX_LENGTH: 30000,
} as const

export const STATE_KEYS = {
  GENERATE_SUCCESS_COUNT: "gitCommitGen.generateSuccessCount",
} as const

export const EXTENSION_LINKS = {
  GITHUB_REPO: "https://github.com/eoasmxd/vscode-git-commit-generator",
} as const

export const USAGE_MILESTONES = {
  STAR_PROMPT_COUNT: 20,
} as const
