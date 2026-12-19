/**
 * Cloudflare Worker Cron Trigger untuk memicu GitHub Actions workflow_dispatch
 * agar pengumpulan data live (5 menit) dan hourly (1 jam) tetap berjalan tepat waktu.
 */

async function dispatchWorkflow(env: Cloudflare.Env, workflow: string): Promise<void> {
  if (!env.GH_DISPATCH_TOKEN) {
    console.error(JSON.stringify({ message: "missing GH_DISPATCH_TOKEN secret", workflow }));
    return;
  }
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "roblox-intel-cron/0.1",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: env.GITHUB_REF }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    console.error(
      JSON.stringify({
        message: "github dispatch failed",
        workflow,
        status: resp.status,
        detail: errText.slice(0, 300),
      })
    );
    return;
  }
  await resp.body?.cancel();
  console.log(JSON.stringify({ message: "github dispatch ok", workflow, status: resp.status }));
}

export default {
  async fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        repo: env.GITHUB_REPO,
        hasToken: Boolean(env.GH_DISPATCH_TOKEN),
      });
    }
    return new Response("roblox-intel-cron", { status: 200 });
  },

  async scheduled(controller: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext): Promise<void> {
    const workflow = controller.cron === "4 * * * *" ? env.HOURLY_WORKFLOW : env.LIVE_WORKFLOW;
    console.log(JSON.stringify({ message: "cron fired", cron: controller.cron, workflow }));
    ctx.waitUntil(dispatchWorkflow(env, workflow));
  },
} satisfies ExportedHandler<Cloudflare.Env>;
