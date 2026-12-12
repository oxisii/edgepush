import { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";
import { GitHubButton } from "@/components/auth/github-button";
import { AuthShell } from "@/components/auth/auth-shell";
import { getDb } from "@/lib/db";
import { hasAnyUser } from "@/lib/profile-service";

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "注册 - OnPush",
  description: "创建新账号",
};

export default async function RegisterPage() {
  const anyUser = await hasAnyUser(getDb());

  if (anyUser) {
    return (
      <AuthShell
        title="注册已关闭"
        footer={
          <p>
            已有账号？{" "}
            <Link href="/login" className="font-medium text-kumo-link underline-offset-4 hover:underline">
              登录
            </Link>
          </p>
        }
      >
        <p className="text-sm text-muted-foreground">该实例已有账号，注册已关闭</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="创建账号"
      footer={
        <p>
          已有账号？{" "}
          <Link href="/login" className="font-medium text-kumo-link underline-offset-4 hover:underline">
            登录
          </Link>
        </p>
      }
    >
      <div className="grid gap-6">
        <RegisterForm />
        {!anyUser ? (
          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-kumo-base px-2 text-muted-foreground">或者</span>
            </div>
          </div>
        ) : null}
        {!anyUser ? <GitHubButton /> : null}
      </div>
    </AuthShell>
  );
}
