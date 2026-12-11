// alarm 兜底：定时自检允许失败，但绝不能抛异常（否则会像额度耗尽时那样被反复报错）。
// 抽成独立纯函数，便于在 vitest 里直接验证“出错也不抛异常”。

export async function runAlarmSafely(job: () => Promise<void>, onError: (error: unknown) => void): Promise<void> {
  try {
    await job()
  } catch (error) {
    try {
      onError(error)
    } catch {
      // 连错误回调都失败也要吞掉，alarm 不能抛异常
    }
  }
}
