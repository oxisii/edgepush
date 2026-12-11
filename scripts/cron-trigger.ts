export const DEFAULT_CRON_INTERVAL_MINUTES = 5;
export const ALLOWED_CRON_INTERVALS = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60];

export const isValidCronInterval = (value: number): boolean =>
  Number.isInteger(value) && value >= 1 && value <= 60 && 60 % value === 0;

/** 60 分钟用每小时整点形式 */
export const cronExpressionFor = (minutes: number): string =>
  minutes === 60 ? '0 * * * *' : `*/${minutes} * * * *`;

/**
 * 解析 CRON_INTERVAL_MINUTES：未设置默认 5 分钟；非法值回落 5 分钟并在日志明示
 */
export const resolveCronTrigger = (
  raw: string | undefined,
): { minutes: number; expression: string } => {
  if (raw === undefined || raw.trim() === '') {
    const minutes = DEFAULT_CRON_INTERVAL_MINUTES;
    console.log(`CRON_INTERVAL_MINUTES 未设置，cron 触发器默认 ${cronExpressionFor(minutes)}（每 ${minutes} 分钟）`);
    return { minutes, expression: cronExpressionFor(minutes) };
  }
  const parsed = Number(raw.trim());
  if (!isValidCronInterval(parsed)) {
    const minutes = DEFAULT_CRON_INTERVAL_MINUTES;
    console.log(`CRON_INTERVAL_MINUTES=${raw} 不合法（合法值为整除 60 的分钟数：${ALLOWED_CRON_INTERVALS.join('/')}），回落为 ${minutes} 分钟，触发器 ${cronExpressionFor(minutes)}`);
    return { minutes, expression: cronExpressionFor(minutes) };
  }
  const expression = cronExpressionFor(parsed);
  console.log(`Cron 触发器：${expression}（CRON_INTERVAL_MINUTES=${parsed}）`);
  return { minutes: parsed, expression };
};
