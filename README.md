# PresentationMaxer

A slide deck you write as plain text and click through in a browser. It looks like plain black-on-white slides until it does not:

- **A game show bursts out of a slide.** Steam vents from the slide, the camera pulls back, and the slide turns out to be the big screen of a 3D studio. The room plays on their phones as Team Human against M.O.L.A.R., a half-man half-machine contestant, in "Are You Smarter Than an AI?".
- **A domino chain.** One list line is one domino. A rider on a dirt bike slaps the slide over with a squeegee, the row falls click by click, each domino bigger than the last, and the giant at the end comes down on the camera. It can stand on a bare floor or run to scale through a model of downtown Baltimore.
- **A live phone game on the Questions slide.** Biofilm Brawl: everyone steers a blob of plaque, eats sugar, swallows smaller blobs and dodges the toothbrush.

Every move plays backward too, so the back key never cuts.

| | |
|---|---|
| ![The game show studio](docs/show.jpg) | ![The rider and the domino row](docs/ride.jpg) |
| ![The row in downtown Baltimore](docs/city.jpg) | ![Biofilm Brawl on the Questions slide](docs/arena.jpg) |

It needs no build step and no sound or picture files. The 3D is [three.js](https://threejs.org), the sound is made in the browser, and the phones talk to a small Node server on your laptop.

The sample content is dental, because that is the talk it was built for. Swap in your own slides and questions.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
```

```bash
npm start
```

Then open <http://localhost:4747/host> in Chrome or Safari and press **F** for full screen. Set `PORT` to use another port.

Phones join by scanning the QR code on the screen. They must reach your laptop:

- **Same Wi-Fi:** works with nothing more. `npm run start:wifi` runs this way only.
- **Any network:** if [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) is installed, `npm start` also opens a free public link. The QR code shows the Wi-Fi address first, then swaps to the public link once it is live (about 40 seconds). While that link is up, anyone who has it can reach the game on your laptop, so stop the server when you are done.

## Keys

| Key | What it does |
|---|---|
| Space, Right arrow, Enter, clicker | Next step. In the slides: next bullet or slide. In the show: next beat of the game. |
| Left arrow | In the slides, back one step. In the lobby, back to the slides. During the game, press twice to restart it |
| F | Full screen |
| N | Open the presenter view: this slide's speaker notes, the next slide's title, a timer, and Next/Back buttons. Drag it to your laptop screen and keep the slides on the projector |
| M | Mute or unmute. A note in the bottom left corner shows while sound is muted, or asleep (Safari can put it to sleep; any key wakes it) |
| [ and ] | Sound timing, 20 ms a press: ] sends the sounds earlier, [ later. Use it if the room's speakers or screen put the domino hits out of step. The setting is remembered |
| A B C D (or 1 2 3 4) | Set the class's answer by hand when no phones are in |
| Shift+R | Restart the game from the lobby |
| Shift+X | Leave the show and go back to the slides |
| **Skip game** button (bottom right) | Shown only while the game show runs: leaves it at once, on to the slide after it |
| Shift+G | Jump to the slide that launches the show |

A press during the steam sequence skips to the end of it.

## How a game runs

1. **Slides.** Plain black on white. The slide marked `::show` starts the show on the next click.
2. **Steam.** The slide shakes, steam vents from its sides, the camera pulls back and the slide turns out to be the big screen of a dark studio. It dies, the studio boots, the lights come on.
3. **Lobby.** A QR code. Names appear as phones join.
4. **Intro.** Each side gets a name card.
5. **Each question.** Next shows the question and starts the clock. The round locks when time runs out, when every phone has answered, or when you press Next. Next again reveals the answer.
6. **Final.** Winner, top three players. Next goes back to the slides.

**Scoring.** A round goes to Team Human if at least `passMark` (half, by default) of the room is right. If not, M.O.L.A.R. takes it when its answer is right. If both miss, nobody scores. Players also get their own points, faster answers scoring more.

**Moods.** The characters and crowd react to each round and to the running score: bigger cheers on a streak or a lead change, slumped idles for the side that trails, sparks when the machine gets one wrong.

## Your questions: `questions.json`

Each question:

```json
{
  "category": "Anatomy",
  "text": "The question?",
  "choices": ["First", "Second", "Third", "Fourth"],
  "answer": 1,
  "seconds": 20,
  "readSeconds": 4,
  "explain": "One or two lines shown after the reveal.",
  "citation": "Source shown small under it.",
  "hostLine": "A line for you to say. Only you see it, bottom left.",
  "ai": { "answer": 1, "seconds": 2, "quip": "What the machine says." }
}
```

- `answer` counts from 0, so 0 is A and 1 is B.
- Leave `ai.answer` out and the machine is right. Set it to a wrong choice to make the machine miss that one.
- `ai.seconds` is how fast it buzzes in.
- At the top of the file: `teachers` (the names on the Team Human card), `lines` (intro and winning lines), `teams`, `passMark`.
- Three to five questions keeps it short. Press Shift+R after an edit to reload.

## Your slides: `deck/slides.md`

Plain text. A line of three dashes starts a new slide. `#` and `##` make titles, `-` makes bullets, `|` rows make a table, `![](picture.png)` shows a picture from the `deck` folder.

- `::pause` holds what follows until the next click.
- `::note Text` is a speaker note. Repeat the line for more notes. Notes never show on the slide; press **N** to see them.
- `![portrait: Name](portraits/photo.jpg)` shows a framed photo on the right with the name under it. The photos are in `deck/portraits`.
- `::dominoes` turns the slide into a 3D row of dominoes in orange, black and gray. On the way in, the slide before it tips over like a slab onto a run of little dominoes, and the camera rides them to the first named one; a click hurries that along. Every part runs backward too: back stands the row up one at a time, back at the first one rewinds the way in onto the slide before, back during the crash lifts the giant again, and back from the slide after replays the crash in reverse. Each list line after it, written `Title | note`, is one domino, smallest first. Each click fells one onto the next. Click fast and the row falls faster; press back mid-fall and the domino is caught and pulled upright. The click after the last one swings the camera round, drops the giant on it, and the dust clears onto the next slide. The slide's heading shows as a small title.
- `::dominoes baltimore` stands the row in downtown Baltimore, to scale (1 unit is 1.5 m). It starts at the kerb by the University of Maryland dental school, runs down West Baltimore Street, through University Square Park, along West Redwood Street to South Eutaw Street, and ends 125 m tall across West Lombard Street beside the Bromo Seltzer Tower (88 m). Unnamed dominoes fill the gaps, so one click fells a whole run up to the next named one. The slide needs at least six list lines; nine is what the places were chosen for. The last click is watched from the roof of the hotel the giant lands on, square in front of it, and the hotel breaks up as the giant comes down (`fracture` and `crumble` in `web/host/dominoes.js`, lumps in `web/host/rubble.js`); back stands it all up again. The route, sizes and camera spot are at the top of `web/host/baltimore.js`. The city model is `web/host/city.js`, built from OpenStreetMap data in `web/host/city-data.json` (`node tools/city-fetch.mjs` fetches it again); the slide shows the map credit, which the licence requires. `web/host/city-preview.html` shows the city alone. If the city fails to load, the row stands on the bare floor as plain `::dominoes` does.
- The way into any `::dominoes` slide is a drive-by: a rider on an orange dirt bike comes up from behind the camera, slaps the slide over with a squeegee, and rides off up the row on the back wheel with the camera behind. Back plays it in reverse. The rider is `web/host/rider.js` (a cartoon in scrubs, drawn in code; `web/host/rider-preview.html` shows it alone); the ride, its timing and its camera are `ride`, `rode` and `chase` in `web/host/dominoes.js`; the engine and the slap are `motor` and `smack` in `web/host/sfx.js`. The engine's note (two blips coming in, three gears riding off) is `revs` in `dominoes.js`. The rider's hair and body move from the `wind` and `time` fields that `ride` passes to `pose()`. In Baltimore the air is kept thin and the sky has a glow at the horizon (`dom.haze`, `dom.deep` and the sky dome in `web/host/baltimore.js`), and a building in the camera's way turns to faint glass, so no part of the city in view is missing. If `rider.js` is missing, the slide just tips over by itself.
- `::popup Title | Body | 10` shows a Mac-style alert in the top right on the next click. The number draws a battery at that percent. Click its X, or click anywhere, and it fades.
- `::show` marks the slide that launches the game. The slide after it is where you land when the game ends.
- `::arena` runs the Questions game while the slide is up. See below.

## Questions game

The last slide, `# Questions?`, carries `::arena`. While it is up, the room plays Biofilm Brawl on their phones. The big screen shows the whole board, the top five, the player count and the join code.

- It starts when you reach the slide and stops when you go back. Phones then show what they showed before.
- Phones that joined the game show are already in. New phones scan the code on the slide and drop straight in.
- A round lasts 2 minutes. The top three show for 6 seconds, then a fresh round starts.
- Ten sample players, run by the server, are always on the board, so it is never empty. Start the server with `ARENA_BOTS=0` to turn them off, or another number for more or fewer.
- Keep that slide to its title. The board covers the rest of it.

The rules, in three lines:

1. Eat sugar to grow. Sticky candy is worth more.
2. Swallow any blob at least 15% narrower than you. Bigger blobs move slower and shrink over time.
3. Keep out of the toothbrush's lane. It lights up 2 seconds before the brush comes. The brush scrubs half your size off, and scrubs the smallest blobs away.

Nobody is out. A swallowed or scrubbed blob comes back small after 2 seconds, and nothing can touch it for the next 3.

On the phone, drag anywhere to steer. A longer drag goes faster. Let go to stop. The game adds no keys and makes no sound.

To rehearse, open the host page on the Questions slide and run:

```bash
node tools/arena-bots.js 30
```

That joins 30 pretend phones that steer by themselves. `node tools/arena-bots.js 30 150 50` gives each one a slow link: 150 ms of delay each way, plus up to 50 ms of jitter. Put `START=1` in front to turn the game on with no host page open.

Put `::pause` above `::arena` and the game waits for one more click. The rules sit in `web/player/arena-rules.js`; the server runs them in `server/arena.js`.

## Rehearse without a room

```bash
node tools/bots.js 14 0.7
```

That joins 14 pretend phones. Add `BOT_ANSWERS=0,1,1,1` in front (the right answers, counting from 0) to make them right 70% of the time; without it they guess.

## The 3D models

Everything is built by script in `blender/`, so nothing is hand-edited:

| Script | Makes |
|---|---|
| `build_cyborg.py` | M.O.L.A.R. and his 12 clips |
| `build_teacher.py -- --variant A` (or `B`) | A teacher. Change the `LOOKS` table (height, hair, glasses, jacket colour) to match a photo. |
| `build_set.py` | Studio, podiums, big screen, lights, 135 seats |
| `build_crowd.py` | One crowd member, copied onto every seat |
| `build_master.py` | `blender/out/show.blend`, the whole scene in one file to look around in |

Run one with:

```bash
blender -b --factory-startup -P blender/build_set.py
```

Each writes a `.glb` into `web/assets/`, which the show loads. Refresh the page to see the change. The built `.glb` files are in the repository, so you need [Blender](https://www.blender.org) only to change the models. On a Mac the command is `/Applications/Blender.app/Contents/MacOS/Blender`.

The clips every character has: Idle, IdleAhead, IdleBehind, Think, Buzz, Cheer, CheerBig, Dejected, DejectedBig, Win, Lose, Wave.

M.O.L.A.R. is an original design, not a likeness of any actor or film character. The set, logo and format are original too.

## Licence and credits

The code and the 3D models are under the MIT licence: see `LICENSE`. Use them, change them, and present with them.

- The Baltimore map data in `web/host/city-data.json` is © OpenStreetMap contributors, under the [Open Database License](https://opendatacommons.org/licenses/odbl/), not MIT: see `NOTICE`. Keep the credit that the slide shows.
- [three.js](https://threejs.org), Express, ws and qrcode are MIT. The Outfit and Bungee fonts are under the SIL Open Font License. `npm install` fetches all of them.

Nothing here is medical advice. The sample questions are placeholders: check your own against your sources.
