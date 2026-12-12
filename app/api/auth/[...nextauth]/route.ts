import { GET as nextAuthGET, POST } from "@/lib/auth";
import { finishGithubBind } from "@/lib/github-bind-flow";
import { isGithubBindCallback } from "@/lib/github-bind";
import type { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  if (isGithubBindCallback(request)) {
    return finishGithubBind(request);
  }
  return nextAuthGET(request);
}

export { POST };
