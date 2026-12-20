# Rolodex

**Keep the best bits of what you read, and actually come back to them.**

Most of us finish a book and forget nearly all of it within weeks. Rolodex is a little app for the colourful
things worth keeping: a line that stuck, a surprising fact, the one idea from chapter 3 you want to remember.
Each one goes on an index card on a spinning rotary wheel. Every time you open the app it spins to a random
card, so old reading keeps resurfacing.

<p>
<img src="screenshots/home-light.png" width="240" alt="The Rolodex wheel in the light theme">
<img src="screenshots/home-dark.png" width="240" alt="The Rolodex wheel in the dark theme">
<img src="screenshots/reader.png" width="240" alt="Reading a card">
<img src="screenshots/ask-claude.png" width="240" alt="Reviewing draft cards from Claude">
</p>

- **Private by design.** No accounts, no server, no tracking. Your cards live only in your own browser on your
  own device. Nobody else (including whoever hosts the app) can see them.
- **Fast to capture.** Tap +, type what you remember (or tap the mic and say it), save. The next card remembers the book and wheel you were on.
- **Easy to draw on later.** Search across every wheel, filter by book, shuffle, or let it surprise you on open.
- **Several wheels.** One per book, one for quotes, one for work: switch at the top. A wheel can keep a book's
  order (give cards a part and a position) with a tab per chapter.
- **Works offline** and installs to your home screen like an app.
- **Optional Claude helper.** Type a book title and get its highlights on a new wheel, in book order. Works with
  your own claude.ai account (free or paid); no API key needed.

The first time you open it there is an **Example** wheel of public-domain tidbits (Thoreau, Darwin, Franklin,
Twain, Marcus Aurelius and friends). Tap **Clear examples** when you are ready to start your own.

## Use it

Open the hosted copy (for example https://robroth.ca/rolodex/) on your phone.

- **iPhone (Safari):** tap the Share button, then **Add to Home Screen**.
- **Android (Chrome):** tap the menu, then **Install app** or **Add to Home screen**.

Then: swipe up and down to spin the wheel, tap the front card to read it, and tap the red **+** to add a card.

**Talk instead of type.** The main text boxes have a mic button: tap it, talk, and tap it again to stop. The words
appear as you speak. It uses the browser's speech recognition (Safari on iPhone, Chrome on Android and desktop;
it needs HTTPS). Where the browser can't listen, the button is hidden. Your keyboard's own mic (dictation) key also works everywhere.

### Back up your cards

Your cards are stored in the browser. If you clear the browser's data, or delete the home-screen app, they go
with it. Some browsers (Safari especially) may also clear data for sites you have not opened in a long while.
So now and then:

1. Open **Settings** (the gear, top right).
2. Tap **Export backup**. A small `.json` file downloads. Keep it somewhere safe (Files, iCloud Drive, email it to yourself).

To move to a new phone or browser, open Rolodex there, go to **Settings**, tap **Import backup** and pick that file.
Cards already there are skipped, so importing twice does no harm.

## Claude (optional)

