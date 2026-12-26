import { expect, test } from 'bun:test';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.SITEPLAN_DATA = mkdtempSync(join(tmpdir(), 'siteplan-always-')); // before the import, which opens the database
const { always } = await import('../server/engine.ts');

test('commits, pushes, publishing and changes on GitHub always ask', () => {
  for (const c of ['git commit -m x', 'cd a && git -C b push', 'git \\\n  push', 'terminus drush x.dev -- cr', '~/.local/bin/terminus auth:login', 'npm publish', 'bun publish',
    'gh pr create', 'gh pr merge 3', 'gh -R a/b pr merge 3', 'gh.exe pr merge 3', 'gh repo create x --public', 'gh repo delete x', 'gh repo edit --visibility public', 'gh release create v1', 'gh gist create a.txt', 'gh issue create', 'gh secret set X', 'gh workflow run x', 'gh ssh-key add k.pub',
    'gh repo view a/b && gh repo delete a/b', 'gh pr view 3; gh pr merge 3', 'gh repo view $(gh repo delete a/b)',
    'gh api -X DELETE repos/a/b', 'gh api -XPOST x', 'gh api repos/a/b --method PATCH', 'gh api x -f a=b', 'gh api x -iF a=b', 'gh api x --input f.json', "gh api x --jq '.a|.b' -X POST", 'gh api x $FLAGS', 'gh api x -"X" POST', 'gh api x "-X" POST', 'gh api x \\-X POST',
    'vercel', 'vercel --prod', 'cd a && vercel deploy', 'bunx vercel', 'npx vercel@latest --prod', './node_modules/.bin/vercel --prod', 'vercel.cmd --prod', 'A=1 vercel', 'Git push', "git -c a='x;y' push", 'npm --tag x publish', 'netlify deploy --prod', 'bunx wrangler deploy', 'scp a me@x.test:', 'ssh me@x.test ls', 'rsync -a . me@x.test:files/']) expect([c, always(c)]).toEqual([c, true]);
});
test('lookups and passing mentions don’t', () => {
  for (const c of ['ddev start', 'git status', 'git log', 'docker info', 'ddev drush cr', 'npm run build', 'gh repo view a/b 2>&1 | head -3', 'gh repo list', 'gh pr list --state open', 'gh pr diff 3', 'gh pr checks 3', 'gh run view 12', 'gh auth status',
    'gh api repos/a/b/commits/abc/status', "gh api user --jq '.login'", 'echo ".vercel/" >> .gitignore', 'printf "node_modules/\\n.vercel/\\n"', 'cat vercel.json', 'curl https://vercel.com/x', 'ls src/vercel-config', 'cat .ssh/config', 'wrangler dev', 'netlify dev', 'rsync -a a/ b/', 'npm run publish-check']) expect([c, always(c)]).toEqual([c, false]);
});
