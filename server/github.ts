import type { Ticket } from '../shared/ticket.js'

export interface GitHubEnv {
  GITHUB_TOKEN?: string
  GITHUB_REPO?: string // owner/repo
}

// Mirrors a ticket as a GitHub issue. Strictly additive: without a token
// and repo this resolves to null without touching the network.
export async function mirrorToGitHub(ticket: Ticket, env: GitHubEnv): Promise<string | null> {
  const { GITHUB_TOKEN: token, GITHUB_REPO: repo } = env
  if (!token || !repo) return null
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        title: ticket.title,
        body: `${ticket.description}\n\n---\nFiled via in-app reporter (\`${ticket.id}\`) from \`${ticket.route}\`.`,
        labels: [ticket.category],
      }),
    })
    if (!res.ok) {
      console.warn(`GitHub mirror failed: ${res.status} ${await res.text()}`)
      return null
    }
    const issue = (await res.json()) as { html_url: string }
    return issue.html_url
  } catch (err) {
    console.warn('GitHub mirror failed:', err)
    return null
  }
}
