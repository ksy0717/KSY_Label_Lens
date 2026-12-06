# KSY Label Lens

Snap a nutrition label on Rokid AI glasses and get a verdict for your own health goal, on the lens and by voice.

Built in one day at **Physical AI Hackathon Korea 2026 (Agora × Rokid)** by Team 18, black long sleeve.

![KSY Label Lens demo: goal, protein bar with milk allergy warning, cup noodle comparison, and more scans](media/KSY_Label_Lens_demo.gif)

Full-quality video: [media/KSY_Label_Lens_demo.mp4](https://github.com/ksy0717/KSY_Label_Lens/raw/main/media/KSY_Label_Lens_demo.mp4) (47 s, downloads the MP4).

| Protein bar, with a milk allergy | Cup noodle, compared automatically |
|---|---|
| ![KSY lens: milk allergy warning on a protein bar](media/lens-protein-bar.png) | ![KSY lens: sodium warning and comparison on a cup noodle](media/lens-cup-noodle.png) |

The lens screens in the demo and the images are rendered from this app's code (v1.1.4) with sample product data.

## Why

Most Korean households buy food every week, but nutrition labels mix per-100 g, per-serving and per-pack values, and never say whether a number is high for *you*. KSY turns a label into a decision you can make at the shelf.

## What it does

- **Whole-pack conversion.** Per-serving and per-100 g values are converted to the whole pack and shown against the Korean MFDS daily reference values.
- **Goal-based verdicts.** Say your goal once ("I want to bulk up", "I'm managing blood pressure"). The same snack can be good for bulking and a caution for weight loss.
- **Allergy and risk first.** Your allergens, expired or near-expiry use-by dates, and label traps (sugar alcohols in "sugar-free" products, trans fat shown as 0 g) come before anything else.
- **Automatic comparison.** From the second product on, KSY compares on the same basis without being asked.
- **Lens scan view.** The lens shows the captured photo with a frame around the product, a verdict badge (OK, CHECK, WARNING), three key numbers, and rows for analysis, allergens, use-by date, comparison and guidance. Voice replies stay within three sentences.

## How it works

```
Rokid glasses (Ink app) ── voice, WHIP/WebRTC ──────────────▶ Agora Conversational AI
   │                                                          Deepgram Nova-3 (ko) → GPT-4.1 mini (vision) → MiniMax TTS
   └── HTTPS (cloudflared tunnel) ──▶ Node.js backend :8787 ◀── LLM tool calls (HTTPS)
                                      sessions and tokens
                                      tool relay (takePhoto, showLabelResult)
                                      photo relay (headless Chromium ⇄ Agora RTM)
                                      live captions
```

1. **Tools on the glasses.** The LLM calls `takePhoto` to fire the glasses camera and `showLabelResult` to draw the lens card. Agora calls the backend over HTTPS; the glasses pick the call up from the backend, run it locally and return the result.
2. **Photos within 32 KB.** An RTM message is capped at 32 KiB, so each photo is sent twice: the full frame for the product name, then a grayscale, contrast-stretched close-up of the center for the numbers. After Agora confirms receipt, the backend injects "analyze this photo" as a user turn, so analysis starts without a question.
3. **Number checks.** The prompt cross-checks each amount against the printed daily-value percentage (80 mg is 4%, 480 mg would be 24%) and asks for a closer photo instead of guessing.

## Key files

| File | What it does |
|---|---|
| `examples/server/ksy-label-lens-prompt.js` | KSY persona: reading rules, daily values, goals, risks, comparison, tool rules |
| `examples/server/agora.js` | Agent config: Korean ASR, GPT-4.1 mini, MiniMax TTS, today's date for use-by checks |
| `examples/server/photo-rtm.js` | Photo encoding (full frame and close-up within 32 KB), RTM delivery, automatic analysis |
| `examples/agent/pages/call/label-tools.js` | `takePhoto` and `showLabelResult` tools, scan view drawing |
| `examples/agent/pages/call/index.ink` | Glasses UI: call controls, captions, lens result panel |
| `tests/ksy-label-lens.test.js` | Tests for the lens tools, scan view and prompt |

## Run it

Requires Node.js 22+, an Agora project with Conversational AI and RTM enabled, and Rokid AIUI Studio.

1. `npm ci`
2. Copy `examples/server/.env.example` to `examples/server/.env`, fill in your Agora credentials and a random `BACKEND_API_TOKEN`, and set `AGORA_AGENT_PROFILE=ksy-label-lens` (`KSY_LANGUAGE=ko` or `en`).
3. Start the backend: `npm run example:server`.
4. Expose it over HTTPS, for example `cloudflared tunnel --url http://localhost:8787`, and set `VOICE_TOOLS_PUBLIC_URL` to that address. Restart the server.
5. Copy `examples/agent/configuration.js` to `configuration.local.js`, set `backendURL` to the HTTPS address and the same token, and set `localTools: true`. Run `npm run example:prepare`.
6. Import `examples/agent` into AIUI Studio, package it, and update the glasses resources from the Hi Rokid app. Then say "Hi Rokid, open KSY".

`npm test` runs the test suite.

## Credits

Built on [shczhen/rokid-agora-seoul-guide](https://github.com/shczhen/rokid-agora-seoul-guide), the Agora AIUI SDK sample for Rokid glasses (MIT). The original SDK readme is in [docs/agora-aiui-sdk-README.md](docs/agora-aiui-sdk-README.md).

KSY gives general nutrition information, not medical advice.
