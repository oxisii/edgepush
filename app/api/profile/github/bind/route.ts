import { startGithubBind } from "@/lib/github-bind-flow"

export async function GET(request: Request) {
  return startGithubBind(request)
}