Rolodex can ask [Claude](https://www.anthropic.com/claude) to help (the sparkle **Ask** button):

- **Highlights from a book.** Type (or say) just the title; the author is optional. Claude picks the most memorable
  ideas, stories and facts (choose 5, 10, 15 or 25), labels each with its chapter or part, and puts them in book
  order on a new wheel named after the book. Typing "pull the highlights from Sapiens" into **Ask anything** does the same.
- **What are you after?** (optional) steers it: "the funny bits", "anything about money", or a loose memory like
  "the part where they cross the river in winter, I think mid-book". For a memory, Claude says which passage it
  thinks you mean and how sure it is; if unsure it offers a few candidates marked **Guess**.
- **Ask anything:** "Tidbits about the history of coffee", "Chapter by chapter summary of *Walden*".

Every answer comes back as draft cards. Tick the ones to keep, and nothing is saved until you do.

### With your claude.ai account (no setup)

This is the default, and it works with a free, Pro or Max claude.ai account:

1. Tap **Open Claude**. Claude (the website, or the app if you have it) opens with the request already typed in.
   The request is also copied to your clipboard, in case the box comes up empty (for example after signing in).
2. Send it. When Claude answers, tap the copy button under the reply.
3. Come back to Rolodex and tap **Paste Claude's answer**. If your browser won't share the clipboard, a box
   appears to paste into by hand.

Other apps can't sign in with a claude.ai subscription, so this copy-and-paste step is how a subscription works here.

### Automatic mode (advanced): one tap with an API key

With an **Anthropic API key**, Ask is one tap (no copy and paste) and **Fill in with Claude** in the new-card form
works directly. Without a key, Fill in sends you to the Highlights search instead.

1. Go to [console.anthropic.com](https://console.anthropic.com/settings/keys), sign up, add a little credit, and create a key.
2. In Rolodex, open **Settings > Claude > Automatic mode (advanced)**, paste the key, and tap **Save key**.

Good to know:

- API use is pay as you go, usually a few cents a request. It is billed separately from a claude.ai subscription.
- The key is saved **only in your browser** and is sent **only to api.anthropic.com**, directly from your device.
  Anyone who uses that browser profile could find it, so do not save it on a shared computer. **Remove key** deletes it.
- The default model is Claude Sonnet 5.5. Settings can switch to Claude Haiku 4.5, which is cheaper and faster.
- **Claude can be wrong.** Every card it writes is saved as an idea in its own words (never as a verbatim
  quote) and carries a small **From Claude, unverified** badge. Claude's confidence notes go in the card's unverified notes. Once you have checked it, add a **Citation**
  (page, URL or edition), which shows a green **Cited** badge, or tick **I checked this**.

## Host your own copy

The whole app is the `docs/` folder: plain HTML, CSS and JavaScript. No build step, no npm, nothing from a CDN.

**On GitHub Pages (free, no computer skills beyond clicking):**

1. Sign in to GitHub and click **Fork** on this repository.
2. In your fork, open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, branch **main**, folder **/docs**, and click **Save**.
4. After a minute your Rolodex is live at `https://<your-username>.github.io/<repo-name>/`.

**On your own computer:**

1. Download this repository (green **Code** button, then **Download ZIP**) and unzip it.
2. Open a terminal in the unzipped folder and run `python3 -m http.server 8000 --directory docs`.
3. Visit http://localhost:8000 in your browser.

Any static web host works (Netlify, Cloudflare Pages, a plain web server). All paths are relative, so it also
works from a sub-folder such as `/rolodex/`. Offline mode and installing need HTTPS (or localhost).

Everyone who opens your copy gets their own private, empty-at-first Rolodex in their own browser.

## For developers

```
docs/
  index.html        markup, dialogs, icon sprite
  style.css         the whole look: theme tokens, the toy Rolodex, cards, sheets (light + dark)
  wheel.js          RolodexWheel: 3D layout, spring physics, squash and stretch, input
  app.js            data (IndexedDB, localStorage fallback), wheels and tabs, forms, mic dictation, Ask/handoff, settings
  claude.js         the Claude prompts, used by both paths: the claude.ai handoff (claude.ai/new?q=, paste back)
                    and the optional direct Anthropic API calls; tolerant JSON extraction from pasted replies
  examples.js       first-run example cards
  sw.js             offline cache (bump V when files change)
  manifest.webmanifest, icons/, fonts/ (Nunito and Fraunces, SIL Open Font License)
tools/
  e2e.mjs           headless Chromium test (Claude API, clipboard, window.open and speech are stubbed; needs playwright-core)
  make-icons.mjs    renders icons/icon.svg to the PNG icons
```

`wheel.js` and `style.css` are self-contained so the wheel can be lifted into another app: give it a stage,
a wheel element and a rig element, and a function that renders a card's inner HTML.

Card fields: `kind` (quote or idea), `text`, `author`, `source`, `details`, `citation`, `tags`, `tab` (short
index-tab label), `wheel`, `part`, `pos`, `inferred` (unverified notes), `claude`, `checked`, `example`,
`added`, `updated`. Import accepts an exported backup or a plain JSON list of card objects (only `text` is required).

Motion respects `prefers-reduced-motion`. Only about 14 cards around the front are in the page at once, and
everything animates with transforms and opacity, so it stays smooth on phones with thousands of cards.

## License

MIT. See [LICENSE](LICENSE). Fonts in `docs/fonts/` are under the SIL Open Font License (see the OFL files there).
