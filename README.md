# AI Drama Studio

Turn one sentence into a vertical (9:16) short drama series, on your own computer.

**Claude writes** the story bible, the cast and every episode's shots and dialogue, in several languages.
**Google films** them: Nano Banana start frames, Veo video and Gemini voices.
**ffmpeg assembles** the finished episodes. You see the exact cost and approve it before anything is paid for.

<p align="center">
<a href="https://github.com/aksamitsah/ai-drama-studio/actions/workflows/ci.yml"><img alt="Checks" src="https://github.com/aksamitsah/ai-drama-studio/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/aksamitsah/ai-drama-studio?color=f2a93b&labelColor=1b1713"></a>
<a href="https://github.com/aksamitsah/ai-drama-studio/discussions"><img alt="Discussions" src="https://img.shields.io/github/discussions/aksamitsah/ai-drama-studio?color=f2a93b&labelColor=1b1713"></a>
<a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-f2a93b?labelColor=1b1713"></a>
<a href="CONTRIBUTING.md"><img alt="Pull requests welcome" src="https://img.shields.io/badge/PRs-welcome-7fcf95?labelColor=1b1713"></a>
</p>

<p align="center">
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest/download/AI-Drama-Studio-mac-arm64.dmg"><img alt="Download for Mac (Apple Silicon)" src="https://img.shields.io/badge/Download-Mac%20%28Apple%20Silicon%29-f2a93b?style=for-the-badge&logo=apple&logoColor=white&labelColor=1b1713"></a>
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest/download/AI-Drama-Studio-mac-x64.dmg"><img alt="Download for Mac (Intel)" src="https://img.shields.io/badge/Download-Mac%20%28Intel%29-f2a93b?style=for-the-badge&logo=apple&logoColor=white&labelColor=1b1713"></a>
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest/download/AI-Drama-Studio-Windows-Setup.exe"><img alt="Download for Windows" src="https://img.shields.io/badge/Download-Windows-f2a93b?style=for-the-badge&logo=windows&logoColor=white&labelColor=1b1713"></a>
</p>

![Your dramas, with the sample drama](docs/screenshots/01-projects.png)

- Runs on your Mac or Windows PC. Claude uses your Claude plan through Claude Code, so there's no API key.
- Every episode can be spoken in one language and dubbed or voiced over in others. The video is paid for once.
- A script review checks the hook, cliffhanger, continuity and dialogue before you pay Google.
- Free finishing on your computer: your logo or name on the videos, all episodes joined into one film, and
  export or import a whole drama as one file.

---

## Features

