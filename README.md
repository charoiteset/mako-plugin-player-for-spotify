# Player for Spotify

![](images/art.jpg)

Play Spotify inside Mako. Type a mood, a song or a link, and it finds something to play, with visuals that move to the music in the colours of the cover.

![Mako with the player open beside a new session. The projects, songs and covers are invented](images/window.jpg)

![The player with three of its visuals. The songs and covers are invented](images/player.jpg)

## The visuals

Six of them, drawn live. Move the pointer through them, or press to push. They can change with the song, on a timer, or stay on one.

![Silk, Jellyfish and Smoke, moving](images/moving.gif)

![All six: Smoke, Ink, Whirlpool, Silk, Ripples and Jellyfish](images/visuals.jpg)

## Install

**Let an agent do it.** Paste this into any chat in Mako:

```text
Install the "Player for Spotify" plugin for Mako on this Mac. Download https://raw.githubusercontent.com/charoiteset/mako-plugin-player-for-spotify/main/install.sh, read it, tell me in a sentence or two what it does, then run it with: sh install.sh
If something is missing, such as Node, ask me before you install it. Don't allow the plugin's permissions for me, I'll do that in Mako. Never ask me for a key or password in this chat.
```

**Or from Mako's store.** Open Settings > Plugins > Registries and add `https://github.com/charoiteset/mako-plugin-player-for-spotify`. Install Player for Spotify under Find plugins, allow what it asks for, open it, and press **Set up**. That gives you a prompt that finishes the job.

**Or in Terminal.** `curl -fsSL https://raw.githubusercontent.com/charoiteset/mako-plugin-player-for-spotify/main/install.sh | sh`

Update and remove it in Mako, under Settings > Plugins. Its helper follows by itself.

## Connect your Spotify

Spotify wants everyone to bring their own app. It's free and takes two minutes:

1. At [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard), create an app with **Web API** and **Web Playback SDK**. Set its redirect address to `http://127.0.0.1:43217/callback`.
2. Copy its **client ID** into Mako, under Settings > Plugins > player-for-spotify. There's no secret to copy.
3. Open the player and press **Sign in to Spotify**.

## Good to know

- Needs a Mac, Mako 0.32.3 or later, [Node](https://nodejs.org), Spotify Premium, and an agent that works in Mako, signed in, such as Claude Code or Codex.
- **Model:** Auto uses the agent Mako starts with. To pick another, press Command+K and run **Player for Spotify: choose a model**. It lists every model you have in Mako.
- The visuals also need Apple's command line tools (`xcode-select --install`). macOS asks whether they may listen to Mako's sound. It's used to move the picture, and never recorded or sent.
- What you type is sent to the model you picked, on your own account. Your Spotify sign-in stays on your Mac.
- Not made or endorsed by Spotify.

The package is signed with the key fingerprint `85af-15c2-763d-c46d-2a2d-e364-690b-0b0f`. Something broken? [Open an issue](https://github.com/charoiteset/mako-plugin-player-for-spotify/issues). [MIT licence](LICENSE).
