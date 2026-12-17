# Contributing to AI Drama Studio

Thanks for helping. You don't need to be an expert, and you don't need to spend any money on Google to help:
most of the app (the dashboard, the writing with Claude, the script review, labels and joins, setup, docs) works
without generating a single paid clip.

- **Questions and ideas:** [Discussions](../../discussions) (Q&A, Ideas, Show and tell).
- **Bugs:** [open an issue](../../issues/new/choose).
- **Security problems:** never in public. See [SECURITY.md](SECURITY.md).
- **Be kind:** [Code of Conduct](CODE_OF_CONDUCT.md).

## Find something to work on

- Issues labelled [`good first issue`](../../labels/good%20first%20issue) are small and well described.
- Issues labelled [`help wanted`](../../labels/help%20wanted) are bigger and ready to pick up.
- The README's **Upcoming** list (more video and image models, Windows testing, translations) is open too.

Comment on the issue before you start so two people don't build the same thing. For anything big (a new
provider, a new tab, a change to how money is spent) open a Discussion in **Ideas** first and agree on the shape.

## Run it from source

You need Node.js 20 or newer. Python 3, ffmpeg and the Google Cloud CLI are only needed for generating; the
app's **Settings → Set up everything** installs them for you.

```bash
git clone https://github.com/aksamitsah/ai-drama-studio.git
```

```bash
cd ai-drama-studio && npm install
```

```bash
npm start
```

Open http://localhost:4317. Or run it as the desktop app with `npm run desktop`.

Your local account, settings and dramas are saved in `data/` and `projects/`. Both are git-ignored and must never
be committed.

## Where things are

| Folder / file | What it does |
|---|---|
| `server/index.js` | Every HTTP route, the login check and the security rules |
| `server/writer.js` | What Claude writes: bible, characters, episodes (JSON schemas and prompts) |
| `server/review.js` | Script review: free rule checks plus the Claude review |
| `server/generate.js` | Cost estimate and paid generation (runs `engine/drama.py`) |
| `server/export.js` | Free ffmpeg steps: labels and joins |
| `server/tools.js` | Finds and installs Python, Google Cloud CLI and Claude Code |
| `server/claude.js` | Calls Claude through the Claude Code CLI |
| `engine/drama.py` | The engine that talks to Google (standard library only) |
| `public/` | The dashboard: plain HTML, CSS and JavaScript, no build step |
| `desktop/main.js` | The Electron desktop app |
| `test/` | Tests, run with `npm test` |

## The rules

These protect the people who use the app. A pull request that breaks one won't be merged.

1. **Never spend money without approval.** Paid steps run only with an approval token from a fresh estimate,
   inside the project budget. Don't add a way around that, and never pass `--yes` to `drama.py` from new code
   paths without that token.
2. **Private data stays private.** No user data, Google project IDs, emails, keys or tokens in code, logs,
   tests, screenshots or issues. `data/` and `projects/` stay out of git.
3. **Local by default.** The server listens on 127.0.0.1. Keep the host check, the `x-studio` header check and
   the login check on every new route.
4. **Run commands without a shell.** Use `run()` from `server/util.js` (an argument list, never one string).
5. **No new dependency without a reason.** Say why in the pull request. The dashboard stays plain JavaScript
   with no build step.
6. **Keep it filmable and fair.** Prompts and features must follow Google's and Anthropic's usage policies.

## Style

- Modern JavaScript (ES modules), 2 spaces, single quotes, semicolons. Match the code around you.
- Small, focused changes. One pull request does one thing.
- Write for the user: short, plain words in the interface, error messages that say what to do next.
- Comments say *why*, not *what*.

## Before you open a pull request

```bash
npm run check
```

This runs the same checks as the project's GitHub check workflow (which the maintainer starts by hand): syntax of every file, the Python engine, a scan
for private data and secrets, and the tests (`node --test`). If you change how the app looks, add a screenshot to
the pull request. If you change what users do, update the README.

## Pull requests

1. Fork the repo and make a branch from `main` (`fix-join-audio`, `add-kling-video`).
2. Commit with a clear message: what changed and why, for example `Export: keep audio when joining mixed videos`.
3. Open the pull request and fill in the template. The checks run by themselves; a maintainer reviews it.
4. We squash and merge. Your branch is deleted after the merge.

First pull request? Welcome! Ask anything in the pull request itself; nobody expects it to be perfect.

## License

By contributing you agree that your work is released under the [MIT License](LICENSE).