Everything below is built and working today. ✅ = in the app now. What's planned next is in
[Upcoming](#upcoming-more-video-and-image-models-from-cheapest-to-best).

**Write with Claude** (on your Claude plan, no API key)
- ✅ Brainstorm an idea with Claude, or refine your own, with the chat history saved
- ✅ Series bible and an outline of every episode
- ✅ Characters with fixed looks (same face and clothes in every shot), voices and character sheets
- ✅ Episodes written in order with continuity: hook in the first 3 seconds, cliffhanger at the end
- ✅ Change anything by asking in plain words, or edit it yourself
- ✅ Script review before paying: free automatic checks, plus a Claude review with a score, hook, cliffhanger
  and continuity checks and notes you can fix with one click

**Languages**
- ✅ 12 languages: English, Hindi, Nepali, Bengali, Marathi, Tamil, Telugu, Urdu, Spanish, Portuguese,
  Indonesian and Arabic
- ✅ For each language, choose *speaks on screen*, *dubbed* or *voice-over*. The video is paid for once and reused.
- ✅ Subtitles for every language

**Film with Google** (Vertex AI)
- ✅ Veo 3.1 video in Lite, Fast or Standard quality; Nano Banana start frames; Gemini voices
- ✅ Choose the resolution, image size and visual style
- ✅ Many shots made at the same time (you set how many)
- ✅ Shots that Google refuses are reworded by Claude and tried again (a refused shot costs nothing)

**Money: you approve every cent**
- ✅ Rough cost while you set up a drama; exact cost before every run
- ✅ Nothing is paid until you approve, and never more than the drama's budget
- ✅ Files that already exist are never paid for again
- ✅ Usage page: your Claude plan limits and Google spend, before and after each run

**Finish and share** (free, on your computer)
- ✅ Live view of every file: done, being made, not made yet or failed
- ✅ Your logo (PNG, JPG, WebP or SVG) and name on any episode, in any corner or anywhere you drag it.
  The originals are never changed.
- ✅ Join any videos, original or labelled, in any mix, into one film with matching subtitles and the same
  size and frame rate
- ✅ Export a whole drama as one `.drama.zip`, and import it on any computer
- ✅ Download a finished sample drama to explore
- ✅ Delete a video or a whole drama (it goes to the Trash)

**App**
- ✅ Mac (Apple Silicon and Intel) and Windows installers
- ✅ One-click setup installs Python, the Google Cloud CLI and Claude Code with no admin password; ffmpeg is
  built in
- ✅ Runs on your computer only, with a local login; no keys stored in the app
- ✅ Notifications when a long job finishes

## Contents

- [Features](#features)
1. [Install](#1-install)
2. [First run: set up everything](#2-first-run-set-up-everything)
3. [Try the sample drama](#3-try-the-sample-drama)
4. [Make your own drama](#4-make-your-own-drama)
5. [Check the script before paying](#5-check-the-script-before-paying)
6. [Generate: see the cost, then approve](#6-generate-see-the-cost-then-approve)
7. [Your files](#7-your-files)
8. [Label and join the videos](#8-label-and-join-the-videos)
9. [Export and import a drama](#9-export-and-import-a-drama)
10. [Run from source and build the installers](#10-run-from-source-and-build-the-installers)
11. [Privacy, safety and costs](#11-privacy-safety-and-costs)
12. [Google's $300 free credit, and what $300 makes](#12-googles-300-free-credit-and-what-300-makes)
13. [Upcoming: more video and image models](#upcoming-more-video-and-image-models-from-cheapest-to-best)
14. [Contributing and getting help](#contributing-and-getting-help)

---

## 1. Install

Press the button for your computer. Each one downloads a single installer file:

<p align="center">
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest/download/AI-Drama-Studio-mac-arm64.dmg"><img alt="Download for Mac (Apple Silicon)" src="https://img.shields.io/badge/Download-Mac%20%28Apple%20Silicon%29-f2a93b?style=for-the-badge&logo=apple&logoColor=white&labelColor=1b1713"></a>
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest/download/AI-Drama-Studio-mac-x64.dmg"><img alt="Download for Mac (Intel)" src="https://img.shields.io/badge/Download-Mac%20%28Intel%29-f2a93b?style=for-the-badge&logo=apple&logoColor=white&labelColor=1b1713"></a>
<a href="https://github.com/aksamitsah/ai-drama-studio/releases/latest/download/AI-Drama-Studio-Windows-Setup.exe"><img alt="Download for Windows" src="https://img.shields.io/badge/Download-Windows-f2a93b?style=for-the-badge&logo=windows&logoColor=white&labelColor=1b1713"></a>
</p>

| Your computer | Button | File |
|---|---|---|
| Mac with Apple Silicon (M1, M2, M3, M4 and later) | Mac (Apple Silicon) | `AI-Drama-Studio-mac-arm64.dmg` |
| Mac with Intel | Mac (Intel) | `AI-Drama-Studio-mac-x64.dmg` |
| Windows 10 / 11 | Windows | `AI-Drama-Studio-Windows-Setup.exe` |

Not sure which Mac you have? Open the Apple menu → **About This Mac**. "Chip: Apple M…" means Apple Silicon;
"Processor: Intel" means Intel. Older versions are on the **[Releases](../../releases)** page.

- **Mac:** open the .dmg and drag **AI Drama Studio** to Applications. Then follow
  [Mac: opening it the first time](#mac-opening-it-the-first-time) below.
- **Windows:** run the installer. If SmartScreen says "Windows protected your PC", press **More info → Run
  anyway**. You only need to do this once.

### Mac: opening it the first time

The app isn't signed with a paid Apple developer certificate yet, so the first time you open it macOS shows:

> **"AI Drama Studio" Not Opened**
> Apple could not verify "AI Drama Studio" is free of malware that may harm your Mac or compromise your privacy.
> &nbsp;&nbsp;&nbsp;[Done] &nbsp;&nbsp; [Move to Trash]

This is normal for apps from outside the App Store. **Don't press Move to Trash.** Do this once:

1. Press **Done**.
2. Open **System Settings → Privacy & Security** (Apple menu → System Settings, then Privacy & Security in the sidebar).
3. Scroll down to **Security**. You'll see *"AI Drama Studio" was blocked to protect your Mac.* Press **Open Anyway**.
   (The button stays there for about an hour after you tried to open the app. If it's gone, open the app again
   and come back.)
4. A last dialog asks again: press **Open Anyway**, then enter your Mac password or use Touch ID.

The app opens, and from now on it opens normally, with no warning. After you install a new version you may need
to do it once more.

If macOS says the app **"is damaged and can't be opened"** instead, it is the same block, worded differently. Open
**Terminal** and run this once, then open the app again:

```bash
xattr -dr com.apple.quarantine "/Applications/AI Drama Studio.app"
```

You also need:
- **A Claude plan** (Pro or Max) for the writing.
- **A Google Cloud project with billing on** for images, video and voice. You pay Google directly, only for what
  you approve.

## 2. First run: set up everything

Open the app and create your local account (it stays on this computer). Then open **Settings** and press
**Set up everything**.

![Settings: tools and sign-ins](docs/screenshots/10-settings-setup.png)

The app checks each tool by running it (`claude --version`, `python3 --version`, `ffmpeg -version`,
`gcloud --version`). Each tool shows **ready**, or **action needed** with an **Install** button. Set up
everything installs whatever is missing into your user folder. It needs no admin password and changes
nothing system-wide:

| Tool | What it's for | Where it comes from |
|---|---|---|
| ffmpeg | joins clips, mixes sound, makes subtitles | built into the app |
| Python 3 | runs the generation engine | [uv](https://github.com/astral-sh/uv), Astral's official installer (a private copy for the studio) |
| Google Cloud CLI | signs in to Google for images, video and voice | Google's official download (a private copy for the studio) |
| Claude Code | writing, on your Claude plan | Anthropic's official installer |

Then it opens the two sign-ins:
- **Claude:** a terminal window opens, and you finish in your browser.
- **Google:** your browser opens.

Next, pick your Google Cloud project and press **Turn on Vertex AI**. This is free, but billing must already be
on for that project. Tools you already have are used as they are.

## 3. Try the sample drama

On **Your dramas**, press **Download sample** under *Sample dramas*. *The Rhino Boy of Chitwan* is 3 finished
episodes in English (spoken on screen) and Nepali (dubbed), about 390 MB.

It comes with every script, character sheet, start frame, clip, voice and finished video. Open it to see how a
drama is built: play the episodes, read the prompts, change a line, add a label, or re-assemble it. Nothing in it
is generated or paid for again.

## 4. Make your own drama

**New drama:** write your idea, or press **Brainstorm with Claude** if you don't have one yet. Then choose:
- the number of episodes and their length
- the languages
- how each language is delivered: *speaks on screen*, *dubbed* or *voice-over*
- video quality
- the visual style
- your budget

The rough cost per episode updates as you change the options.

![New drama](docs/screenshots/02-new-drama.png)

**Story:** Claude writes a series bible and an outline for every episode. Change anything by asking in plain
words, or edit it yourself.

![Story](docs/screenshots/03-story.png)

**Characters:** each character gets a fixed *look*, a detailed description that is repeated word for word in
every image prompt so faces and clothes match from shot to shot. Each also gets a voice and a character sheet.

![Characters](docs/screenshots/04-characters.png)

**Episodes:** Claude writes them in order and keeps continuity. Each episode is made of shots of 4, 6 or 8
seconds, each with a start-frame prompt, a motion prompt, and dialogue in every language. Open an episode to read
it, edit the JSON, or ask Claude to revise it.

![Episodes](docs/screenshots/05-episodes.png)

## 5. Check the script before paying

Every episode has a **Script review**, which runs in two layers:

- **Free automatic checks:**
  - total length
  - whether the lines fit each shot in every language
  - whether each character's look text is complete
  - words Google's video model often refuses
  - text or logos in the frame
- **Claude review** (on your Claude plan):
  - a score out of 10
  - a pass or fail for the **hook** (first 3 seconds), the **cliffhanger** and **continuity**
  - concrete notes, each naming the shot and a fix

Tick the notes you agree with and press **Fix ticked notes with Claude**.

![Script review](docs/screenshots/06-episode-review.png)

## 6. Generate: see the cost, then approve

Pick episodes and press **Get exact cost**. Nothing is sent to Google until you press **Approve**.

![Generate: exact cost before paying](docs/screenshots/07-generate-cost.png)

- The estimate shows each paid part (character sheets, start frames, video, voices), your budget, and a warning
  for episodes whose script hasn't been reviewed.
- Shots run in parallel. Choose how many at once in Settings.
- Files that already exist are never paid for again, so a retry only redoes what's missing.
- If Google refuses a shot, Claude rewords it gently and it's tried again. A refused shot costs nothing.
- **Activity** shows live logs. You get a notification when a long job ends.

## 7. Your files

**Files** shows what is done, being made, not made yet or failed, for every shot and language. Each item has a
preview and a button that opens its folder.

![Files](docs/screenshots/09-files.png)

## 8. Label and join the videos

**Export** is free and runs on your computer:
- **Label:** add your logo and a name to any episode. Choose any corner, or drag the label to any spot. You
  can use `{ep}` and `{title}` in the name. The originals are never changed; you get a labelled copy.
- **Join:** tick any videos, original or labelled, in any mix, and join them into one film with matching
  subtitles. Size, frame rate and sound match the originals exactly.

![Label and join](docs/screenshots/08-export-label-join.png)

## 9. Export and import a drama

- **Export:** in a project's **Options → Export this drama**, save one `.drama.zip` with everything: story,
  characters, pictures, clips, voices and finished videos. You can also include the exported (labelled and
  joined) videos and the work files. Your Google Cloud project ID and run logs are never included.
  *Clean copy for sharing* also leaves out the idea chat and the money spent.
- **Import:** on **Your dramas**, press **Import** and pick a `.drama.zip`. It becomes a new project, and nothing
  already made is paid for again. Every path inside the file is checked before anything is unpacked.

Use it to back up a drama, move it to another computer, or share it.

## 10. Run from source and build the installers

You need Node.js 20 or later.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:4317. The same **Set up everything** button installs the other tools. To run it as a
desktop app instead:

```bash
npm run desktop
```

To build the installers on your own computer (files land in `dist/`):

```bash
npm run dist:mac
```

```bash
npm run dist:win
```

**On GitHub:** builds never run by themselves (not on commits, pushes, tags or pull requests). To build, open
**Actions → Release → Run workflow**:
- Leave *version* empty to only build the three installers. They're downloadable from that run.
- Or type a version like `v0.2.0` to publish them as a release. The download buttons above then point to it.

Optional signing secrets are listed at the top of `.github/workflows/release.yml`.

**Where things live:**
- **Settings, accounts and the studio's tools:** your user data folder
  (`~/Library/Application Support/AI Drama Studio` on Mac, `%APPDATA%\AI Drama Studio` on Windows).
- **Your dramas:** `~/Movies/AI Drama Studio` on Mac, `Documents\AI Drama Studio` on Windows. From source, they
  go in `./projects`.

Each drama is a plain folder (`config.json`, `series/`, `episodes/EPxx/`, `drama.py`). You can also run the
engine by hand in that folder, for example `python3 drama.py status`.

| Variable | Default |
|---|---|
| `PORT` | 4317 |
| `HOST` | 127.0.0.1 |
| `DRAMA_STUDIO_DATA` | `./data` |
| `DRAMA_STUDIO_PROJECTS` | `./projects` |
| `DRAMA_STUDIO_TOOLS` | `<data>/tools` |
| `PYTHON` | `python3` (`python` on Windows) |

## 11. Privacy, safety and costs

- The app listens on 127.0.0.1 only. Set `HOST=0.0.0.0` to open it to your network, and then use a strong
  password.
- The app stores no API keys. Claude uses your Claude Code login, and Google uses `gcloud` application default
  credentials.
- Accounts are local (scrypt-hashed passwords). Your data and dramas are never in this repository.
- Paid steps need an approval from a fresh estimate and must fit the project's budget.
- Prices for the estimate are in each project's `config.json`. Check Google's pricing page; your real bill
  comes from Google.

## 12. Google's $300 free credit, and what $300 makes

### The free credit

New Google Cloud customers get **$300 of free credit for 90 days**:

1. Go to [cloud.google.com/free](https://cloud.google.com/free) and press **Get started for free**.
2. Sign in with your Google account, pick your country, and add a card. Google may place a small temporary hold
   (up to $1), which isn't an actual charge. You can only get the credit if you've never paid for Google Cloud
   and never had the free trial before.
3. Create a project. In AI Drama Studio, pick it under **Settings** and press **Turn on Vertex AI**.
4. See what's left of your credit under **Billing** in the Google Cloud console, or on the studio's **Usage** page.

The trial account closes by itself when the $300 is used up or the 90 days pass, unless you upgrade to a paid
account. It never charges you on its own.

### What $300 makes

This is roughly what the $300 credit makes.
The numbers come from the studio's built-in prices:

| Item | Price |
|---|---|
| Veo 3.1 Lite video, 720p, with sound | $0.05 per second |
| Veo 3.1 Lite video, silent | $0.03 per second |
| Start frame | about $0.05 each (about 9 per minute) |
| Voice | $0.02 per 1,000 characters |

Writing uses your Claude plan and costs nothing here.

**Video is paid for once and reused for every dubbed or voice-over language.** That's why extra languages cost
almost nothing:

| How you make it (Lite, 720p) | Cost per minute of story | Story you get for $300 | Finished video, all languages |
|---|---|---|---|
| 1 language, spoken on screen | about $3.50 | **about 85 min** (85 one-minute episodes) | about 1 h 25 min |
| 1 spoken + 2 dubbed (e.g. English + Hindi + Nepali) | about $3.55 | **about 84 min** | **about 4 h 12 min** (84 min × 3 languages) |
| 3 languages, all voice-over (silent video) | about $2.35 | **about 2 h 7 min** | **about 6 h 20 min** |
| 3 languages, each spoken on screen | about $9.45 | about 31 min | about 1 h 35 min |
| 1 language, **Fast** video quality | about $9.45 | about 31 min | about 31 min |
| 1 language, **Standard** (best) video quality | about $24.45 | about 12 min | about 12 min |

Only pictures (start frames, posters, character sheets): about 6,000 images for $300.

For a real-world check, the [sample drama](#3-try-the-sample-drama) (3 episodes × 32 s, English spoken and Nepali
dubbed) cost **$6.83**. Plan 10–20% extra for retries and rewrites. These are estimates; your real bill comes from
Google, so check [Vertex AI pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing). The studio always
shows the exact cost before you approve a run.

## Upcoming: more video and image models, from cheapest to best

Today the studio films with Google: Veo 3.1 for video (Lite, Fast or Standard), Nano Banana for images and
Gemini for voices. Next, you'll be able to pick the model, so every drama can be as cheap or as good as you want:

- **Choose per drama, or per shot.** Use a cheap model for quiet dialogue shots and the best one for the hook and
  the cliffhanger.
- **Compare before paying.** The cost screen will show the price of each model side by side, for the same
  episodes, before you approve.
- **Same workflow.** Scripts, characters, the script review, labels, joining and export work the same whatever
  model makes the pictures.

| | Cheapest | Balanced | Best quality |
|---|---|---|---|
| **Video** | Open models on your own computer (Wan, LTX Video and others through ComfyUI: no cost per clip if you have a strong GPU) | Kling, Seedance, Hailuo (MiniMax) | Veo 3.1 Standard, Runway, Luma |
| **Images** | Open models on your own computer (FLUX, Stable Diffusion through ComfyUI) | FLUX, Seedream | Nano Banana (Gemini), Imagen |
| **Voice** | Open text-to-speech on your own computer | Gemini voices (today) | ElevenLabs |

The plan is to connect them directly and through model hubs such as fal.ai and Replicate (one account, many
models), using your own keys. As with Google today, you'll see the exact cost and approve it before anything
is made.

**Also planned**
- An Anthropic API key, or Claude on Vertex, as alternatives to Claude Code
- Port the engine from Python to Node (one less install)
- Signed and notarized builds (no first-run warning)

## Contributing and getting help

Everyone is welcome, and most of the app can be worked on without spending anything on Google.

- **Start here:** [CONTRIBUTING.md](CONTRIBUTING.md) explains how to run it from source, where things are, the
  rules (never spend without approval, keep private data private) and how pull requests work.
- **Pick a task:** issues labelled [`good first issue`](../../labels/good%20first%20issue) or
  [`help wanted`](../../labels/help%20wanted), or anything in **Upcoming** above.
- **Ask or suggest:** [Discussions](../../discussions) for questions (Q&A), ideas, and dramas you made (Show and tell).
- **Report a bug:** [New issue](../../issues/new/choose). **A security problem:** privately, see [SECURITY.md](SECURITY.md).
- **Checks:** run `npm run check` before you push: syntax, the Python engine, a scan for private data and secrets,
  and the tests. The maintainer runs the same checks on Mac, Windows and Linux by hand before merging; nothing
  runs automatically.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). More help: [SUPPORT.md](SUPPORT.md).

## License

MIT
