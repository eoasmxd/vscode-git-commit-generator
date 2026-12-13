import * as vscode from "vscode"
import { COMMANDS, CONFIG_KEYS, CONFIG_SECTION, CONTEXT_KEYS, EXTENSION_LINKS, STATE_KEYS, USAGE_MILESTONES } from "./constants"
import { getGitDiff } from "./git/diffService"
import { GitManager } from "./git/gitManager"
import { requestChatCompletion } from "./llm/openaiClient"
import { buildChatMessages } from "./llm/promptBuilder"
import type { PluginConfig } from "./types"
import { cleanCommitMessage } from "./utils/cleaner"
import { Logger } from "./utils/logger"

let currentAbortController: AbortController | undefined

export function activate(context: vscode.ExtensionContext): void {
  Logger.initialize()
  Logger.info(vscode.l10n.t("Git Commit Generator extension activated"))

  const generateCommand = vscode.commands.registerCommand(
    COMMANDS.GENERATE,
    async (sourceControl?: vscode.SourceControl) => {
      await handleGenerateCommit(context.globalState, sourceControl)
    },
  )

  const abortCommand = vscode.commands.registerCommand(COMMANDS.ABORT, () => {
    handleAbortCommit()
  })

  context.subscriptions.push(generateCommand, abortCommand, {
    dispose: () => {
      handleAbortCommit()
      Logger.dispose()
    },
  })
}

export function deactivate(): void {
  handleAbortCommit()
  Logger.dispose()
}

async function handleGenerateCommit(globalState: vscode.Memento, sourceControl?: vscode.SourceControl): Promise<void> {
  if (currentAbortController) {
    return
  }

  try {
    const repository = await GitManager.resolveRepository(sourceControl)
    const repoPath = repository.rootUri.fsPath
    const existingInput = repository.inputBox.value || ""

    const gitDiff = await getGitDiff(repoPath)
    if (!gitDiff && !existingInput.trim()) {
      vscode.window.showInformationMessage(vscode.l10n.t("No code changes detected in the current repository."))
      return
    }

    const config = getPluginConfig()
    if (!config.apiUrl || !config.model) {
      const action = await vscode.window.showErrorMessage(
        vscode.l10n.t("Missing model configuration (API URL or model name). Please configure the model service first."),
        vscode.l10n.t("Open Settings"),
      )
      if (action === vscode.l10n.t("Open Settings")) {
        await vscode.commands.executeCommand("workbench.action.openSettings", CONFIG_SECTION)
      }
      return
    }

    const messages = buildChatMessages(config, gitDiff, existingInput)

    currentAbortController = new AbortController()
    await setGeneratingState(true)

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.SourceControl,
        title: vscode.l10n.t("Generating commit message..."),
        cancellable: true,
      },
      async (_progress, token) => {
        token.onCancellationRequested(() => {
          handleAbortCommit()
        })

        const rawMessage = await requestChatCompletion(
          config,
          messages,
          currentAbortController?.signal,
        )
        repository.inputBox.value = cleanCommitMessage(rawMessage)
      },
    )

    void recordGenerateSuccess(globalState)
  } catch (error: unknown) {
    if (currentAbortController?.signal.aborted) {
      Logger.info(vscode.l10n.t("Commit generation was aborted by user."))
      return
    }

    const errorMsg = error instanceof Error ? error.message : String(error)
    Logger.error(vscode.l10n.t("Failed to generate commit message"), error)

    const action = await vscode.window.showErrorMessage(
      vscode.l10n.t("Failed to generate commit: {0}", errorMsg),
      vscode.l10n.t("Open Settings"),
      vscode.l10n.t("View Logs"),
    )
    if (action === vscode.l10n.t("Open Settings")) {
      await vscode.commands.executeCommand("workbench.action.openSettings", CONFIG_SECTION)
    } else if (action === vscode.l10n.t("View Logs")) {
      Logger.show()
    }
  } finally {
    currentAbortController = undefined
    await setGeneratingState(false)
  }
}

function handleAbortCommit(): void {
  if (currentAbortController) {
    currentAbortController.abort()
    currentAbortController = undefined
  }
  setGeneratingState(false)
}

async function setGeneratingState(isGenerating: boolean): Promise<void> {
  await vscode.commands.executeCommand("setContext", CONTEXT_KEYS.IS_GENERATING, isGenerating)
}

function getPluginConfig(): PluginConfig {
  const workspaceConfig = vscode.workspace.getConfiguration(CONFIG_SECTION)

  return {
    apiUrl: workspaceConfig.get<string>(CONFIG_KEYS.API_URL)?.trim() || "",
    apiKey: workspaceConfig.get<string>(CONFIG_KEYS.API_KEY)?.trim() || "",
    model: workspaceConfig.get<string>(CONFIG_KEYS.MODEL)?.trim() || "",
    systemPrompt: workspaceConfig.get<string>(CONFIG_KEYS.SYSTEM_PROMPT) || "",
    promptTemplate: workspaceConfig.get<string>(CONFIG_KEYS.PROMPT_TEMPLATE) || "",
  }
}

/**
 * 累计成功生成次数，并在达到里程碑时提示前往 GitHub 点星
 * Increment the successful generation count and prompt for a GitHub star upon reaching the milestone.
 */
async function recordGenerateSuccess(globalState: vscode.Memento): Promise<void> {
  try {
    const nextCount = globalState.get<number>(STATE_KEYS.GENERATE_SUCCESS_COUNT, 0) + 1
    await globalState.update(STATE_KEYS.GENERATE_SUCCESS_COUNT, nextCount)
    if (nextCount !== USAGE_MILESTONES.STAR_PROMPT_COUNT) {
      return
    }

    const starAction = vscode.l10n.t("Star on GitHub")
    const selection = await vscode.window.showInformationMessage(
      vscode.l10n.t(
        "Git Commit Generator has helped you generate {0} commits! If you find it useful, consider starring it on GitHub.",
        nextCount,
      ),
      starAction,
    )
    if (selection === starAction) {
      await vscode.env.openExternal(vscode.Uri.parse(EXTENSION_LINKS.GITHUB_REPO))
    }
  } catch {
    return
  }
}
