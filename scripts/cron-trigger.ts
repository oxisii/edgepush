import {
  ALLOWED_CRON_INTERVALS,
  cronExpressionFor,
  DEFAULT_CRON_INTERVAL_MINUTES,
  isValidCronIntervalMinutes,
} from '../lib/task-schedule';

export const resolveCronTrigger = (
  raw: string | undefined,
): { minutes: number; expression: string } => {
  if (raw === undefined || raw.trim() === '') {
    const minutes = DEFAULT_CRON_INTERVAL_MINUTES;
    console.log(`CRON_INTERVAL_MINUTES 未设置，cron 触发器默认 ${cronExpressionFor(minutes)}（每 ${minutes} 分钟）`);
    return { minutes, expression: cronExpressionFor(minutes) };
  }
  const parsed = Number(raw.trim());
  if (!isValidCronIntervalMinutes(parsed)) {
    const minutes = DEFAULT_CRON_INTERVAL_MINUTES;
    console.log(`CRON_INTERVAL_MINUTES=${raw} 不合法（合法值为整除 60 的分钟数：${ALLOWED_CRON_INTERVALS.join('/')}），回落为 ${minutes} 分钟，触发器 ${cronExpressionFor(minutes)}`);
    return { minutes, expression: cronExpressionFor(minutes) };
  }
  const expression = cronExpressionFor(parsed);
  console.log(`Cron 触发器：${expression}（CRON_INTERVAL_MINUTES=${parsed}）`);
  return { minutes: parsed, expression };
};
