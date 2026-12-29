const zh = {
  title: '会话工作区',
  ready: '自动隔离',
  isolated: '独立工作树',
  local: '本地目录',
  merged: '已合并',
  conflict: '合并冲突',
  error: '工作区异常',
  source: '原项目',
  folder: '会话目录',
  preparing: '正在检查工作区…',
  failed: '无法访问会话工作区，请检查项目路径和 Git 后重试。',
  outside: '只能在此会话的工作树中编辑项目文件。',
  unsaved: '请先保存或关闭工作台中尚未保存的会话文件。',
  readyHint: '首次执行可写任务时会自动创建独立的 Git 工作树。其他会话不会直接改动这里的文件。',
  localHint: '不同会话共用此非 Git 目录。其他会话正在写入时，请等它完成后再试。',
  mergeHint: '合并会把本会话的改动写入原项目，供你检查和提交。不会自动提交或推送。',
  conflictHint: '这些文件有重叠改动。原项目未被修改，请对照两个目录处理冲突，再重新检查。',
  mergedHint: '改动已写入原项目。你可以继续在这个独立工作树中开发。',
  running: '任务结束后可以合并。',
  empty: '没有待合并的改动',
  changes: '待合并文件',
  check: '重新检查',
  open: '打开目录',
  view: '查看文件',
  merge: '合并到原项目',
  close: '关闭',
  unmerged: '此会话仍有未合并的改动。继续将移除会话入口，工作树会保留在磁盘上。',
  unchecked: '暂时无法确认是否有未合并的改动。请先检查会话工作区。'
}

const en: typeof zh = {
  title: 'Session workspace',
  ready: 'Auto-isolate',
  isolated: 'Worktree',
  local: 'Local',
  merged: 'Merged',
  conflict: 'Merge conflicts',
  error: 'Workspace error',
  source: 'Original project',
  folder: 'Session folder',
  preparing: 'Checking workspace…',
  failed: 'Unable to access the session workspace. Check the project path and Git, then retry.',
  outside: 'Only files in this session’s worktree can be edited here.',
  unsaved: 'Save or close the unsaved worktree files in the editor first.',
  readyHint: 'The first task that can edit files creates a separate Git worktree for this session.',
  localHint:
    'Sessions share this non-Git folder. If another session is writing, retry when it finishes.',
  mergeHint:
    'Merge applies these changes to the original project for review. It leaves them uncommitted and does not push.',
  conflictHint:
    'The original project is unchanged. Compare both folders, reconcile the listed files and check again.',
  mergedHint: 'Changes applied to the original project. You can continue working in this worktree.',
  running: 'Merge is available when the task finishes.',
  empty: 'No pending changes',
  changes: 'Files to merge',
  check: 'Check again',
  open: 'Open folder',
  view: 'View file',
  merge: 'Merge into project',
  close: 'Close',
  unmerged:
    'This session has unmerged changes. Continuing will remove the session but keep its worktree on disk.',
  unchecked: 'Could not verify pending changes. Check the workspace before removing this session.'
}

export const worktreeLabels = (locale: string) => (/^en/i.test(locale) ? en : zh)
