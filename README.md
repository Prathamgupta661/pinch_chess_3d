# Pinch Chess

**Play it now: [pinch-chess.vercel.app](https://pinch-chess.vercel.app)**

3D chess in the browser. Play with your hand through the webcam, with a mouse or finger, or by typing moves. Every move is rated as you play, and each finished game gets a full review.

## Play

Open https://pinch-chess.vercel.app on a phone or computer. There is nothing to install.

To run it from this folder instead:

Double-click `Start Pinch Chess.bat`, or run `npm start`. It opens http://localhost:5178. Node.js is the only thing you need installed; there is nothing to build.

`npm run share` also lets other devices on your Wi-Fi open it.

## On a phone

Drag a piece, or tap it and then tap a square. Two fingers turn the board and zoom. Phones get lighter pieces and shadows, and if a phone still struggles, the picture gets a little less sharp so that it stays smooth. Add `?lite=0` or `?lite=1` to the address to choose the full or the light version yourself.

Some phones shut down 3D graphics when they run short of memory. The board is then painted without the 3D chip: it looks nearly the same, the game carries on, and the phone remembers it. **Options > 3D graphics** switches between the two.

## Hand control

Press **Hand control** and allow the camera. Under the camera picture, choose how you want to pick up pieces:

- **Pinch:** close your fingers over a piece, by pinching or by closing the whole hand, and open them to put it down.
- **Hold still:** no pinching. Rest your hand on a piece until the ring fills, then rest on a square to put it down.

| Also | What it does |
| --- | --- |
| Put the piece back on its own square | Cancels the move |
| Fist beside the board, then move | Turns the board |
| V sign, held for a second or so | Takes back a move |

The white dot on the camera picture, at your knuckles, is what the pointer follows, and the dashed box is the space that covers the board. Move your whole hand rather than your fingers. Sit about an arm's length away with light on your hand.

If something goes wrong, look in `logs/hand.jsonl`. While hand control is on, the game notes there what the camera made out each second and every pick-up and drop. It holds numbers only, no pictures, and stays on this computer. You can delete it at any time.

Video is processed on your computer and is never sent anywhere. The first use downloads Google's hand model (about 8 MB), which the browser then keeps.

## Who you can play

- **Computer:** 12 levels. By default you go up a level each time you win.
- **Friend here:** two people on one screen.
- **Friend online:** one creates a game and shares the code. Moves go directly between the two browsers; PeerJS's free public service only introduces them. Where a network blocks direct connections, as some mobile ones do, the site passes the moves on instead and forgets them after an hour.

On the website, a friend joins by opening the link you send. Phones pause a game that is not on screen, so go back to it after sending the link. Hand control needs https or localhost.

## How moves are rated

Stockfish scores the position before and after each move. The rating depends on how much winning chance the move gave away: up to 2 points is excellent, 5 good, 10 an inaccuracy, 20 a mistake, more a blunder. Brilliant is a sound sacrifice, great is the only good move, and miss is failing to punish the other side's error. The thresholds follow what Chess.com has published, but this is not their code, so labels will sometimes differ. Level ratings are rough.

## Files

- `public/js/main.js` ties everything together
- `scene.js`, `pieces.js` the 3D board and the pieces, which `tools/` makes in advance: a full and a light set, and the reflections
- `painter.js`, `look.js` the board without the 3D chip, from ready-made pictures of the pieces
- `ratings.js`, `analyst.js`, `engine.js`, `book.js` move ratings, levels and opening names
- `hands.js` gestures, `handlog.js` the hand log, `hand-worker.js` hand tracking in the background, `online.js` and `relay.js` play over the internet, `game.js` rules and clocks
- `npm test` checks the ratings, and the gestures with 40 simulated hands; `tests/hand-player.mjs` plays whole games with one; `node tests/levels.mjs` plays the levels against each other

- `api/relay.js` and `lib/relay.mjs` pass moves on when a direct connection is blocked
- `tools/build-assets.mjs` rebuilds the pieces and the bundled Three.js (`npm install` in `tools` first)

## Put a new version online

Run `npx vercel deploy --prod` in this folder. Only the game and its relay are uploaded (see `.vercelignore`), never the hand logs.

## Licences

Stockfish.js is GPL-3.0, so if you distribute this game, share it under the GPL too. Three.js, chess.js, PeerJS, MediaPipe and the fonts have their own licences, kept beside them in `public/vendor`.
