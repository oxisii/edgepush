import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { getDb } from "@/lib/db";
import { findGithubBinding, hasAnyUser } from "@/lib/profile-service";

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "登录 - OnPush",
  description: "登录 OnPush 控制台",
};

const ERROR_MESSAGES: Record<string, string> = {
  AccessDenied: "该 GitHub 账号未绑定，无法登录",
  Configuration: "登录配置有误，请稍后再试",
  Verification: "登录凭据无效，请重新登录",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const db = getDb()
  const binding = await findGithubBinding(db)
  const anyUser = await hasAnyUser(db)
  const showGithub = binding != null || !anyUser
  const params = await searchParams
  const error = params.error ? ERROR_MESSAGES[params.error] ?? "登录失败，请重试" : null

  return (
    <AuthShell
      title="欢迎回来"
      footer={
        <p>
          还没有账号？{" "}
          <Link href="/register" className="font-medium text-kumo-link underline-offset-4 hover:underline">
            注册
          </Link>
        </p>
      }
    >
      {error ? (
        <div className="mb-4 rounded-md border border-kumo-hairline bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      <Suspense>
        <LoginForm showGithub={showGithub} />
      </Suspense>
    </AuthShell>
  );
}
