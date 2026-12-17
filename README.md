# AI Drama Studio

Turn one sentence into a vertical (9:16) short drama series, on your own computer.

**Claude writes** the story bible, the cast and every episode's shots and dialogue, in several languages.
**Google films** them: Nano Banana start frames, Veo video and Gemini voices.
**ffmpeg assembles** the finished episodes. You see the exact cost and approve it before anything is paid for.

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

## Contents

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

- **Mac:** open the .dmg and drag **AI Drama Studio** to Applications. The app isn't signed with an Apple
  developer certificate yet, so the first time, macOS says it can't check it. Open **System Settings → Privacy &
  Security**, scroll down and press **Open Anyway**. You only need to do this once.
- **Windows:** run the installer. If SmartScreen says "Windows protected your PC", press **More info → Run
  anyway**. You only need to do this once.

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

**On GitHub:** push a tag like `v0.2.0`. The **Release** workflow (`.github/workflows/release.yml`) builds the
Mac (Apple Silicon and Intel) and Windows installers and attaches them to a draft release. Optional signing
secrets are listed at the top of that file.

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

## Roadmap

- An Anthropic API key, or Claude on Vertex, as alternatives to Claude Code
- Port the engine from Python to Node (one less install)
- Signed and notarized builds (no first-run warning)

## License

MIT
