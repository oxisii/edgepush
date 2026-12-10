import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = {
  title: "登录 - EdgePush",
  description: "登录 EdgePush 控制台",
};

export default function LoginPage() {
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
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
