# Security

## Report a problem privately

Please **don't** open a public issue for a security problem. Use GitHub's private report instead:

**[Report a vulnerability](../../security/advisories/new)** (Security tab → Report a vulnerability)

Say what you found, how to reproduce it, and what someone could do with it. You'll get an answer within 7 days.
Once it's fixed we publish an advisory and credit you, unless you'd rather stay anonymous.

## What counts

AI Drama Studio runs on the user's own computer, drives command-line tools and can spend the user's Google money.
These matter most:

- **Spending without approval:** anything that starts a paid Google step without a fresh estimate and the user's
  approval, or outside the project budget.
- **Reaching the local server from outside:** a website, another user on the network or a DNS-rebinding trick
  that can call the studio's API (it listens on 127.0.0.1, checks the Host header and needs the `x-studio`
  header and a login).
- **Running commands:** any way to make the studio run a command or arguments it shouldn't, for example through
  a project name, a prompt, a file name or an imported project.
- **Reading or writing files** outside the studio's `data/`, `projects/` and tools folders, or deleting
  instead of moving to the Trash.
- **Leaking private data:** Claude or Google sign-ins, tokens, Google project IDs, emails, or the local password
  hash.
- **The installers:** downloads that aren't from the official source (Anthropic, Google, Astral) or aren't
  checked.

Not in scope: problems that need someone who already controls the computer, and the safety rules of Google's or
Anthropic's own models.

## Supported versions

Only the latest release gets security fixes. The app tells you when to update; the newest installers are always
on the [Releases](../../releases/latest) page.
