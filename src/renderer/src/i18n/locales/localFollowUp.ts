const zh = {
  game: '试玩时应该重点检查哪些操作和关卡？',
  image: '这张图的构图和配色还能怎么改进？',
  video: '哪些镜头的节奏或衔接还可以改进？',
  changes: '这次改动最需要补哪些回归测试？',
  plan: '怎么判断第一步已经完成？',
  compare: '结合我的需求，你更推荐哪一种？',
  example: '能用一个简单的例子演示一下吗？'
}

const en: typeof zh = {
  game: 'Which controls and levels should I focus on when playtesting?',
  image: 'How could I improve the composition and colors of this image?',
  video: 'Which shots need better pacing or smoother transitions?',
  changes: 'Which regression tests should I add for these changes?',
  plan: 'How will I know when the first step is complete?',
  compare: 'Which option would you recommend for my needs?',
  example: 'Can you show me a simple example?'
}

export const followUpLabels = (english: boolean) => (english ? en : zh)
