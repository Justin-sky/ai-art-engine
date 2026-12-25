import { describe, expect, it } from 'vitest'
import { join, resolve } from 'node:path'
import {
  chatReferenceCandidatePaths,
  extractChatImageReferencePaths,
  isLocalAbsolutePath,
  isSameProjectRoot,
  toChatReferencePath
} from '../src/shared/chatReferencePaths'

const OPEN_PROJECT = 'C:\\Users\\Administrator\\Downloads\\testzzz'
const SESSION_PROJECT = 'F:\\aircraft\\gitee\\ai-art-engine'

describe('chat @reference roots (pasted media lives in the open project, session may belong to another)', () => {
  it('compares project roots case-insensitively with unified separators', () => {
    expect(isSameProjectRoot('C:\\A\\B\\', 'c:/a/b')).toBe(true)
    expect(isSameProjectRoot(OPEN_PROJECT, SESSION_PROJECT)).toBe(false)
    expect(isSameProjectRoot('', '')).toBe(false)
  })

  it('keeps relative @Assets/... when the session project is the open project', () => {
    expect(
      toChatReferencePath('Assets/Images/Paste/shot.png', {
        fileRoot: OPEN_PROJECT,
        sessionRoot: 'c:/users/administrator/downloads/testzzz/'
      })
    ).toBe('Assets/Images/Paste/shot.png')
    // 无法判定会话工程时保持原写法
    expect(toChatReferencePath('Assets/a.png', { fileRoot: OPEN_PROJECT, sessionRoot: '' })).toBe(
      'Assets/a.png'
    )
  })

  it('writes an absolute path when the session belongs to another mounted project', () => {
    expect(
      toChatReferencePath('Assets\\Images\\Paste\\shot.png', {
        fileRoot: OPEN_PROJECT,
        sessionRoot: SESSION_PROJECT
      })
    ).toBe('C:/Users/Administrator/Downloads/testzzz/Assets/Images/Paste/shot.png')
    expect(
      toChatReferencePath('C:\\x\\y.png', { fileRoot: OPEN_PROJECT, sessionRoot: SESSION_PROJECT })
    ).toBe('C:/x/y.png')
  })

  it('extracts relative and absolute image references, including paths with spaces', () => {
    const task =
      '看 @Assets/Images/Paste/a.png 和 @C:/Users/John Doe/Downloads/demo/a.png，再看 @/tmp/my shots/b.webp、@Assets/Images/Paste/a.png 重复 @Assets/note.txt 不是图片'
    expect(extractChatImageReferencePaths(task)).toEqual([
      'Assets/Images/Paste/a.png',
      'C:/Users/John Doe/Downloads/demo/a.png',
      '/tmp/my shots/b.webp'
    ])
    expect(extractChatImageReferencePaths('@image:Assets\\c.jpeg')).toEqual(['Assets/c.jpeg'])
  })

  it('resolves candidates in order: absolute itself, session root, then the open project fallback', () => {
    expect(
      chatReferenceCandidatePaths(
        'Assets/Images/Paste/a.png',
        { sessionRoot: SESSION_PROJECT, openProjectRoot: OPEN_PROJECT },
        join,
        resolve
      )
    ).toEqual([
      resolve(join(SESSION_PROJECT, 'Assets/Images/Paste/a.png')),
      resolve(join(OPEN_PROJECT, 'Assets/Images/Paste/a.png'))
    ])
    // 会话工程就是打开工程时不重复给同一个候选
    expect(
      chatReferenceCandidatePaths(
        'Assets/a.png',
        { sessionRoot: OPEN_PROJECT, openProjectRoot: 'c:/users/administrator/downloads/testzzz' },
        join,
        resolve
      )
    ).toEqual([resolve(join(OPEN_PROJECT, 'Assets/a.png'))])
    expect(
      chatReferenceCandidatePaths(
        'D:\\shots\\a.png',
        { sessionRoot: SESSION_PROJECT, openProjectRoot: OPEN_PROJECT },
        join,
        resolve
      )
    ).toEqual([resolve('D:\\shots\\a.png')])
    expect(chatReferenceCandidatePaths('', { sessionRoot: '' }, join, resolve)).toEqual([])
  })

  it('detects local absolute paths only', () => {
    expect(isLocalAbsolutePath('C:\\x\\y.png')).toBe(true)
    expect(isLocalAbsolutePath('/tmp/y.png')).toBe(true)
    expect(isLocalAbsolutePath('studio-media://local/?path=x')).toBe(false)
    expect(isLocalAbsolutePath('https://example.com/a.png')).toBe(false)
    expect(isLocalAbsolutePath('Assets/a.png')).toBe(false)
  })
})
