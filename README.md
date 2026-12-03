# RotShot

A cartoony zombie shooter in an autumn forest. Play alone, or team up with up to 2 friends online.

**Play:** https://banukajanith2.github.io/RotShot/

![RotShot main menu](docs/screenshot.png)

## Controls

- **WASD** or arrow keys: move
- **Mouse:** aim, hold left click to shoot
- **Space:** dodge roll
- **M:** mute, **Esc:** menu

Keys can be changed in Settings > Controls.

## Multiplayer

Open **Multiplayer**, click **Create Lobby** and share the 6 letter code. Friends click **Join Lobby** and type it in.

If you go down, a teammate can revive you by standing next to you for 5 seconds. The game ends only when the whole team is down.

## Run it yourself

Needs [Node.js](https://nodejs.org/) 20 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173. Open a second window to test multiplayer.

Made with [Phaser 3](https://phaser.io/), Vite and Socket.IO.
