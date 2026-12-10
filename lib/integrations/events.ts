import type { IntegrationProvider } from "@/lib/db/schema/integrations"

export interface NormalizedEvent {
  event: string
  title: string
  body: string
  url?: string
  [key: string]: any
}

function repoFullName(payload: any): string {
  return payload?.repository?.full_name ?? payload?.repo?.full_name ?? ""
}

/** 把各平台 webhook 事件归一化成统一 body，无需推送的事件返回 null */
export function normalizeEvent(
  provider: IntegrationProvider,
  payload: any,
  headers: Record<string, string | null>,
): NormalizedEvent | null {
  switch (provider) {
    case "github": {
      const event = headers["x-github-event"] || ""
      const repo = repoFullName(payload)
      if (event === "workflow_run" && payload?.action === "completed") {
        const conclusion = payload?.workflow_run?.conclusion
        if (conclusion && conclusion !== "success") {
          return {
            event: "workflow_failed",
            title: `【GitHub】工作流失败：${payload?.workflow_run?.name ?? "unknown"}`,
            body: `仓库：${repo}\n工作流：${payload?.workflow_run?.name}\n结论：${conclusion}\n时间：${payload?.workflow_run?.run_started_at ?? ""}`.trim(),
            url: payload?.workflow_run?.html_url,
            repo,
            workflow: payload?.workflow_run?.name,
            conclusion,
          }
        }
        return null
      }
      if (event === "deployment_status") {
        const state = payload?.deployment_status?.state
        return {
          event: state === "success" ? "deployment_success" : "deployment_failed",
          title: `【GitHub】部署${state === "success" ? "成功" : "失败"}：${repo}`,
          body: `仓库：${repo}\n环境：${payload?.deployment?.environment ?? ""}\n状态：${state}\n描述：${payload?.deployment_status?.description ?? ""}`.trim(),
          url: payload?.deployment_status?.target_url ?? payload?.deployment?.url,
          repo,
          environment: payload?.deployment?.environment,
          state,
        }
      }
      if (event === "release" && payload?.action === "published") {
        return {
          event: "release_published",
          title: `【GitHub】新版本发布：${repo} ${payload?.release?.tag_name ?? ""}`,
          body: `仓库：${repo}\n版本：${payload?.release?.tag_name}\n名称：${payload?.release?.name ?? ""}\n${payload?.release?.body ?? ""}`.trim(),
          url: payload?.release?.html_url,
          repo,
          tag: payload?.release?.tag_name,
        }
      }
      return null
    }
    case "vercel": {
      const type: string = payload?.type ?? ""
      const project = payload?.project?.name ?? payload?.payload?.project?.name ?? ""
      const url = payload?.payload?.deployment?.url ?? payload?.deployment?.url ?? ""
      if (type === "deployment.succeeded" || type === "deployment.ready") {
        return {
          event: "deployment_succeeded",
          title: `【Vercel】部署成功：${project}`,
          body: `项目：${project}\n部署：${url}\n目标：${payload?.target ?? payload?.payload?.target ?? ""}`.trim(),
          url: url ? `https://${url}` : undefined,
          project,
          deploymentUrl: url,
        }
      }
      if (type === "deployment.error" || type === "deployment.canceled") {
        return {
          event: "deployment_failed",
          title: `【Vercel】部署失败：${project}`,
          body: `项目：${project}\n部署：${url}\n错误：${payload?.payload?.error?.message ?? type}`.trim(),
          url: url ? `https://${url}` : undefined,
          project,
          deploymentUrl: url,
          error: payload?.payload?.error?.message,
        }
      }
      return null
    }
    case "stripe": {
      const type: string = payload?.type ?? ""
      const obj = payload?.data?.object ?? {}
      if (type === "customer.subscription.created") {
        return {
          event: "subscription_created",
          title: "【Stripe】新订阅",
          body: `客户：${obj.customer ?? ""}\n订阅：${obj.id ?? ""}\n金额：${((obj.items?.data?.[0]?.price?.unit_amount ?? 0) / 100)} ${String(obj.currency ?? "").toUpperCase()}`.trim(),
          customer: obj.customer,
          subscription: obj.id,
        }
      }
      if (type === "invoice.payment_succeeded" || type === "charge.succeeded") {
        return {
          event: "payment_succeeded",
          title: "【Stripe】付款成功",
          body: `金额：${((obj.amount ?? obj.amount_paid ?? 0) / 100)} ${String(obj.currency ?? "").toUpperCase()}\n客户：${obj.customer ?? ""}\n单号：${obj.id ?? obj.number ?? ""}`.trim(),
          amount: obj.amount ?? obj.amount_paid,
          currency: obj.currency,
          customer: obj.customer,
        }
      }
      if (type === "invoice.payment_failed" || type === "charge.failed") {
        return {
          event: "payment_failed",
          title: "【Stripe】扣款失败",
          body: `金额：${((obj.amount ?? obj.amount_due ?? 0) / 100)} ${String(obj.currency ?? "").toUpperCase()}\n客户：${obj.customer ?? ""}\n原因：${obj.last_payment_error?.message ?? obj.failure_message ?? ""}`.trim(),
          amount: obj.amount ?? obj.amount_due,
          currency: obj.currency,
          customer: obj.customer,
        }
      }
      if (type === "charge.refunded") {
        return {
          event: "refund",
          title: "【Stripe】退款",
          body: `金额：${((obj.amount_refunded ?? 0) / 100)} ${String(obj.currency ?? "").toUpperCase()}\n支付单：${obj.id ?? ""}\n客户：${obj.customer ?? ""}`.trim(),
          amount: obj.amount_refunded,
          currency: obj.currency,
          charge: obj.id,
        }
      }
      return null
    }
    case "sentry": {
      const issue = payload?.data?.issue ?? payload?.issue
      if (payload?.action === "created" && issue) {
        return {
          event: "issue_created",
          title: `【Sentry】新 Issue：${issue.short_id ?? issue.id ?? ""}`,
          body: `${issue.title ?? ""}\n项目：${issue.project?.slug ?? payload?.data?.project?.slug ?? ""}\n级别：${issue.level ?? ""}\n${issue.permalink ?? ""}`.trim(),
          url: issue.permalink,
          issueId: issue.id ?? issue.short_id,
          issueTitle: issue.title,
          level: issue.level,
        }
      }
      if (payload?.event) {
        return {
          event: "alert",
          title: `【Sentry】告警：${payload.event?.title ?? payload.event?.culprit ?? ""}`,
          body: `${payload.event?.message ?? ""}\n项目：${payload?.project?.slug ?? ""}\n${payload?.url ?? ""}`.trim(),
          url: payload?.url,
        }
      }
      return null
    }
    default:
      return null
  }
}
